// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import {data,demand,classCanRead} from './policy.mjs';
import {sortClasses} from '../shared/classroom.mjs';
import {encodeLegacySubmissionFeedback,isMissingSubmissionColumnError} from '../shared/submission-metadata.mjs';
const valid = uid=>typeof uid==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(uid);
export const ACTOR_CACHE_MAX_ENTRIES = 2000;
export const ACTOR_CACHE_TTL_MS = 15_000;
const actorCache = new Map();
const inFlightActors = new Map();
let actorInvalidationVersion = 0;

export function invalidateSupabaseActorCache(uid) {
  actorInvalidationVersion++;
  if (!uid) {
    actorCache.clear();
    return;
  }
  actorCache.delete(uid);
}

function cloneActor(actor) {
  if (!actor) return null;
  return {
    ...actor,
    roles: [...actor.roles],
    memberships: actor.memberships.map(m => ({
      ...m,
      ...(Array.isArray(m.permissions) ? { permissions: [...m.permissions] } : {})
    })),
    childMemberships: actor.childMemberships.map(m => ({ ...m })),
    historicalStudentClassIds: [...actor.historicalStudentClassIds],
    historicalChildMemberships: actor.historicalChildMemberships.map(m => ({ ...m })),
    classIds: [...actor.classIds],
    linkedStudentIds: [...actor.linkedStudentIds],
    permissions: [...actor.permissions]
  };
}

function pruneActorCache(now, maxEntries) {
  for (const [key, entry] of actorCache.entries()) {
    if (!entry || entry.expiresAt <= now) actorCache.delete(key);
  }
  while (actorCache.size >= maxEntries) {
    const oldestKey = actorCache.keys().next().value;
    if (oldestKey === undefined) break;
    actorCache.delete(oldestKey);
  }
}

export function createSupabaseRepository(
  db,
  {
    cache = false,
    cacheMaxEntries = ACTOR_CACHE_MAX_ENTRIES,
    cacheTtlMs = ACTOR_CACHE_TTL_MS,
    clock = Date.now,
    adminEmail = ''
  } = {}
){
 if (!Number.isSafeInteger(cacheMaxEntries) || cacheMaxEntries < 1 || !Number.isSafeInteger(cacheTtlMs) || cacheTtlMs < 1 || typeof clock !== 'function') {
  throw new TypeError('Invalid actor cache configuration');
 }
 return {
 async ensureAccount(user){
  demand(valid(user.uid),400);const targetAdmin=String(adminEmail||'admin@example.com').trim().toLowerCase();
  const admin=Boolean(targetAdmin)&&user.email.toLowerCase()===targetAdmin;
  data(await db.from('mc_accounts').upsert({uid:user.uid,email:user.email,display_name:(user.name||user.email).slice(0,160),status:admin?'active':'pending',roles:admin?['admin','teacher','assistant','parent','student']:[]},{onConflict:'uid',ignoreDuplicates:true}));
 },
 async hasExistingAccount(uid){
  if(!valid(uid))return false;
  const a=data(await db.from('mc_accounts').select('uid,status').eq('uid',uid).maybeSingle());
  return Boolean(a&&a.status&&a.status!=='disabled');
 },
 async hasAccountRecord(uid){
  if(!valid(uid))return false;
  const a=data(await db.from('mc_accounts').select('uid').eq('uid',uid).maybeSingle());
  return Boolean(a&&a.uid);
 },
 async actor(uid){
  if(!valid(uid))return null;
  if(cache){
   const now=clock();
   const cached=actorCache.get(uid);
   if(cached&&cached.expiresAt>now){
    actorCache.delete(uid);
    actorCache.set(uid,cached);
    return cloneActor(cached.value);
   }
   if(cached)actorCache.delete(uid);
   const pending=inFlightActors.get(uid);
   if(pending)return pending.then(a=>a?cloneActor(a):null);
  }
  const startVersion=actorInvalidationVersion;
  const load=async()=>{
   const a=data(await db.from('mc_accounts').select('uid,display_name,email,status,roles,student_code').eq('uid',uid).maybeSingle());if(!a||a.status!=='active'||!Array.isArray(a.roles))return null;
   const [membershipResult,linkResult]=await Promise.all([
    db.from('mc_class_memberships').select('class_id,member_role,permissions,status').eq('uid',uid),
    a.roles.includes('parent')?db.from('mc_parent_links').select('student_uid').eq('parent_uid',uid).eq('status','active'):Promise.resolve({data:[],error:null})
   ]);
   const allOwnMemberships=data(membershipResult)||[];
   const memberships=allOwnMemberships.filter(m=>!m.status||m.status==='active').map(({status:_s,...rest})=>rest);
   const historicalStudentClassIds=[...new Set(allOwnMemberships.filter(m=>m.member_role==='student'&&(!m.status||m.status==='active'||m.status==='inactive')).map(m=>m.class_id).filter(Boolean))];
   const links=data(linkResult)||[];
   const rawChildIds=[...new Set(links.map(l=>l.student_uid).filter(Boolean))];
   let childIds=[],childMemberships=[],historicalChildMemberships=[];
   if(rawChildIds.length){
    const activeChildren=data(await db.from('mc_accounts').select('uid,status,roles').in('uid',rawChildIds).eq('status','active'))||[];
    childIds=activeChildren.filter(c=>(!c.status||c.status==='active')&&Array.isArray(c.roles)&&c.roles.includes('student')).map(c=>c.uid);
    if(childIds.length){
     const rawChildMemberships=data(await db.from('mc_class_memberships').select('class_id,uid,status').in('uid',childIds).eq('member_role','student'))||[];
     childMemberships=rawChildMemberships.filter(m=>!m.status||m.status==='active').map(m=>({class_id:m.class_id,uid:m.uid}));
     historicalChildMemberships=rawChildMemberships.filter(m=>!m.status||m.status==='active'||m.status==='inactive').map(m=>({class_id:m.class_id,uid:m.uid}));
    }
   }
   const result={uid,name:a.display_name,email:a.email,status:a.status,roles:a.roles,memberships,childMemberships,historicalStudentClassIds,historicalChildMemberships,classIds:[...new Set(memberships.map(m=>m.class_id))],studentId:a.roles.includes('student')?uid:undefined,linkedStudentIds:childIds,permissions:[],...(a.student_code?{studentCode:a.student_code}:{})};
   if(cache&&actorInvalidationVersion===startVersion){
    const storeNow=clock();
    pruneActorCache(storeNow,cacheMaxEntries);
    actorCache.set(uid,{value:result,expiresAt:storeNow+cacheTtlMs});
   }
   return cache?cloneActor(result):result;
  };
  if(!cache)return load();
  const promise=load().finally(()=>{if(inFlightActors.get(uid)===promise)inFlightActors.delete(uid);});
  inFlightActors.set(uid,promise);
  return promise.then(a=>a?cloneActor(a):null);
 },
 async classesFor(actor){
  if(!actor||actor.status!=='active'||!Array.isArray(actor.roles)||!Array.isArray(actor.memberships))return [];
  let q=db.from('mc_classes').select('id,name,school_year_id,schedule,schedule_slots,schedule_revision,reminders_enabled').eq('archived',false).order('name').limit(200);
  if(!actor.roles.includes('admin')){const ids=[...new Set([...actor.memberships.filter(m=>actor.roles.includes(m.member_role)).map(m=>m.class_id),...(actor.childMemberships||[]).map(m=>m.class_id)])].filter(valid).slice(0,100);if(!ids.length)return [];q=q.in('id',ids);}
  return sortClasses(data(await q).map(c=>({id:c.id,name:c.name,schoolYearId:c.school_year_id,schedule:c.schedule,...(c.schedule_slots?{scheduleSlots:c.schedule_slots,scheduleRevision:c.schedule_revision,remindersEnabled:c.reminders_enabled}:{})})));
 },
 async getAssignment(id){if(!valid(id))return null;const a=data(await db.from('mc_assignments').select('id,class_id,title,instructions,status,opens_at,closes_at').eq('id',id).maybeSingle());return a?{id:a.id,classId:a.class_id,title:a.title,instructions:a.instructions||'',status:a.status,opensAt:a.opens_at,closesAt:a.closes_at}:null;},
 async reserve(r){const result=await db.from('mc_submissions').insert({id:r.id,assignment_id:r.assignmentId,uid:r.uid,object_path:r.path,status:'pending',created_at:r.createdAt});if(result.error?.code==='23505')return false;data(result);return true;},
 async recordUploaded(submissionId,d){
  const storedFiles=Array.isArray(d?.files)?d.files.map(f=>({name:f.name,contentType:f.contentType,size:f.size,objectPath:f.objectPath})):[];
  const basePatch=d?.objectPath?{object_path:d.objectPath}:{};
  let res=await db.from('mc_submissions').update({...basePatch,files:storedFiles}).eq('id',submissionId).eq('status','pending').select('id');
  if(isMissingSubmissionColumnError(res?.error)){
   const legacyFeedback=encodeLegacySubmissionFeedback({feedback:'',note:'',files:storedFiles});
   res=await db.from('mc_submissions').update({...basePatch,...(legacyFeedback?{feedback:legacyFeedback}:{})}).eq('id',submissionId).eq('status','pending').select('id');
  }
  return res;
 },
 async markStored(submissionId,d){
  const storedFiles=Array.isArray(d.files)?d.files.map(f=>({name:f.name,contentType:f.contentType,size:f.size,objectPath:f.objectPath})):[];
  const basePatch={status:'stored',stored_at:d.storedAt,file_size:d.size,content_type:d.contentType,...(d.objectPath?{object_path:d.objectPath}:{})};
  let res=await db.from('mc_submissions').update({...basePatch,student_note:d.note||'',files:storedFiles}).eq('id',submissionId).eq('status','pending').select('id');
  if(isMissingSubmissionColumnError(res.error)){
   const legacyFeedback=encodeLegacySubmissionFeedback({feedback:'',note:d.note||'',files:storedFiles});
   res=await db.from('mc_submissions').update({...basePatch,...(legacyFeedback?{feedback:legacyFeedback}:{})}).eq('id',submissionId).eq('status','pending').select('id');
  }
  const rows=data(res);demand(rows.length===1,503,'Chưa xác nhận lưu bài.');
 },
 async markFailed(id){data(await db.from('mc_submissions').update({status:'failed'}).eq('id',id).eq('status','pending'));}
};}
