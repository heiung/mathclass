// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { logSafeError } from './safe-log.mjs';
import { createSupabaseSessionStore } from './supabase-stores.mjs';
import { createD1SessionStore } from './d1-stores.mjs';
import { ApiError, demand, id, string, timestamp } from './policy-primitives.mjs';

export { ApiError, demand, id, string, timestamp };
export const isAdmin=a=>a?.status==='active' && a.roles.includes('admin');
const DOWNLOADER_UA_RE = /\b(?:IDM|Internet\s+Download\s+Manager|FDM|Free\s+Download\s+Manager|aria2|wget|curl|yt-dlp|youtube-dl|ffmpeg|Lavf|Libav|python-requests|python-urllib|aiohttp|okhttp|axios|Go-http-client|Java\/|JDownloader|NDM|Neat\s+Download\s+Manager|Motrix|Thunder|coccoc_download|Savior)\b/i;
export function isDownloaderUserAgent(ua = '') {
  return DOWNLOADER_UA_RE.test(String(ua || '').trim());
}
export function assertEmbeddedMediaRequest(request, allowedOrigin, { kind = 'any', requireBrowserContext = false } = {}) {
  const ua = String(request.headers.get('user-agent') || '').trim();
  if (isDownloaderUserAgent(ua)) {
    throw new ApiError(403, 'Không hỗ trợ trình quản lý tải xuống hoặc công cụ tự động.');
  }
  const origin = request.headers.get('origin');
  if (origin) {
    demand(origin === allowedOrigin && allowedOrigin, 403, 'Chỉ cho phép xem nội dung trực tiếp trong cổng học tập.');
  }
  const referer = request.headers.get('referer');
  if (referer) {
    let refOrigin = '';
    try {
      refOrigin = new URL(referer).origin;
    } catch {
      throw new ApiError(403, 'Chỉ cho phép xem nội dung trực tiếp trong cổng học tập.');
    }
    demand(refOrigin === allowedOrigin && allowedOrigin, 403, 'Chỉ cho phép xem nội dung trực tiếp trong cổng học tập.');
  }
  const mode = String(request.headers.get('sec-fetch-mode') || '').trim().toLowerCase();
  if (mode === 'navigate') {
    throw new ApiError(403, 'Không hỗ trợ mở trực tiếp tệp học liệu ngoài cổng học tập.');
  }
  const dest = String(request.headers.get('sec-fetch-dest') || '').trim().toLowerCase();
  if (dest) {
    if (['document', 'iframe', 'frame', 'embed', 'object', 'nested-document'].includes(dest)) {
      throw new ApiError(403, 'Không hỗ trợ mở trực tiếp tệp học liệu ngoài cổng học tập.');
    }
    if (kind === 'video') {
      demand(dest === 'video' || dest === 'audio', 403, 'Chỉ hỗ trợ phát video trực tiếp trong trình phát bài giảng.');
    } else if (kind === 'image') {
      demand(dest === 'image' || dest === 'empty', 403, 'Chỉ hỗ trợ xem hình ảnh trực tiếp trong cổng học tập.');
    }
  }
  if (kind === 'video' && /(?:Chrome\/|Chromium\/|Edg\/|OPR\/|Firefox\/|coc_coc_browser)/i.test(ua)) {
    demand(dest === 'video' || dest === 'audio', 403, 'Chỉ hỗ trợ phát video trực tiếp trong trình phát bài giảng.');
    if (allowedOrigin) {
      demand(referer, 403, 'Chỉ cho phép phát video trực tiếp trong cổng học tập.');
    }
  }
  if (requireBrowserContext) {
    demand(
      /(?:Mozilla\/|AppleCoreMedia|AppleWebKit|Safari|Chrome|Firefox|Edg)/i.test(ua),
      403,
      'Chỉ hỗ trợ truy cập nội dung qua trình duyệt hợp lệ.'
    );
  }
}
export const accountProfile=a=>({uid:a.uid,name:a.name,roles:a.roles,memberships:a.memberships||[],childMemberships:a.childMemberships||[],...(a.studentCode?{studentCode:a.studentCode}:{})});
export function staffCan(a,classId,action){return isAdmin(a)||a?.status==='active' && a.memberships.some(m=>m.class_id===classId && a.roles.includes(m.member_role) && (m.member_role==='teacher'||m.member_role==='assistant' && (!action || m.permissions?.includes(action))));}
function scopedChildMemberships(a){
 const list=Array.isArray(a?.childMemberships)?a.childMemberships:[];
 if(!Array.isArray(a?.linkedStudentIds))return list;
 const allowed=new Set(a.linkedStudentIds);
 return list.filter(m=>allowed.has(m.uid));
}
export function classCanRead(a,classId){return isAdmin(a)||a?.status==='active'&&(a.memberships.some(m=>m.class_id===classId && a.roles.includes(m.member_role))||a.roles.includes('parent')&&scopedChildMemberships(a).some(m=>m.class_id===classId));}
export function studentScope(a,classId){if(staffCan(a,classId))return null;const own=a.roles.includes('student')&&a.memberships.some(m=>m.class_id===classId&&m.member_role==='student')?[a.uid]:[];const children=a.roles.includes('parent')?scopedChildMemberships(a).filter(m=>m.class_id===classId).map(m=>m.uid):[];return [...new Set([...own,...children])];}
export function canReadStudentRecord(a,classId,ownerUid){
 if(classCanRead(a,classId)){
  const scope=studentScope(a,classId);
  return scope===null||scope.includes(ownerUid);
 }
 if(a?.status!=='active')return false;
 if(a.roles.includes('student')&&ownerUid===a.uid&&(a.historicalStudentClassIds||[]).includes(classId)){
  return true;
 }
 if(
  a.roles.includes('parent')&&
  Array.isArray(a.linkedStudentIds)&&
  a.linkedStudentIds.includes(ownerUid)&&
  (a.historicalChildMemberships||[]).some(m=>m.class_id===classId&&m.uid===ownerUid)
 ){
  return true;
 }
 return false;
}
export function isMissingPendingStaffSchemaError(error){
 const code=String(error?.code||''),message=String(error?.message||'');
 return ['42703','PGRST204','42883','PGRST202'].includes(code)||/pending_staff_role|mc_request_staff_role|does not exist|schema cache|Could not find/i.test(message);
}
export const data=r=>{
 if(r.error){
  const message=String(r.error.message||'');
  if(message.includes('MC_ENROLLMENT_CONFLICT'))throw new ApiError(409,'Hồ sơ hoặc lớp vừa thay đổi. Hãy tải lại.');
  if(message.includes('MC_EXAM_CONFLICT'))throw new ApiError(409,'Đề thi vừa thay đổi. Hãy tải lại.');
  if(message.includes('MC_CLASS_NOT_FOUND'))throw new ApiError(404,'Không tìm thấy lớp học.');
  if(message.includes('MC_CLASS_NOT_ARCHIVED'))throw new ApiError(400,'Chỉ được xóa lớp đã nằm trong kho lưu trữ.');
  if(message.includes('MC_STUDENT_CODE_GRADE'))throw new ApiError(400,'Không xác định được khối lớp để cấp mã học sinh. Hãy kiểm tra tên lớp.');
  if(message.includes('MC_STUDENT_CODE_EXHAUSTED'))throw new ApiError(409,'Đã hết mã học sinh cho khóa này. Vui lòng liên hệ quản trị viên.');
  if(message.includes('MC_GLOBAL_TEACHER_MEMBERSHIP'))throw new ApiError(409,'Giáo viên đang hoạt động được phân công tự động vào tất cả lớp đang mở.');
  if(message.includes('MC_GLOBAL_ASSISTANT_MEMBERSHIP'))throw new ApiError(409,'Trợ giảng đang hoạt động được phân công tự động vào tất cả lớp đang mở.');
  logSafeError('MC_DB_ERROR',{error:r.error});
  throw new ApiError(503,'Không thể lưu hoặc đọc dữ liệu. Vui lòng thử lại.');
 }
 return r.data;
};
export async function verifyActiveMediaSession(db,{uid,sessionIdHash,now=Date.now(),cache=false}){
 demand(db&&typeof sessionIdHash==='string'&&/^[a-f0-9]{64}$/.test(sessionIdHash),403,'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
 if(db._d1){
  const rec=await createD1SessionStore(db._d1,{cache,clock:()=>now}).get(sessionIdHash);
  const expiresAt=Number(rec?.expiresAt);
  demand(rec&&rec.uid===uid&&Number.isSafeInteger(expiresAt)&&now<expiresAt,403,'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
  return {id:sessionIdHash,uid:rec.uid,expires_at:expiresAt};
 }
 if(cache){
  const cached=await createSupabaseSessionStore(db,{cache:true,clock:()=>now}).get(sessionIdHash);
  const expiresAt=Number(cached?.expiresAt);
  demand(cached&&cached.uid===uid&&Number.isSafeInteger(expiresAt)&&now<expiresAt,403,'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
  return {id:sessionIdHash,uid:cached.uid,expires_at:expiresAt};
 }
 const row=data(await db.from('mc_sessions').select('id,uid,expires_at').eq('id',sessionIdHash).maybeSingle());
 const expiresAt=Number(row?.expires_at);
 demand(row&&row.uid===uid&&Number.isSafeInteger(expiresAt)&&now<expiresAt,403,'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
 return row;
}
