// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash } from 'node:crypto';
import { data, demand } from './policy.mjs';
import {
  HOMEWORK_REVIEW_CONTENT_TYPE,
  HOMEWORK_REVIEW_OBJECT_PREFIX,
  decodeLegacyHomeworkReviewRow,
  encodeLegacyHomeworkReviewFeedback,
  isLegacyHomeworkReviewRow,
  isMissingAssignmentReviewsTableError,
  normalizeAssignmentReviewRow,
  normalizeHomeworkReviewStatus,
  sanitizeHomeworkReviewNote
} from '../shared/assignment-reviews.mjs';

export function deterministicReviewId(assignmentId, studentUid) {
  return 'rev_' + createHash('sha256').update(`${assignmentId}:${studentUid}`).digest('hex').slice(0, 32);
}

function mergeNormalizedReview(map, normalized, preferExisting = false) {
  if (!normalized || !normalized.assignment_id || !normalized.student_uid) return;
  const key = `${normalized.assignment_id}:${normalized.student_uid}`;
  const prev = map.get(key);
  if (!prev) {
    map.set(key, normalized);
    return;
  }
  const nextTs = Number(normalized.updated_at) || 0;
  const prevTs = Number(prev.updated_at) || 0;
  if (nextTs > prevTs || (!preferExisting && nextTs === prevTs)) {
    map.set(key, normalized);
  }
}

export async function loadAssignmentReviews(db, { assignmentIds = [], classId = '', scopeUids = null } = {}) {
  const cleanIds = [...new Set((Array.isArray(assignmentIds) ? assignmentIds : []).filter(Boolean))];
  if (!cleanIds.length) return [];
  if (Array.isArray(scopeUids) && scopeUids.length === 0) return [];

  let primaryRows = [];
  let primaryTableAvailable = true;
  try {
    let q = db.from('mc_assignment_reviews').select('*').in('assignment_id', cleanIds).limit(2000);
    if (classId) q = q.eq('class_id', classId);
    if (Array.isArray(scopeUids)) q = q.in('student_uid', scopeUids);
    const res = await q;
    if (res?.error) {
      if (isMissingAssignmentReviewsTableError(res.error)) {
        primaryTableAvailable = false;
      } else {
        data(res);
      }
    } else if (Array.isArray(res?.data)) {
      primaryRows = res.data;
    }
  } catch (err) {
    if (isMissingAssignmentReviewsTableError(err)) {
      primaryTableAvailable = false;
    } else {
      throw err;
    }
  }

  let fallbackSubRows = [];
  try {
    let fq = db
      .from('mc_submissions')
      .select('id,assignment_id,uid,status,created_at,stored_at,content_type,feedback,object_path')
      .in('assignment_id', cleanIds)
      .eq('status', 'stored')
      .limit(2000);
    if (Array.isArray(scopeUids)) fq = fq.in('uid', scopeUids);
    const fRes = await fq;
    if (!fRes?.error && Array.isArray(fRes?.data)) {
      fallbackSubRows = fRes.data;
    }
  } catch {
    fallbackSubRows = [];
  }

  const byKey = new Map();
  for (const row of fallbackSubRows) {
    if (!isLegacyHomeworkReviewRow(row)) continue;
    const decoded = decodeLegacyHomeworkReviewRow(row, classId);
    mergeNormalizedReview(byKey, decoded, false);
  }
  if (primaryTableAvailable) {
    for (const row of primaryRows) {
      mergeNormalizedReview(byKey, normalizeAssignmentReviewRow(row), true);
    }
  }

  return [...byKey.values()].sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0));
}

export async function saveAssignmentReviewsBatch(db, {
  classId,
  assignmentId,
  actorUid,
  items = [],
  now = Date.now()
} = {}) {
  demand(Array.isArray(items) && items.length > 0 && items.length <= 300, 400, 'Danh sách nhận xét không hợp lệ.');

  const membersRes = await db
    .from('mc_class_memberships')
    .select('uid')
    .eq('class_id', classId)
    .eq('member_role', 'student')
    .eq('status', 'active');
  const activeStudents = new Set((data(membersRes) || []).map(m => m.uid).filter(Boolean));

  const normalizedByStudent = new Map();
  for (const item of items) {
    const studentUid = typeof item?.studentUid === 'string'
      ? item.studentUid.trim()
      : typeof item?.student_uid === 'string'
        ? item.student_uid.trim()
        : '';
    demand(studentUid && activeStudents.has(studentUid), 400, 'Có học sinh không thuộc danh sách lớp đang học.');
    const status = normalizeHomeworkReviewStatus(item?.status ?? item?.completion_status);
    demand(status, 400, 'Trạng thái hoàn thành bài tập phải là Đủ bài, Thiếu bài hoặc Chưa làm.');
    const note = sanitizeHomeworkReviewNote(item?.note ?? '');
    normalizedByStudent.set(studentUid, { studentUid, completion_status: status, note });
  }

  const existingList = await loadAssignmentReviews(db, { assignmentIds: [assignmentId], classId });
  const existingMap = new Map(existingList.map(r => [r.student_uid, r]));

  const recordsToSave = [];
  const changedStudentUids = [];
  for (const entry of normalizedByStudent.values()) {
    const prev = existingMap.get(entry.studentUid);
    const unchanged = Boolean(
      prev &&
      prev.completion_status === entry.completion_status &&
      prev.note === entry.note
    );
    if (unchanged) continue;

    const updatedAt = Math.max(now, (Number(prev?.updated_at) || 0) + 1);
    changedStudentUids.push(entry.studentUid);
    recordsToSave.push({
      id: prev?.id || deterministicReviewId(assignmentId, entry.studentUid),
      assignment_id: assignmentId,
      class_id: classId,
      student_uid: entry.studentUid,
      completion_status: entry.completion_status,
      note: entry.note,
      reviewed_by: actorUid,
      updated_at: updatedAt,
      notified_at: prev?.notified_at || null
    });
  }

  let usedFallback = false;
  if (recordsToSave.length > 0) {
    const upsertPrimary = await db
      .from('mc_assignment_reviews')
      .upsert(recordsToSave, { onConflict: 'assignment_id,student_uid' });

    if (upsertPrimary?.error) {
      if (!isMissingAssignmentReviewsTableError(upsertPrimary.error)) {
        data(upsertPrimary);
      }
      usedFallback = true;
      const fallbackRows = recordsToSave.map(r => ({
        id: deterministicReviewId(assignmentId, r.student_uid),
        assignment_id: assignmentId,
        uid: r.student_uid,
        object_path: `${HOMEWORK_REVIEW_OBJECT_PREFIX}${assignmentId}:${r.student_uid}`,
        status: 'stored',
        created_at: r.updated_at,
        stored_at: r.updated_at,
        file_size: 1,
        content_type: HOMEWORK_REVIEW_CONTENT_TYPE,
        feedback: encodeLegacyHomeworkReviewFeedback({
          status: r.completion_status,
          note: r.note,
          reviewedBy: r.reviewed_by,
          updatedAt: r.updated_at,
          notifiedAt: r.notified_at
        })
      }));
      data(await db.from('mc_submissions').upsert(fallbackRows, { onConflict: 'id' }));
    }
  }

  const savedReviews = await loadAssignmentReviews(db, { assignmentIds: [assignmentId], classId });
  return { savedReviews, changedStudentUids, usedFallback };
}

export async function markAssignmentReviewsNotified(db, {
  assignmentId,
  classId = '',
  studentUids = [],
  notifiedAt = Date.now(),
  usedFallback = false
} = {}) {
  const cleanUids = [...new Set((Array.isArray(studentUids) ? studentUids : []).filter(Boolean))];
  if (!cleanUids.length) return;

  if (!usedFallback) {
    const res = await db
      .from('mc_assignment_reviews')
      .update({ notified_at: notifiedAt })
      .eq('assignment_id', assignmentId)
      .in('student_uid', cleanUids);
    if (res?.error && !isMissingAssignmentReviewsTableError(res.error)) {
      data(res);
    }
  }

  try {
    const fRes = await db
      .from('mc_submissions')
      .select('id,assignment_id,uid,status,created_at,stored_at,content_type,feedback,object_path')
      .eq('assignment_id', assignmentId)
      .in('uid', cleanUids);
    if (!fRes?.error && Array.isArray(fRes?.data)) {
      for (const row of fRes.data) {
        if (!isLegacyHomeworkReviewRow(row)) continue;
        const decoded = decodeLegacyHomeworkReviewRow(row, classId);
        if (!decoded) continue;
        const nextFeedback = encodeLegacyHomeworkReviewFeedback({
          status: decoded.completion_status,
          note: decoded.note,
          reviewedBy: decoded.reviewed_by,
          updatedAt: decoded.updated_at,
          notifiedAt
        });
        await db.from('mc_submissions').update({ feedback: nextFeedback }).eq('id', row.id);
      }
    }
  } catch {
    // Ignore optional legacy fallback update when absent.
  }
}
