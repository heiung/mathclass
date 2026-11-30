// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import authErrorModule from '../server/domain/auth-error.cjs';
const {AuthError}=authErrorModule;
const FIREBASE_KEYS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const verifiedTokenCache = new Map();
const inFlightVerifications = new Map();
let invalidationVersion = 0;
export const FIREBASE_CACHE_TTL_MS = 60_000;
export const FIREBASE_CACHE_MAX_ENTRIES = 2000;

export function invalidateFirebaseIdentityCache(uid) {
  if (typeof uid !== 'string' || !uid) return;
  invalidationVersion++;
  for (const [key, entry] of verifiedTokenCache.entries()) {
    if (entry?.identity?.uid === uid) verifiedTokenCache.delete(key);
  }
}

function pruneVerifiedTokenCache(now, maxEntries) {
  for (const [key, entry] of verifiedTokenCache.entries()) {
    if (!entry || entry.expiresAt <= now) verifiedTokenCache.delete(key);
  }
  while (verifiedTokenCache.size >= maxEntries) {
    const oldestKey = verifiedTokenCache.keys().next().value;
    if (oldestKey === undefined) break;
    verifiedTokenCache.delete(oldestKey);
  }
}

// Firebase tokens identify a user; callers must additionally require an OTP session.
export function createFirebaseVerifier({
  projectId,
  apiKey,
  keys = FIREBASE_KEYS,
  fetchImpl = fetch,
  cache,
  cacheMaxEntries = FIREBASE_CACHE_MAX_ENTRIES,
  cacheTtlMs = FIREBASE_CACHE_TTL_MS,
  clock = Date.now
}) {
  if (!/^[a-z0-9-]{1,100}$/.test(projectId || '') || typeof apiKey !== 'string' || !apiKey) throw new TypeError('Firebase configuration missing');
  if (!Number.isSafeInteger(cacheMaxEntries) || cacheMaxEntries < 1 || !Number.isSafeInteger(cacheTtlMs) || cacheTtlMs < 1 || typeof clock !== 'function') {
    throw new TypeError('Firebase cache configuration invalid');
  }
  const useCache = cache === true || (cache !== false && fetchImpl === fetch && keys === FIREBASE_KEYS);
  return async token => {
    if (typeof token !== 'string' || !token || token.length > 16384) throw new AuthError('IDENTITY_REQUIRED','Authentication required');
    const now = clock();
    const cacheKey = useCache ? createHash('sha256').update(`${projectId}:${token}`).digest('hex') : '';
    if (useCache) {
      const cached = verifiedTokenCache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        verifiedTokenCache.delete(cacheKey);
        verifiedTokenCache.set(cacheKey, cached);
        return cached.identity;
      }
      if (cached) verifiedTokenCache.delete(cacheKey);
      const pending = inFlightVerifications.get(cacheKey);
      if (pending) return pending;
    }

    const startInvalidationVersion = invalidationVersion;
    const runVerification = async () => {
      let payload;
      try { ({payload}=await jwtVerify(token, keys, { issuer: `https://securetoken.google.com/${projectId}`, audience: projectId, algorithms: ['RS256'], currentDate: new Date(now) })); }
      catch(error){
        if(['ERR_JWT_EXPIRED','ERR_JWT_CLAIM_VALIDATION_FAILED','ERR_JWS_SIGNATURE_VERIFICATION_FAILED','ERR_JWS_INVALID','ERR_JWT_INVALID','ERR_JOSE_ALG_NOT_ALLOWED','ERR_JOSE_NOT_SUPPORTED','ERR_JWKS_NO_MATCHING_KEY'].includes(error.code))throw new AuthError('IDENTITY_REQUIRED','Authentication required');
        throw new AuthError('IDENTITY_UNAVAILABLE','Dịch vụ xác thực đang gián đoạn. Vui lòng thử lại.',503);
      }
      if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128 || typeof payload.email !== 'string' || !payload.email || !Number.isSafeInteger(payload.auth_time) || payload.auth_time > Math.floor(clock() / 1000) + 15) throw new AuthError('IDENTITY_REQUIRED','Authentication required');
      const url = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;
      let response,data;
      try {
        response=await fetchImpl(url, { method:'POST', headers: { 'content-type':'application/json' }, body: JSON.stringify({ idToken: token }), signal: AbortSignal.timeout(10000) });
        data=await response.json();
      }catch {throw new AuthError('IDENTITY_UNAVAILABLE','Dịch vụ xác thực đang gián đoạn. Vui lòng thử lại.',503);}
      if (!response.ok) {
        if(['INVALID_ID_TOKEN','TOKEN_EXPIRED','USER_NOT_FOUND','USER_DISABLED'].includes(data?.error?.message))throw new AuthError('IDENTITY_REQUIRED','Authentication required');
        throw new AuthError('IDENTITY_UNAVAILABLE','Dịch vụ xác thực đang gián đoạn. Vui lòng thử lại.',503);
      }
      const user = data?.users?.[0];
      const validSince = user?.validSince === undefined ? 0 : Number(user.validSince);
      if (!user || user.localId !== payload.sub || user.email?.toLowerCase() !== payload.email?.toLowerCase() || user.disabled === true || !Number.isSafeInteger(validSince) || (validSince > 0 && payload.auth_time < validSince - 5)) throw new AuthError('IDENTITY_REQUIRED','Authentication required');
      const identity = { uid: user.localId, email: user.email.toLowerCase(), name: typeof user.displayName === 'string' && user.displayName ? user.displayName.slice(0,160) : user.email };
      Object.defineProperties(identity, {
        authTimeMs: { value: payload.auth_time * 1000, enumerable: false },
        validSinceMs: { value: validSince * 1000, enumerable: false },
        signInProvider: {
          value: typeof payload.firebase?.sign_in_provider === 'string' ? payload.firebase.sign_in_provider : '',
          enumerable: false
        },
        emailVerified: {
          value: payload.email_verified === true && user.emailVerified === true,
          enumerable: false
        }
      });
      if (useCache && invalidationVersion === startInvalidationVersion) {
        const storeNow = clock();
        const jwtExpMs = Number.isSafeInteger(payload.exp) ? payload.exp * 1000 - 15000 : storeNow + cacheTtlMs;
        const expiresAt = Math.min(jwtExpMs, storeNow + cacheTtlMs);
        if (expiresAt > storeNow) {
          pruneVerifiedTokenCache(storeNow, cacheMaxEntries);
          verifiedTokenCache.set(cacheKey, { identity, expiresAt });
        }
      }
      return identity;
    };

    if (!useCache) return runVerification();
    const promise = runVerification().finally(() => {
      if (inFlightVerifications.get(cacheKey) === promise) inFlightVerifications.delete(cacheKey);
    });
    inFlightVerifications.set(cacheKey, promise);
    return promise;
  };
}

