// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import templates from '../server/domain/notification-templates.cjs';
import {
  DATA_RIGHTS_TYPES,
  DATA_RIGHTS_STATUS_LABELS,
  formatRequestCode,
  getDataRightsTypeSpec,
  isMissingDataRightsTableError,
  validateDataRightsInput
} from '../shared/data-rights.mjs';
import { ApiError, data, demand, isAdmin, string } from './policy.mjs';
import { json, readJson } from './http.mjs';
import { configuredStorage } from './submission-handler.mjs';
import { invalidateSupabaseActorCache } from './supabase-repository.mjs';
import { invalidateSupabaseSessionCache } from './supabase-stores.mjs';
import { invalidateD1SessionCache } from './d1-stores.mjs';
import { invalidateFirebaseIdentityCache } from './firebase-identity.mjs';
import { isLegacyHomeworkReviewRow, decodeLegacyHomeworkReviewRow } from '../shared/assignment-reviews.mjs';
import { listUserConsentHistory, isMissingConsentSchemaError } from './consent-evidence.mjs';

const DEFAULT_ADMIN_EMAIL = 'admin@example.com';
const DATA_RIGHTS_TARGET_TYPE = 'data_rights_request';
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_LABELS_VI = {
  admin: 'Quản trị viên',
  teacher: 'Giáo viên',
  assistant: 'Trợ giảng',
  student: 'Học sinh',
  parent: 'Phụ huynh'
};

function formatVietnamTimestamp(ms) {
  try {
    return new Date(Number(ms) || Date.now()).toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return new Date(Number(ms) || Date.now()).toISOString();
  }
}

function formatRoleListVi(roles = []) {
  const list = Array.isArray(roles) ? roles : [];
  const text = list.map(r => ROLE_LABELS_VI[r] || r).filter(Boolean).join(', ');
  return text || 'Thành viên';
}

export async function sendDataRightsMail(env, { to, eventId, templateType, fields, fetchImpl = globalThis.fetch }) {
  const email = typeof to === 'string' ? to.trim() : '';
  if (!email || email.length > 254 || !VALID_EMAIL_RE.test(email)) return false;
  if (!env?.MAIL_ENDPOINT || !env?.MAIL_SECRET || env.MAIL_SECRET.length < 32) return false;
  const cleanEventId = String(eventId || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 180) || `dr_${Date.now()}`;
  const mail = templates.renderNotification(templateType, fields);
  const timestamp = Date.now();
  const nonce = randomBytes(16).toString('hex');
  const payload = JSON.stringify({ email, eventId: cleanEventId, ...mail });
  const signature = createHmac('sha256', env.MAIL_SECRET).update([timestamp, nonce, payload].join('\n')).digest('hex');
  try {
    const response = await fetchImpl(env.MAIL_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ kind: 'notification', timestamp, nonce, payload, signature }).replace(
        /[\u007f-\uffff]/g,
        c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')
      ),
      signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) return false;
    const body = await response.json().catch(() => null);
    return body?.ok === true;
  } catch {
    return false;
  }
}

function normalizeRequestRecord(row) {
  if (!row || typeof row !== 'object') return null;
  const id = String(row.id || '').trim();
  const requestType = String(row.request_type || row.requestType || '').trim();
  const spec = getDataRightsTypeSpec(requestType);
  if (!id || !spec) return null;
  const status = ['pending', 'approved', 'rejected', 'cancelled'].includes(row.status) ? row.status : 'pending';
  const createdAt = Number(row.created_at ?? row.createdAt) || 0;
  const updatedAt = Number(row.updated_at ?? row.updatedAt) || createdAt;
  const resolvedAt = row.resolved_at ?? row.resolvedAt ?? null;
  return {
    id,
    requestCode: formatRequestCode(id),
    uid: row.uid ?? null,
    requesterName: String(row.requester_name ?? row.requesterName ?? '').trim(),
    requesterEmail: String(row.requester_email ?? row.requesterEmail ?? '').trim(),
    requesterRole: String(row.requester_role ?? row.requesterRole ?? '').trim(),
    studentCode: row.student_code ?? row.studentCode ?? null,
    requestType: spec.id,
    typeLabel: spec.label,
    shortTypeLabel: spec.shortLabel,
    slaDays: spec.slaDays,
    slaLabel: spec.slaLabel,
    details: String(row.details || '').trim(),
    status,
    statusLabel: DATA_RIGHTS_STATUS_LABELS[status] || status,
    adminNote: String(row.admin_note ?? row.adminNote ?? '').trim(),
    resolvedBy: row.resolved_by ?? row.resolvedBy ?? null,
    createdAt,
    updatedAt,
    resolvedAt: resolvedAt === null || resolvedAt === undefined ? null : Number(resolvedAt) || null
  };
}

function decodeFallbackAuditRow(row) {
  if (!row || row.target_type !== DATA_RIGHTS_TARGET_TYPE) return null;
  const meta = row.meta && typeof row.meta === 'object' ? row.meta : {};
  return normalizeRequestRecord({
    id: meta.reqId || row.target_id,
    uid: meta.requesterUid ?? row.actor_uid ?? null,
    requester_name: meta.requesterName ?? row.actor_name ?? '',
    requester_email: meta.requesterAddr ?? row.actor_email ?? '',
    requester_role: meta.requesterRole ?? row.actor_role ?? '',
    student_code: meta.studentCode ?? null,
    request_type: meta.reqType || '',
    details: meta.details || '',
    status: meta.reqStatus || 'pending',
    admin_note: meta.adminNote || '',
    resolved_by: meta.resolvedBy ?? null,
    created_at: meta.createdAt ?? row.created_at,
    updated_at: meta.updatedAt ?? row.created_at,
    resolved_at: meta.resolvedAt ?? null
  });
}

function mergeFallbackRows(rows = []) {
  const byId = new Map();
  for (const raw of rows) {
    const item = decodeFallbackAuditRow(raw);
    if (!item) continue;
    const prev = byId.get(item.id);
    if (!prev || item.updatedAt > prev.updatedAt || (item.updatedAt === prev.updatedAt && item.status !== 'pending')) {
      byId.set(item.id, item);
    }
  }
  return [...byId.values()];
}

function sortRequests(items = [], pendingFirst = false) {
  return [...items].sort((a, b) => {
    if (pendingFirst) {
      const aPending = a.status === 'pending' ? 0 : 1;
      const bPending = b.status === 'pending' ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
    }
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

async function listRequestsFromStore(db, { uid = null, pendingFirst = false, limitRows = 200 } = {}) {
  try {
    let q = db.from('mc_data_rights_requests').select('*').order('created_at', { ascending: false }).limit(limitRows);
    if (uid) q = q.eq('uid', uid);
    const res = await q;
    if (!res?.error) {
      const normalized = (Array.isArray(res?.data) ? res.data : []).map(normalizeRequestRecord).filter(Boolean);
      return { items: sortRequests(normalized, pendingFirst), usingFallback: false };
    }
    if (!isMissingDataRightsTableError(res.error)) {
      data(res);
    }
  } catch (err) {
    if (!isMissingDataRightsTableError(err)) throw err;
  }

  let fq = db
    .from('mc_audit_logs')
    .select('id,created_at,actor_uid,actor_name,actor_email,actor_role,target_type,target_id,meta')
    .eq('target_type', DATA_RIGHTS_TARGET_TYPE)
    .order('created_at', { ascending: false })
    .limit(Math.max(limitRows * 3, 500));
  const fRes = await fq;
  const rawRows = fRes?.error ? [] : (Array.isArray(fRes?.data) ? fRes.data : []);
  let merged = mergeFallbackRows(rawRows);
  if (uid) merged = merged.filter(item => item.uid === uid);
  return { items: sortRequests(merged, pendingFirst).slice(0, limitRows), usingFallback: true };
}

async function writeFallbackEvent(db, record, { actorUid, actorName, actorEmail, actorRole, action, summary, now }) {
  const row = {
    created_at: now,
    actor_uid: actorUid || null,
    actor_name: String(actorName || '').slice(0, 160),
    actor_email: String(actorEmail || '').slice(0, 254),
    actor_role: String(actorRole || '').slice(0, 32),
    category: 'admin',
    action: String(action || 'data_rights.update').slice(0, 80),
    summary: String(summary || 'Cập nhật phiếu yêu cầu quyền dữ liệu cá nhân').slice(0, 300),
    target_type: DATA_RIGHTS_TARGET_TYPE,
    target_id: record.id,
    http_method: 'POST',
    route: action === 'data_rights.resolve' ? '/api/admin/data-requests' : '/api/profile/data-requests',
    status_code: 200,
    outcome: 'success',
    duration_ms: 0,
    cf_colo: '',
    ip_hash: '',
    meta: {
      reqId: record.id,
      requesterUid: record.uid,
      requesterName: record.requesterName,
      requesterAddr: record.requesterEmail,
      requesterRole: record.requesterRole,
      studentCode: record.studentCode,
      reqType: record.requestType,
      details: record.details,
      reqStatus: record.status,
      adminNote: record.adminNote,
      resolvedBy: record.resolvedBy,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      resolvedAt: record.resolvedAt
    }
  };
  data(await db.from('mc_audit_logs').insert(row));
}

async function insertRequestRecord(db, record, { actor, now }) {
  try {
    const res = await db.from('mc_data_rights_requests').insert({
      id: record.id,
      uid: record.uid,
      requester_name: record.requesterName,
      requester_email: record.requesterEmail,
      requester_role: record.requesterRole,
      student_code: record.studentCode,
      request_type: record.requestType,
      details: record.details,
      status: record.status,
      admin_note: record.adminNote,
      resolved_by: record.resolvedBy,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
      resolved_at: record.resolvedAt
    });
    if (!res?.error) return { usingFallback: false };
    if (!isMissingDataRightsTableError(res.error)) data(res);
  } catch (err) {
    if (!isMissingDataRightsTableError(err)) throw err;
  }

  await writeFallbackEvent(db, record, {
    actorUid: actor.uid,
    actorName: record.requesterName,
    actorEmail: record.requesterEmail,
    actorRole: Array.isArray(actor.roles) ? actor.roles[0] || '' : '',
    action: 'data_rights.submit',
    summary: `Gửi yêu cầu quyền dữ liệu (${record.shortTypeLabel}) · ${record.requestCode}`,
    now
  });
  return { usingFallback: true };
}

async function updateRequestRecord(db, record, { actor, action, summary, now }) {
  try {
    const res = await db
      .from('mc_data_rights_requests')
      .update({
        uid: record.uid,
        requester_name: record.requesterName,
        requester_email: record.requesterEmail,
        status: record.status,
        admin_note: record.adminNote,
        resolved_by: record.resolvedBy,
        updated_at: record.updatedAt,
        resolved_at: record.resolvedAt
      })
      .eq('id', record.id)
      .select('id');
    if (!res?.error) {
      if (Array.isArray(res.data) && res.data.length > 0) return { usingFallback: false };
    } else if (!isMissingDataRightsTableError(res.error)) {
      data(res);
    }
  } catch (err) {
    if (!isMissingDataRightsTableError(err)) throw err;
  }

  await writeFallbackEvent(db, record, {
    actorUid: actor.uid,
    actorName: actor.name || '',
    actorEmail: actor.email || '',
    actorRole: Array.isArray(actor.roles) ? actor.roles[0] || '' : '',
    action,
    summary,
    now
  });
  return { usingFallback: true };
}

async function safeSelect(queryPromise) {
  try {
    const res = await queryPromise;
    if (res?.error) return [];
    return Array.isArray(res?.data) ? res.data : (res?.data ? [res.data] : []);
  } catch {
    return [];
  }
}

async function safeSingle(queryPromise) {
  try {
    const res = await queryPromise;
    if (res?.error) return null;
    return res?.data || null;
  } catch {
    return null;
  }
}

export async function exportPersonalData(db, { actor, d1 = null, now = Date.now() }) {
  demand(actor && actor.uid, 401, 'Vui lòng đăng nhập.');
  const uid = actor.uid;

  const loadAccountRow = async () => {
    try {
      const res = await db
        .from('mc_accounts')
        .select('uid,display_name,email,contact_phone,student_code,status,roles,created_at,consented_at,consented_policy_version,staff_consented_at,staff_consented_policy_version')
        .eq('uid', uid)
        .maybeSingle();
      if (!res?.error) return res?.data ?? null;
      if (!isMissingConsentSchemaError(res.error)) return null;
    } catch {}
    return safeSingle(
      db.from('mc_accounts').select('uid,display_name,email,contact_phone,student_code,status,roles,created_at').eq('uid', uid).maybeSingle()
    );
  };

  const [
    accountRow,
    enrollmentRow,
    membershipRows,
    allClasses,
    parentLinksAsParent,
    parentLinksAsStudent,
    attendanceRows,
    reviewRows,
    fallbackSubmissionRows,
    attemptRows,
    forumPosts,
    forumComments,
    consentAuditRows,
    dataRequestsRes
  ] = await Promise.all([
    loadAccountRow(),
    safeSingle(db.from('mc_enrollment_requests').select('id,applicant_role,status,school_year_id,class_id,full_name,date_of_birth,school_name,student_phone,parent_name,parent_phone,parent_relation,photo_path,created_at,updated_at').eq('uid', uid).maybeSingle()),
    safeSelect(db.from('mc_class_memberships').select('class_id,member_role,status,permissions').eq('uid', uid).limit(200)),
    safeSelect(db.from('mc_classes').select('id,name,school_year_id,schedule,archived').limit(500)),
    safeSelect(db.from('mc_parent_links').select('student_uid,status').eq('parent_uid', uid).limit(50)),
    safeSelect(db.from('mc_parent_links').select('parent_uid,status').eq('student_uid', uid).limit(50)),
    safeSelect(db.from('mc_attendance').select('class_id,lesson_date,status,note,updated_at').eq('student_uid', uid).order('lesson_date', { ascending: false }).limit(500)),
    safeSelect(db.from('mc_assignment_reviews').select('assignment_id,class_id,completion_status,note,updated_at').eq('student_uid', uid).order('updated_at', { ascending: false }).limit(500)),
    safeSelect(db.from('mc_submissions').select('id,assignment_id,uid,status,created_at,stored_at,content_type,feedback,object_path').eq('uid', uid).eq('status', 'stored').limit(500)),
    safeSelect(db.from('mc_practice_attempts').select('id,exam_id,submitted_at,score,max_score,fullscreen_exit_count,submission_reason').eq('uid', uid).order('submitted_at', { ascending: false }).limit(300)),
    safeSelect(db.from('mc_forum_posts').select('id,class_id,title,body,file_name,created_at').eq('author_uid', uid).order('created_at', { ascending: false }).limit(300)),
    safeSelect(db.from('mc_forum_comments').select('id,post_id,body,file_name,created_at').eq('author_uid', uid).order('created_at', { ascending: false }).limit(500)),
    safeSelect(db.from('mc_enrollment_audit').select('request_id,event,version,created_at').eq('actor_uid', uid).order('created_at', { ascending: false }).limit(100)),
    listRequestsFromStore(db, { uid, limitRows: 100 }).catch(() => ({ items: [] }))
  ]);

  const classMap = new Map(allClasses.map(c => [c.id, c]));
  const relatedUids = [
    ...new Set([
      ...parentLinksAsParent.map(l => l.student_uid),
      ...parentLinksAsStudent.map(l => l.parent_uid)
    ].filter(Boolean))
  ];
  const relatedAccounts = relatedUids.length
    ? await safeSelect(db.from('mc_accounts').select('uid,display_name,email,contact_phone,student_code').in('uid', relatedUids).limit(50))
    : [];
  const relatedMap = new Map(relatedAccounts.map(a => [a.uid, a]));
  const mergedReviewsByAssignment = new Map();
  for (const subRow of fallbackSubmissionRows) {
    if (!isLegacyHomeworkReviewRow(subRow)) continue;
    const dec = decodeLegacyHomeworkReviewRow(subRow);
    if (!dec?.assignment_id) continue;
    const prev = mergedReviewsByAssignment.get(dec.assignment_id);
    if (!prev || (Number(dec.updated_at) || 0) >= (Number(prev.updated_at) || 0)) {
      mergedReviewsByAssignment.set(dec.assignment_id, dec);
    }
  }
  for (const r of reviewRows) {
    if (!r?.assignment_id) continue;
    mergedReviewsByAssignment.set(r.assignment_id, r);
  }
  const mergedReviewRows = [...mergedReviewsByAssignment.values()].sort(
    (a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0)
  );

  const consentHistory = await listUserConsentHistory({
    db,
    d1: d1 || db?._d1 || null,
    uid,
    accountRow,
    enrollmentAuditRows: consentAuditRows
  });

  return {
    schema: 'mc.personal-data-export.v1',
    exportedAt: new Date(now).toISOString(),
    system: 'Trung tâm bồi dưỡng năng khiếu',
    legalBasis: 'Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 & Nghị định số 356/2025/NĐ-CP',
    policyVersion: '1.2',
    account: {
      uid,
      displayName: accountRow?.display_name || actor.name || '',
      email: accountRow?.email || actor.email || '',
      contactPhone: accountRow?.contact_phone || '',
      studentCode: accountRow?.student_code || actor.studentCode || null,
      status: accountRow?.status || actor.status || 'active',
      roles: Array.isArray(accountRow?.roles) ? accountRow.roles : (Array.isArray(actor.roles) ? actor.roles : []),
      createdAt: accountRow?.created_at || null
    },
    enrollmentProfile: enrollmentRow
      ? {
          id: enrollmentRow.id,
          applicantRole: enrollmentRow.applicant_role,
          status: enrollmentRow.status,
          schoolYearId: enrollmentRow.school_year_id,
          classId: enrollmentRow.class_id,
          className: classMap.get(enrollmentRow.class_id)?.name || null,
          fullName: enrollmentRow.full_name,
          dateOfBirth: enrollmentRow.date_of_birth,
          schoolName: enrollmentRow.school_name,
          studentPhone: enrollmentRow.student_phone || '',
          parentName: enrollmentRow.parent_name,
          parentPhone: enrollmentRow.parent_phone,
          parentRelation: enrollmentRow.parent_relation,
          hasUploadedPhoto: Boolean(enrollmentRow.photo_path),
          createdAt: enrollmentRow.created_at || null,
          updatedAt: enrollmentRow.updated_at || null
        }
      : null,
    consentHistory,
    classMemberships: membershipRows.map(m => {
      const cls = classMap.get(m.class_id);
      return {
        classId: m.class_id,
        className: cls?.name || m.class_id,
        schoolYearId: cls?.school_year_id || null,
        memberRole: m.member_role,
        status: m.status || 'active'
      };
    }),
    familyLinks: {
      linkedStudents: parentLinksAsParent.map(l => {
        const kid = relatedMap.get(l.student_uid);
        return {
          studentUid: l.student_uid,
          displayName: kid?.display_name || '',
          studentCode: kid?.student_code || null,
          status: l.status || 'active'
        };
      }),
      linkedParents: parentLinksAsStudent.map(l => {
        const parent = relatedMap.get(l.parent_uid);
        return {
          parentUid: l.parent_uid,
          displayName: parent?.display_name || '',
          email: parent?.email || '',
          contactPhone: parent?.contact_phone || '',
          status: l.status || 'active'
        };
      })
    },
    attendanceRecords: attendanceRows.map(a => ({
      classId: a.class_id,
      className: classMap.get(a.class_id)?.name || a.class_id,
      lessonDate: a.lesson_date,
      status: a.status,
      note: a.note || '',
      updatedAt: a.updated_at || null
    })),
    homeworkReviews: mergedReviewRows.map(r => ({
      assignmentId: r.assignment_id,
      classId: r.class_id || null,
      className: r.class_id ? (classMap.get(r.class_id)?.name || r.class_id) : null,
      status: r.completion_status,
      note: r.note || '',
      updatedAt: r.updated_at || null
    })),
    practiceAttempts: attemptRows.map(p => ({
      id: p.id,
      examId: p.exam_id,
      submittedAt: p.submitted_at || null,
      score: p.score,
      maxScore: p.max_score,
      fullscreenExitCount: p.fullscreen_exit_count ?? 0,
      submissionReason: p.submission_reason || 'manual'
    })),
    forumActivity: {
      posts: forumPosts.map(p => ({
        id: p.id,
        classId: p.class_id,
        className: classMap.get(p.class_id)?.name || p.class_id,
        title: p.title,
        body: p.body,
        fileName: p.file_name || null,
        createdAt: p.created_at || null
      })),
      comments: forumComments.map(c => ({
        id: c.id,
        postId: c.post_id,
        body: c.body,
        fileName: c.file_name || null,
        createdAt: c.created_at || null
      }))
    },
    dataRightsRequests: (dataRequestsRes.items || []).map(item => ({
      id: item.id,
      requestCode: item.requestCode,
      requestType: item.requestType,
      typeLabel: item.typeLabel,
      details: item.details,
      status: item.status,
      statusLabel: item.statusLabel,
      adminNote: item.adminNote,
      createdAt: item.createdAt,
      resolvedAt: item.resolvedAt
    }))
  };
}

async function revokeAllSessionsAndCaches(db, targetUid, { d1 = null } = {}) {
  try {
    const q = db.from('mc_sessions');
    if (q && typeof q.delete === 'function') await q.delete().eq('uid', targetUid);
  } catch {}
  try {
    const oq = db.from('mc_otp_challenges');
    if (oq && typeof oq.delete === 'function') await oq.delete().eq('uid', targetUid);
  } catch {}
  try {
    const pq = db.from('mc_active_presence');
    if (pq && typeof pq.delete === 'function') await pq.delete().eq('uid', targetUid);
  } catch {}
  if (d1 && typeof d1.prepare === 'function') {
    try { await d1.prepare('DELETE FROM sessions WHERE uid = ?').bind(targetUid).run(); } catch {}
    try { await d1.prepare('DELETE FROM otp_challenges WHERE uid = ?').bind(targetUid).run(); } catch {}
  }
  invalidateSupabaseActorCache(targetUid);
  invalidateSupabaseSessionCache(targetUid);
  invalidateD1SessionCache(targetUid);
  invalidateFirebaseIdentityCache(targetUid);
}

async function executeWithdrawConsent(db, targetUid, { d1 = null } = {}) {
  try {
    await db.from('mc_accounts').update({ status: 'disabled', pending_staff_role: null }).eq('uid', targetUid);
  } catch {
    try {
      await db.from('mc_accounts').update({ status: 'disabled' }).eq('uid', targetUid);
    } catch {}
  }
  try { await db.from('mc_class_memberships').update({ status: 'inactive' }).eq('uid', targetUid); } catch {}
  try { await db.from('mc_parent_links').update({ status: 'inactive' }).eq('parent_uid', targetUid); } catch {}
  try { await db.from('mc_parent_links').update({ status: 'inactive' }).eq('student_uid', targetUid); } catch {}
  await revokeAllSessionsAndCaches(db, targetUid, { d1 });
}

async function executeDeleteOrAnonymizeAccount(db, env, targetUid, { d1 = null } = {}) {
  const storage = env?.SUPABASE_URL && env?.SUPABASE_SECRET ? configuredStorage(env) : null;

  const enrollmentRows = await safeSelect(db.from('mc_enrollment_requests').select('id,photo_path').eq('uid', targetUid));
  const submissionRows = await safeSelect(db.from('mc_submissions').select('id,object_path,content_type').eq('uid', targetUid));
  const postRows = await safeSelect(db.from('mc_forum_posts').select('id,file_path').eq('author_uid', targetUid));
  const commentRows = await safeSelect(db.from('mc_forum_comments').select('id,file_path').eq('author_uid', targetUid));

  if (storage) {
    for (const row of enrollmentRows) {
      if (row.photo_path) {
        try { await storage.remove({ bucket: 'mc-materials', path: row.photo_path }); } catch {}
      }
    }
    for (const row of submissionRows) {
      if (row.object_path && !isLegacyHomeworkReviewRow(row)) {
        try { await storage.remove({ bucket: 'mc-submissions', path: row.object_path }); } catch {}
      }
    }
    for (const row of [...postRows, ...commentRows]) {
      if (row.file_path) {
        try { await storage.remove({ bucket: 'mc-materials', path: row.file_path }); } catch {}
      }
    }
  }

  await revokeAllSessionsAndCaches(db, targetUid, { d1 });

  const safeDelete = async (table, col, val) => {
    try {
      const q = db.from(table);
      if (q && typeof q.delete === 'function') await q.delete().eq(col, val);
    } catch {}
  };

  await safeDelete('mc_parent_links', 'parent_uid', targetUid);
  await safeDelete('mc_parent_links', 'student_uid', targetUid);
  await safeDelete('mc_class_memberships', 'uid', targetUid);
  await safeDelete('mc_attendance', 'student_uid', targetUid);
  await safeDelete('mc_assignment_reviews', 'student_uid', targetUid);
  await safeDelete('mc_submissions', 'uid', targetUid);
  await safeDelete('mc_practice_proctor_events', 'uid', targetUid);
  await safeDelete('mc_practice_attempts', 'uid', targetUid);
  await safeDelete('mc_notice_reads', 'uid', targetUid);
  await safeDelete('mc_messages', 'sender_uid', targetUid);
  await safeDelete('mc_messages', 'recipient_uid', targetUid);

  for (const post of postRows) {
    if (post.id) await safeDelete('mc_forum_comments', 'post_id', post.id);
  }
  await safeDelete('mc_forum_comments', 'author_uid', targetUid);
  await safeDelete('mc_forum_posts', 'author_uid', targetUid);

  for (const req of enrollmentRows) {
    if (req.id) {
      await safeDelete('mc_mail_outbox', 'request_id', req.id);
      await safeDelete('mc_enrollment_audit', 'request_id', req.id);
    }
  }
  await safeDelete('mc_enrollment_requests', 'uid', targetUid);
  await safeDelete('mc_consent_logs', 'uid', targetUid);
  const edgeD1 = d1 || db?._d1 || null;
  if (edgeD1 && typeof edgeD1.prepare === 'function') {
    try { await edgeD1.prepare('DELETE FROM practice_attempts WHERE uid = ?').bind(targetUid).run(); } catch {}
    try { await edgeD1.prepare('DELETE FROM practice_proctor_events WHERE uid = ?').bind(targetUid).run(); } catch {}
    try { await edgeD1.prepare('DELETE FROM consent_logs WHERE uid = ?').bind(targetUid).run(); } catch {}
  }

  let mode = 'deleted';
  try {
    const delRes = await db.from('mc_accounts').delete().eq('uid', targetUid);
    if (delRes?.error) throw delRes.error;
  } catch {
    mode = 'anonymized';
    const anonPayload = {
      display_name: 'Tài khoản đã xóa',
      email: null,
      contact_phone: '',
      student_code: null,
      roles: [],
      pending_staff_role: null,
      consented_at: null,
      consented_policy_version: null,
      staff_consented_at: null,
      staff_consented_policy_version: null,
      status: 'disabled'
    };
    const updRes = await db.from('mc_accounts').update(anonPayload).eq('uid', targetUid);
    if (updRes?.error) {
      await db.from('mc_accounts').update({
        display_name: 'Tài khoản đã xóa',
        email: null,
        contact_phone: '',
        student_code: null,
        roles: [],
        status: 'disabled'
      }).eq('uid', targetUid);
    }
  }

  await revokeAllSessionsAndCaches(db, targetUid, { d1 });
  return { mode };
}

export async function handleDataRightsRoutes(request, path, { db, actor, env, limit = null, d1 = null, now = Date.now(), fetchImpl = globalThis.fetch }) {
  const method = request.method;

  if (path === '/api/profile/export') {
    demand(method === 'GET', 405);
    if (typeof limit === 'function') {
      demand(await limit(request, 'dataExport', actor.uid), 429, 'Bạn đã xuất bản sao dữ liệu nhiều lần. Vui lòng thử lại sau ít phút.');
    }
    const payload = await exportPersonalData(db, { actor, d1, now });
    return json(payload);
  }

  if (path === '/api/profile/data-requests') {
    if (method === 'GET') {
      const { items } = await listRequestsFromStore(db, { uid: actor.uid, limitRows: 50 });
      return json({ items });
    }
    demand(method === 'POST', 405);
    const body = await readJson(request, 8192);

    if (body?.action === 'cancel') {
      const requestId = string(body.requestId, 80);
      const { items } = await listRequestsFromStore(db, { uid: actor.uid, limitRows: 100 });
      const target = items.find(item => item.id === requestId && item.uid === actor.uid);
      demand(target, 404, 'Không tìm thấy phiếu yêu cầu.');
      demand(target.status === 'pending', 409, 'Chỉ có thể hủy phiếu đang ở trạng thái chờ xử lý.');
      const updated = {
        ...target,
        status: 'cancelled',
        statusLabel: DATA_RIGHTS_STATUS_LABELS.cancelled,
        updatedAt: now,
        resolvedAt: now
      };
      await updateRequestRecord(db, updated, {
        actor,
        action: 'data_rights.cancel',
        summary: `Người dùng tự hủy phiếu yêu cầu quyền dữ liệu · ${target.requestCode}`,
        now
      });
      return json({ ok: true, item: updated });
    }

    if (typeof limit === 'function') {
      demand(await limit(request, 'dataRightsRequest', actor.uid), 429, 'Bạn đã gửi nhiều phiếu yêu cầu. Vui lòng thử lại sau.');
    }

    const validation = validateDataRightsInput({
      requestType: body?.requestType,
      details: body?.details,
      confirmImpact: body?.confirmImpact === true,
      isAdminAccount: isAdmin(actor)
    });
    if (!validation.valid) {
      throw new ApiError(400, validation.error);
    }

    const existing = await listRequestsFromStore(db, { uid: actor.uid, limitRows: 50 });
    const duplicate = existing.items.find(item => item.status === 'pending' && item.requestType === validation.requestType);
    if (duplicate) {
      throw new ApiError(409, `Bạn đang có phiếu ${duplicate.requestCode} cùng loại đang chờ Ban Quản trị xử lý.`);
    }

    const accountRow = await safeSingle(
      db.from('mc_accounts').select('display_name,email,student_code,roles').eq('uid', actor.uid).maybeSingle()
    );
    const requesterName = String(accountRow?.display_name || actor.name || 'Thành viên').trim().slice(0, 160);
    const requesterEmail = String(accountRow?.email || actor.email || '').trim().slice(0, 254);
    const requesterRole = formatRoleListVi(accountRow?.roles || actor.roles).slice(0, 64);
    const studentCode = accountRow?.student_code || actor.studentCode || null;

    const id = `dr_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const record = normalizeRequestRecord({
      id,
      uid: actor.uid,
      requester_name: requesterName,
      requester_email: requesterEmail,
      requester_role: requesterRole,
      student_code: studentCode,
      request_type: validation.requestType,
      details: validation.details,
      status: 'pending',
      admin_note: '',
      resolved_by: null,
      created_at: now,
      updated_at: now,
      resolved_at: null
    });

    await insertRequestRecord(db, record, { actor, now });

    const submittedAtText = formatVietnamTimestamp(now);
    const [userNotified, adminNotified] = await Promise.all([
      requesterEmail
        ? sendDataRightsMail(env, {
            to: requesterEmail,
            eventId: `dr_ack_${record.id}`,
            templateType: 'data_rights_ack',
            fields: {
              full_name: requesterName,
              request_code: record.requestCode,
              type_label: record.typeLabel,
              sla_label: record.slaLabel,
              submitted_at: submittedAtText,
              details: record.details
            },
            fetchImpl
          })
        : Promise.resolve(false),
      sendDataRightsMail(env, {
        to: (typeof env?.ADMIN_EMAIL === 'string' && env.ADMIN_EMAIL.trim()) || DEFAULT_ADMIN_EMAIL,
        eventId: `dr_admin_${record.id}`,
        templateType: 'data_rights_admin_alert',
        fields: {
          full_name: requesterName,
          user_email: requesterEmail,
          role_label: requesterRole,
          student_code: studentCode || '',
          request_code: record.requestCode,
          type_label: record.typeLabel,
          sla_label: record.slaLabel,
          details: record.details
        },
        fetchImpl
      })
    ]);

    return json({ ok: true, item: record, notifications: { userNotified, adminNotified } }, 201);
  }

  if (path === '/api/admin/data-requests') {
    demand(isAdmin(actor), 403, 'Chỉ quản trị viên mới có quyền truy cập mục này.');
    if (method === 'GET') {
      const { items } = await listRequestsFromStore(db, { pendingFirst: true, limitRows: 200 });
      return json({ items });
    }
    demand(method === 'POST', 405);
    const body = await readJson(request, 8192);
    const requestId = string(body?.requestId, 80);
    const decision = String(body?.decision || '').trim();
    demand(['approve', 'reject'].includes(decision), 400, 'Quyết định xử lý không hợp lệ.');

    const cleanAdminNote = String(body?.adminNote ?? '').trim().slice(0, 2000);
    if (decision === 'reject') {
      demand(cleanAdminNote.length >= 5, 400, 'Vui lòng nhập lý do từ chối hoặc yêu cầu bổ sung (tối thiểu 5 ký tự).');
    }

    const { items } = await listRequestsFromStore(db, { pendingFirst: true, limitRows: 200 });
    const target = items.find(item => item.id === requestId);
    demand(target, 404, 'Không tìm thấy phiếu yêu cầu.');
    demand(target.status === 'pending', 409, 'Phiếu yêu cầu này đã được xử lý trước đó.');

    const targetAccount = target.uid
      ? await safeSingle(db.from('mc_accounts').select('uid,email,roles,status').eq('uid', target.uid).maybeSingle())
      : null;

    if (decision === 'approve' && (target.requestType === 'withdraw_consent' || target.requestType === 'delete_account')) {
      const isProtectedAdmin =
        target.uid === actor.uid ||
        String(targetAccount?.email || target.requesterEmail || '').toLowerCase() === ((typeof env?.ADMIN_EMAIL === 'string' && env.ADMIN_EMAIL.trim().toLowerCase()) || DEFAULT_ADMIN_EMAIL) ||
        (Array.isArray(targetAccount?.roles) && targetAccount.roles.includes('admin'));
      demand(!isProtectedAdmin, 400, 'Không thể khóa hoặc xóa tài khoản Quản trị viên hệ thống.');
    }

    const recipientEmail = String(targetAccount?.email || target.requesterEmail || '').trim();
    const recipientName = target.requesterName || 'Thành viên';
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    const defaultApprovedNote =
      target.requestType === 'delete_account'
        ? 'Ban Quản trị đã hoàn tất xóa và ẩn danh dữ liệu cá nhân của tài khoản theo yêu cầu.'
        : target.requestType === 'withdraw_consent'
          ? 'Ban Quản trị đã ngừng xử lý dữ liệu và khóa quyền truy cập lớp học của tài khoản theo yêu cầu.'
          : 'Ban Quản trị đã hoàn tất xử lý yêu cầu điều chỉnh thông tin của bạn.';
    const finalNote = cleanAdminNote || (decision === 'approve' ? defaultApprovedNote : '');

    let executionResult = null;
    const updatedRecord = {
      ...target,
      uid: decision === 'approve' && target.requestType === 'delete_account' ? null : target.uid,
      requesterName: decision === 'approve' && target.requestType === 'delete_account' ? 'Chủ thể đã xóa dữ liệu' : target.requesterName,
      requesterEmail: decision === 'approve' && target.requestType === 'delete_account' ? '' : target.requesterEmail,
      status: nextStatus,
      statusLabel: DATA_RIGHTS_STATUS_LABELS[nextStatus],
      adminNote: finalNote,
      resolvedBy: actor.uid,
      updatedAt: now,
      resolvedAt: now
    };

    await updateRequestRecord(db, updatedRecord, {
      actor,
      action: 'data_rights.resolve',
      summary: `${decision === 'approve' ? 'Hoàn tất' : 'Từ chối'} phiếu quyền dữ liệu (${target.shortTypeLabel}) · ${target.requestCode}`,
      now
    });

    if (decision === 'approve' && target.uid) {
      if (target.requestType === 'withdraw_consent') {
        await executeWithdrawConsent(db, target.uid, { d1 });
        executionResult = { mode: 'disabled' };
      } else if (target.requestType === 'delete_account') {
        executionResult = await executeDeleteOrAnonymizeAccount(db, env, target.uid, { d1 });
      }
    }

    const userNotified = recipientEmail
      ? await sendDataRightsMail(env, {
          to: recipientEmail,
          eventId: `dr_res_${target.id}_${nextStatus}`,
          templateType: 'data_rights_resolved',
          fields: {
            full_name: recipientName,
            request_code: target.requestCode,
            request_type: target.requestType,
            type_label: target.typeLabel,
            decision,
            decision_label: DATA_RIGHTS_STATUS_LABELS[nextStatus],
            resolved_at: formatVietnamTimestamp(now),
            admin_note: finalNote
          },
          fetchImpl
        })
      : false;

    return json({ ok: true, item: updatedRecord, execution: executionResult, userNotified });
  }

  return null;
}

export { DATA_RIGHTS_TYPES, DATA_RIGHTS_STATUS_LABELS };
