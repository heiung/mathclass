// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { data } from './policy.mjs';
import templates from '../server/domain/notification-templates.cjs';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function formatVietnamDateTime(ms) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(Number(ms) || Date.now()));
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${map.hour}:${map.minute} ${map.day}/${map.month}/${map.year}`;
}

function resolveSenderName(accounts, actor) {
  const actorAccount = (accounts || []).find(acc => acc?.uid === actor?.uid);
  const directName = actorAccount?.display_name?.trim() || actor?.name?.trim() || actor?.display_name?.trim();
  if (directName) return directName;
  const roles = Array.isArray(actor?.roles) ? actor.roles : [];
  if (roles.includes('admin')) return 'Ban Quản trị Trung tâm bồi dưỡng năng khiếu';
  if (roles.includes('teacher')) return 'Giáo viên Trung tâm bồi dưỡng năng khiếu';
  return 'Thầy/Cô Trung tâm bồi dưỡng năng khiếu';
}

function normalizeEmail(raw) {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return email && email.length <= 254 && emailPattern.test(email) ? email : '';
}

function formatSessionLabel(sessionInfo) {
  if (!sessionInfo || !sessionInfo.sessionNumber) return '';
  return sessionInfo.lessonName
    ? `Buổi ${sessionInfo.sessionNumber}: ${sessionInfo.lessonName}`
    : `Buổi ${sessionInfo.sessionNumber}`;
}

async function sendSingleMail(env, mail, fetchImpl = globalThis.fetch) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const timestamp = Date.now();
      const nonce = randomBytes(16).toString('hex');
      const payload = JSON.stringify({
        email: mail.email,
        eventId: mail.eventId,
        subject: mail.subject,
        body: mail.body,
        htmlBody: mail.htmlBody
      });
      const signature = createHmac('sha256', env.MAIL_SECRET)
        .update([timestamp, nonce, payload].join('\n'))
        .digest('hex');
      const serialized = JSON.stringify({ kind: 'notification', timestamp, nonce, payload, signature })
        .replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      const response = await fetchImpl(env.MAIL_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: serialized,
        signal: AbortSignal.timeout(25000)
      });
      if (response.ok && (await response.json()).ok === true) return true;
    } catch {
      // Deterministic eventId prevents duplicate sends on retry.
    }
  }
  return false;
}

export async function resolveAssignmentPostedEmails(db, {
  classId,
  assignment,
  sessionInfo = null,
  attachments = [],
  actor,
  now = Date.now(),
  notifyToken = ''
} = {}) {
  const [classRes, membersRes] = await Promise.all([
    db.from('mc_classes').select('id,name,archived').eq('id', classId).maybeSingle(),
    db.from('mc_class_memberships').select('uid').eq('class_id', classId).eq('member_role', 'student').eq('status', 'active')
  ]);
  const klass = data(classRes);
  const members = data(membersRes) || [];
  if (!klass || klass.archived || !members.length) return [];

  const studentUids = [...new Set(members.map(m => m.uid).filter(Boolean))];
  if (!studentUids.length) return [];

  const links = data(
    await db
      .from('mc_parent_links')
      .select('parent_uid,student_uid')
      .in('student_uid', studentUids)
      .eq('status', 'active')
  ) || [];
  const parentUids = [...new Set(links.map(l => l.parent_uid).filter(Boolean))];

  const lookupUids = [...new Set([...studentUids, ...parentUids, actor?.uid].filter(Boolean))];
  const accounts = data(
    await db
      .from('mc_accounts')
      .select('uid,email,display_name,roles,status')
      .eq('status', 'active')
      .in('uid', lookupUids)
  ) || [];

  const accountByUid = new Map(accounts.map(acc => [acc.uid, acc]));
  const studentNameByUid = new Map();
  const recipientBuckets = new Map();

  for (const uid of studentUids) {
    const acc = accountByUid.get(uid);
    if (!acc || acc.status !== 'active' || !Array.isArray(acc.roles) || !acc.roles.includes('student')) continue;
    const displayName = acc.display_name?.trim() || 'Học sinh';
    studentNameByUid.set(uid, displayName);
    const email = normalizeEmail(acc.email);
    if (!email) continue;
    const prev = recipientBuckets.get(email) || { email, role: 'student', studentNames: new Set() };
    prev.studentNames.add(displayName);
    recipientBuckets.set(email, prev);
  }

  for (const link of links) {
    const childName = studentNameByUid.get(link.student_uid);
    if (!childName) continue;
    const parentAcc = accountByUid.get(link.parent_uid);
    if (!parentAcc || parentAcc.status !== 'active' || !Array.isArray(parentAcc.roles) || !parentAcc.roles.includes('parent')) continue;
    const email = normalizeEmail(parentAcc.email);
    if (!email) continue;
    const prev = recipientBuckets.get(email);
    if (!prev) {
      recipientBuckets.set(email, { email, role: 'parent', studentNames: new Set([childName]) });
    } else {
      if (prev.role === 'student') prev.role = 'both';
      prev.studentNames.add(childName);
    }
  }

  const senderName = resolveSenderName(accounts, actor);
  const postedAt = formatVietnamDateTime(now);
  const sessionLabel = formatSessionLabel(sessionInfo);
  const tokenStr = String(notifyToken || now);

  const messages = [];
  for (const entry of recipientBuckets.values()) {
    const studentName = [...entry.studentNames].join(', ') || 'em';
    const mail = templates.renderNotification('assignment_posted', {
      recipient_role: entry.role,
      student_name: studentName,
      class_name: klass.name || classId,
      class_id: classId,
      session_number: sessionInfo?.sessionNumber || null,
      session_label: sessionLabel,
      assignment_title: assignment?.title || 'Bài tập về nhà',
      clean_instructions: assignment?.cleanInstructions || '',
      sender_name: senderName,
      posted_at: postedAt,
      attachments
    });
    const eventId = 'hw_post_' + createHash('sha256')
      .update([assignment.id, tokenStr, entry.email].join('\n'))
      .digest('hex')
      .slice(0, 48);
    messages.push({
      email: entry.email,
      recipientRole: entry.role,
      eventId,
      ...mail
    });
  }

  return messages;
}

export async function sendAssignmentPostedEmails({
  db,
  env,
  classId,
  assignment,
  sessionInfo = null,
  attachments = [],
  actor,
  now = Date.now(),
  notifyToken = '',
  fetchImpl = globalThis.fetch
} = {}) {
  try {
    const messages = await resolveAssignmentPostedEmails(db, {
      classId,
      assignment,
      sessionInfo,
      attachments,
      actor,
      now,
      notifyToken
    });
    const studentRecipients = messages.filter(m => m.recipientRole === 'student' || m.recipientRole === 'both').length;
    const parentRecipients = messages.filter(m => m.recipientRole === 'parent' || m.recipientRole === 'both').length;
    if (!messages.length) {
      return { status: 'no_recipients', sent: 0, total: 0, studentRecipients: 0, parentRecipients: 0 };
    }
    if (!env?.MAIL_ENDPOINT || typeof env?.MAIL_SECRET !== 'string' || env.MAIL_SECRET.length < 32) {
      return { status: 'not_configured', sent: 0, total: messages.length, studentRecipients, parentRecipients };
    }
    let sent = 0;
    for (let i = 0; i < messages.length; i += 6) {
      const results = await Promise.allSettled(
        messages.slice(i, i + 6).map(mail => sendSingleMail(env, mail, fetchImpl))
      );
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value === true) sent++;
      }
    }
    if (sent < messages.length) {
      console.warn('MC_ASSIGNMENT_POST_MAIL_PARTIAL', { sent, total: messages.length });
    }
    return {
      status: sent === messages.length ? 'sent' : sent > 0 ? 'partial' : 'failed',
      sent,
      total: messages.length,
      studentRecipients,
      parentRecipients
    };
  } catch {
    console.warn('MC_ASSIGNMENT_POST_MAIL_FAILED');
    return { status: 'failed', sent: 0, total: 0, studentRecipients: 0, parentRecipients: 0 };
  }
}

export async function resolveAssignmentReviewEmails(db, {
  classId,
  assignment,
  reviews = [],
  sessionInfo = null,
  actor,
  now = Date.now(),
  notifyToken = ''
} = {}) {
  const reviewList = Array.isArray(reviews) ? reviews.filter(r => r && r.student_uid && r.completion_status) : [];
  if (!reviewList.length) return [];

  const targetStudentUids = [...new Set(reviewList.map(r => r.student_uid))];
  const [classRes, membersRes, linksRes] = await Promise.all([
    db.from('mc_classes').select('id,name,archived').eq('id', classId).maybeSingle(),
    db
      .from('mc_class_memberships')
      .select('uid')
      .eq('class_id', classId)
      .eq('member_role', 'student')
      .eq('status', 'active')
      .in('uid', targetStudentUids),
    db
      .from('mc_parent_links')
      .select('parent_uid,student_uid')
      .in('student_uid', targetStudentUids)
      .eq('status', 'active')
  ]);

  const klass = data(classRes);
  const activeMembers = new Set((data(membersRes) || []).map(m => m.uid).filter(Boolean));
  const links = data(linksRes) || [];
  if (!klass || klass.archived || !activeMembers.size) return [];

  const parentUids = [...new Set(links.map(l => l.parent_uid).filter(Boolean))];
  const lookupUids = [...new Set([...targetStudentUids, ...parentUids, actor?.uid].filter(Boolean))];
  const accounts = data(
    await db
      .from('mc_accounts')
      .select('uid,email,display_name,roles,status')
      .eq('status', 'active')
      .in('uid', lookupUids)
  ) || [];

  const accountByUid = new Map(accounts.map(acc => [acc.uid, acc]));
  const reviewerName = resolveSenderName(accounts, actor);
  const sessionLabel = formatSessionLabel(sessionInfo);
  const tokenStr = String(notifyToken || now);

  const messages = [];
  for (const review of reviewList) {
    if (!activeMembers.has(review.student_uid)) continue;
    const studentAcc = accountByUid.get(review.student_uid);
    if (!studentAcc || studentAcc.status !== 'active' || !Array.isArray(studentAcc.roles) || !studentAcc.roles.includes('student')) {
      continue;
    }
    const studentName = studentAcc.display_name?.trim() || 'Học sinh';
    const perStudentEmails = new Map();

    const studentEmail = normalizeEmail(studentAcc.email);
    if (studentEmail) {
      perStudentEmails.set(studentEmail, 'student');
    }

    for (const link of links) {
      if (link.student_uid !== review.student_uid) continue;
      const parentAcc = accountByUid.get(link.parent_uid);
      if (!parentAcc || parentAcc.status !== 'active' || !Array.isArray(parentAcc.roles) || !parentAcc.roles.includes('parent')) {
        continue;
      }
      const pEmail = normalizeEmail(parentAcc.email);
      if (!pEmail) continue;
      const existingRole = perStudentEmails.get(pEmail);
      if (!existingRole) perStudentEmails.set(pEmail, 'parent');
      else if (existingRole === 'student') perStudentEmails.set(pEmail, 'both');
    }

    const reviewedAt = formatVietnamDateTime(review.updated_at || now);
    for (const [email, recipientRole] of perStudentEmails.entries()) {
      const mail = templates.renderNotification('assignment_review', {
        recipient_role: recipientRole,
        student_name: studentName,
        class_name: klass.name || classId,
        class_id: classId,
        session_number: sessionInfo?.sessionNumber || null,
        session_label: sessionLabel,
        assignment_title: assignment?.title || 'Bài tập về nhà',
        review_status: review.completion_status,
        review_note: review.note || '',
        reviewer_name: reviewerName,
        reviewed_at: reviewedAt
      });
      const eventId = 'hw_rev_' + createHash('sha256')
        .update([assignment.id, review.student_uid, String(review.updated_at || 0), tokenStr, email].join('\n'))
        .digest('hex')
        .slice(0, 48);
      messages.push({
        email,
        studentUid: review.student_uid,
        recipientRole,
        eventId,
        ...mail
      });
    }
  }

  return messages;
}

export async function sendAssignmentReviewEmails({
  db,
  env,
  classId,
  assignment,
  reviews = [],
  sessionInfo = null,
  actor,
  now = Date.now(),
  notifyToken = '',
  fetchImpl = globalThis.fetch
} = {}) {
  try {
    const messages = await resolveAssignmentReviewEmails(db, {
      classId,
      assignment,
      reviews,
      sessionInfo,
      actor,
      now,
      notifyToken
    });
    if (!messages.length) {
      return { status: 'no_recipients', sent: 0, total: 0, notifiedStudentUids: [], failedStudentUids: [] };
    }
    const allStudentUids = [...new Set(messages.map(m => m.studentUid))];
    if (!env?.MAIL_ENDPOINT || typeof env?.MAIL_SECRET !== 'string' || env.MAIL_SECRET.length < 32) {
      return {
        status: 'not_configured',
        sent: 0,
        total: messages.length,
        notifiedStudentUids: [],
        failedStudentUids: allStudentUids
      };
    }

    const perStudent = new Map();
    let sent = 0;
    for (let i = 0; i < messages.length; i += 6) {
      const batch = messages.slice(i, i + 6);
      const results = await Promise.allSettled(batch.map(mail => sendSingleMail(env, mail, fetchImpl)));
      for (let j = 0; j < batch.length; j++) {
        const uid = batch[j].studentUid;
        const ok = results[j].status === 'fulfilled' && results[j].value === true;
        if (ok) sent++;
        const stat = perStudent.get(uid) || { ok: 0, fail: 0 };
        if (ok) stat.ok++;
        else stat.fail++;
        perStudent.set(uid, stat);
      }
    }

    const notifiedStudentUids = [];
    const failedStudentUids = [];
    for (const [uid, stat] of perStudent.entries()) {
      if (stat.ok > 0 && stat.fail === 0) notifiedStudentUids.push(uid);
      else failedStudentUids.push(uid);
    }

    if (sent < messages.length) {
      console.warn('MC_ASSIGNMENT_REVIEW_MAIL_PARTIAL', { sent, total: messages.length });
    }
    return {
      status: sent === messages.length ? 'sent' : sent > 0 ? 'partial' : 'failed',
      sent,
      total: messages.length,
      notifiedStudentUids,
      failedStudentUids
    };
  } catch {
    console.warn('MC_ASSIGNMENT_REVIEW_MAIL_FAILED');
    return { status: 'failed', sent: 0, total: 0, notifiedStudentUids: [], failedStudentUids: [] };
  }
}
