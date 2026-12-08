// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash } from 'node:crypto';
import {ApiError} from './policy-primitives.mjs';
const isId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const databaseFailure = () => new ApiError(503, 'Database request failed');
const check = result => { if (result.error) throw databaseFailure(); return result.data; };
export function createSupabaseOtpStore(db) {
  return { async update(uid, change) {
    if (typeof uid !== 'string' || !uid || uid.length > 128 || typeof change !== 'function') throw new TypeError('Invalid OTP request');
    for (let tries=0;tries<12;tries++) {
      const row=check(await db.from('mc_otp_challenges').select('version,payload').eq('uid',uid).maybeSingle());
      const result=change(row?.payload ?? null);
      if (!result || !Object.hasOwn(result,'next') || !Object.hasOwn(result,'value')) throw new TypeError('Invalid update');
      if (!row && result.next == null) return result.value;
      if (!row) {
        const inserted=await db.from('mc_otp_challenges').insert({uid,version:1,payload:result.next});
        if (!inserted.error) return result.value;
        if (inserted.error.code==='23505') continue;
        throw databaseFailure();
      }
      let query;
      if (result.next == null) query=db.from('mc_otp_challenges').delete().eq('uid',uid).eq('version',row.version).select('version');
      else query=db.from('mc_otp_challenges').update({version:row.version+1,payload:result.next}).eq('uid',uid).eq('version',row.version).select('version');
      if (check(await query).length === 1) return result.value;
    }
    throw new ApiError(503, 'Hệ thống đang bận. Vui lòng thử lại sau.');
  } };
}
export const SESSION_CACHE_MAX_ENTRIES = 5000;
export const SESSION_CACHE_TTL_MS = 15_000;
const sessionCache = new Map();
const inFlightSessions = new Map();
let sessionInvalidationVersion = 0;

export function invalidateSupabaseSessionCache(uidOrId) {
  sessionInvalidationVersion++;
  if (!uidOrId) {
    sessionCache.clear();
    return;
  }
  sessionCache.delete(uidOrId);
  for (const [key, entry] of sessionCache.entries()) {
    if (entry?.value?.uid === uidOrId) sessionCache.delete(key);
  }
}

function pruneSessionCache(now, maxEntries) {
  for (const [key, entry] of sessionCache.entries()) {
    if (!entry || entry.cachedUntil <= now || !entry.value || entry.value.expiresAt <= now) {
      sessionCache.delete(key);
    }
  }
  while (sessionCache.size >= maxEntries) {
    const oldestKey = sessionCache.keys().next().value;
    if (oldestKey === undefined) break;
    sessionCache.delete(oldestKey);
  }
}

export function createSupabaseSessionStore(
  db,
  {
    cache = false,
    cacheMaxEntries = SESSION_CACHE_MAX_ENTRIES,
    cacheTtlMs = SESSION_CACHE_TTL_MS,
    clock = Date.now
  } = {}
) {
 if (!Number.isSafeInteger(cacheMaxEntries) || cacheMaxEntries < 1 || !Number.isSafeInteger(cacheTtlMs) || cacheTtlMs < 1 || typeof clock !== 'function') {
  throw new TypeError('Invalid session cache configuration');
 }
 return {
  async create(id,value) {
   if (!isId(id) || !value || typeof value.uid!=='string' || !value.uid || value.uid.length>128 || !Number.isSafeInteger(value.createdAt) || !Number.isSafeInteger(value.expiresAt) || value.expiresAt<=value.createdAt) throw new TypeError('Invalid session');
   check(await db.from('mc_sessions').insert({id,uid:value.uid,created_at:value.createdAt,expires_at:value.expiresAt}));
   if (cache) {
    const now = clock();
    const cachedUntil = Math.min(value.expiresAt, now + cacheTtlMs);
    if (cachedUntil > now) {
     pruneSessionCache(now, cacheMaxEntries);
     sessionCache.set(id, { value: { uid: value.uid, createdAt: value.createdAt, expiresAt: value.expiresAt }, cachedUntil });
    }
   }
  },
  async get(id) {
   if (!isId(id)) return null;
   if (cache) {
    const now = clock();
    const cached = sessionCache.get(id);
    if (cached && cached.cachedUntil > now && cached.value.expiresAt > now) {
     sessionCache.delete(id);
     sessionCache.set(id, cached);
     return { ...cached.value };
    }
    if (cached) sessionCache.delete(id);
    const pending = inFlightSessions.get(id);
    if (pending) return pending.then(v => (v ? { ...v } : null));
   }
   const startVersion = sessionInvalidationVersion;
   const load = async () => {
    const row=check(await db.from('mc_sessions').select('uid,created_at,expires_at').eq('id',id).maybeSingle());
    if (!row) return null;
    const val = {uid:row.uid,createdAt:row.created_at,expiresAt:row.expires_at};
    if (cache && sessionInvalidationVersion === startVersion) {
     const storeNow = clock();
     const cachedUntil = Math.min(val.expiresAt, storeNow + cacheTtlMs);
     if (cachedUntil > storeNow) {
      pruneSessionCache(storeNow, cacheMaxEntries);
      sessionCache.set(id, { value: val, cachedUntil });
     }
    }
    return { ...val };
   };
   if (!cache) return load();
   const promise = load().finally(() => {
    if (inFlightSessions.get(id) === promise) inFlightSessions.delete(id);
   });
   inFlightSessions.set(id, promise);
   return promise.then(v => (v ? { ...v } : null));
  },
  async extend(id, expiresAt) {
   if (!isId(id) || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) throw new TypeError('Invalid session expiry');
   check(await db.from('mc_sessions').update({expires_at:expiresAt}).eq('id',id));
   invalidateSupabaseSessionCache(id);
  },
  async delete(id) {
   if (isId(id)) {
    check(await db.from('mc_sessions').delete().eq('id',id));
    invalidateSupabaseSessionCache(id);
   }
  },
  async deleteByUid(uid) {
   if (typeof uid==='string'&&uid&&uid.length<=128) {
    check(await db.from('mc_sessions').delete().eq('uid',uid));
    invalidateSupabaseSessionCache(uid);
   }
  }
 };
}
export function createSupabaseRateLimiter(db,clock=Date.now) {
 const policies={begin:{max:80,window:900000},beginGoogle:{max:30,window:900000},beginGoogleIp:{max:2500,window:900000},complete:{max:100,window:300000},enrollment:{max:50,window:3600000},urgent:{max:3,window:86400000},staffRequest:{max:20,window:3600000},forum:{max:100,window:3600000},media:{max:100,window:3600000},dataExport:{max:10,window:3600000},dataRightsRequest:{max:10,window:3600000}};
 return async (request,action,subject='')=>{
  const policy=policies[action],ip=request.headers.get('CF-Connecting-IP'),now=clock();
  if(!policy || !ip || ip.length>80 || !Number.isSafeInteger(now)) return false;
  if(subject!=='' && (typeof subject!=='string' || subject.length>128)) return false;
  const bucket=Math.floor(now/policy.window);
  const scope=subject!==''?[action,'uid',subject,bucket]:[action,ip,bucket];
  const id=createHash('sha256').update(JSON.stringify(scope)).digest('hex');
  return check(await db.rpc('mc_consume_rate',{p_id:id,p_expiry:(bucket+2)*policy.window,p_max:policy.max}))===true;
 };
}
