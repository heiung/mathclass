import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { createFirebaseVerifier, invalidateFirebaseIdentityCache, FIREBASE_CACHE_MAX_ENTRIES, FIREBASE_CACHE_TTL_MS } from '../worker/firebase-identity.mjs';
test('Firebase verifier checks signature, audience, account state and revocation', async () => {
 const { privateKey, publicKey } = await generateKeyPair('RS256');
 const now = Math.floor(Date.now()/1000);
 const token = await new SignJWT({email:'student@example.com',auth_time:now-10}).setProtectedHeader({alg:'RS256'}).setIssuer('https://securetoken.google.com/test-project').setAudience('test-project').setSubject('student').setIssuedAt(now-10).setExpirationTime(now+600).sign(privateKey);
 let user={localId:'student',email:'student@example.com',validSince:String(now-11)};
 const verify=createFirebaseVerifier({projectId:'test-project',apiKey:'public-config',keys:publicKey,fetchImpl:async()=>({ok:true,json:async()=>({users:[user]})})});
 const verified = await verify(token);
 assert.deepEqual(verified,{uid:'student',email:'student@example.com',name:'student@example.com'});
 assert.equal(verified.authTimeMs, (now - 10) * 1000);
 assert.equal(verified.validSinceMs, (now - 11) * 1000);
 assert.equal(verified.signInProvider, '');
 assert.equal(verified.emailVerified, false);
 invalidateFirebaseIdentityCache('student');

 const googleToken = await new SignJWT({
  email: 'student@example.com',
  email_verified: true,
  auth_time: now - 10,
  firebase: { sign_in_provider: 'google.com' }
 }).setProtectedHeader({alg:'RS256'}).setIssuer('https://securetoken.google.com/test-project').setAudience('test-project').setSubject('student').setIssuedAt(now-10).setExpirationTime(now+600).sign(privateKey);
 user = { localId: 'student', email: 'student@example.com', emailVerified: true, validSince: String(now - 11) };
 const googleVerified = await verify(googleToken);
 assert.equal(googleVerified.signInProvider, 'google.com');
 assert.equal(googleVerified.emailVerified, true);
 invalidateFirebaseIdentityCache('student');
 user={...user,disabled:true}; await assert.rejects(verify(token));
 user={...user,disabled:false,validSince:String(now)}; await assert.rejects(verify(token));
 const wrong=createFirebaseVerifier({projectId:'other-project',apiKey:'public-config',keys:publicKey,fetchImpl:async()=>({ok:true,json:async()=>({users:[user]})})}); await assert.rejects(wrong(token));
});

test('temporary Google failures are retryable and do not masquerade as a revoked identity', async () => {
 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const now=Math.floor(Date.now()/1000);
 const token=await new SignJWT({email:'student@example.com',auth_time:now-10}).setProtectedHeader({alg:'RS256'}).setIssuer('https://securetoken.google.com/test-project').setAudience('test-project').setSubject('student').setIssuedAt(now-10).setExpirationTime(now+600).sign(privateKey);
 const unavailable=createFirebaseVerifier({projectId:'test-project',apiKey:'test',keys:publicKey,fetchImpl:async()=>{throw new TypeError('private network detail');}});
 await assert.rejects(unavailable(token),error=>error.status===503&&error.code==='IDENTITY_UNAVAILABLE'&&!error.message.includes('private'));
 const invalid=createFirebaseVerifier({projectId:'test-project',apiKey:'test',keys:publicKey,fetchImpl:async()=>({ok:false,json:async()=>({error:{message:'INVALID_ID_TOKEN'}})})});
 await assert.rejects(invalid(token),error=>error.status===401&&error.code==='IDENTITY_REQUIRED');
 await assert.rejects(invalid('malformed-token'),error=>error.status===401&&error.code==='IDENTITY_REQUIRED');
});

async function makeSignedToken(privateKey, { projectId, uid, email, nowSec }) {
 return new SignJWT({ email, auth_time: nowSec - 10 })
  .setProtectedHeader({ alg: 'RS256' })
  .setIssuer(`https://securetoken.google.com/${projectId}`)
  .setAudience(projectId)
  .setSubject(uid)
  .setIssuedAt(nowSec - 10)
  .setExpirationTime(nowSec + 600)
  .sign(privateKey);
}

test('cache handles 500+ concurrent users without thrashing', async () => {
 assert.ok(FIREBASE_CACHE_MAX_ENTRIES >= 2000);
 assert.equal(FIREBASE_CACHE_TTL_MS, 60_000);
 const { privateKey, publicKey } = await generateKeyPair('RS256');
 const nowMs = Date.now();
 const nowSec = Math.floor(nowMs / 1000);
 const projectId = 'proj-500-users';
 const tokens = [];
 const byToken = new Map();
 for (let i = 1; i <= 500; i++) {
  const uid = `stu-500-${i}`;
  const email = `stu${i}@example.com`;
  const token = await makeSignedToken(privateKey, { projectId, uid, email, nowSec });
  tokens.push(token);
  byToken.set(token, { localId: uid, email, validSince: String(nowSec - 20) });
 }
 let fetchCalls = 0;
 const verify = createFirebaseVerifier({
  projectId,
  apiKey: 'public-config',
  keys: publicKey,
  cache: true,
  clock: () => nowMs,
  fetchImpl: async (_url, init) => {
   fetchCalls++;
   const { idToken } = JSON.parse(init.body);
   return { ok: true, json: async () => ({ users: [byToken.get(idToken)] }) };
  }
 });
 await Promise.all(tokens.map(t => verify(t)));
 assert.equal(fetchCalls, 500);
 await Promise.all(tokens.map(t => verify(t)));
 assert.equal(fetchCalls, 500);
 for (let i = 1; i <= 500; i++) invalidateFirebaseIdentityCache(`stu-500-${i}`);
});

test('cache enforces LRU eviction and expires entries after TTL', async () => {
 const { privateKey, publicKey } = await generateKeyPair('RS256');
 let nowMs = Date.now();
 const nowSec = Math.floor(nowMs / 1000);
 const projectId = 'proj-lru-ttl';
 const tokenA = await makeSignedToken(privateKey, { projectId, uid: 'lru-a', email: 'a@example.com', nowSec });
 const tokenB = await makeSignedToken(privateKey, { projectId, uid: 'lru-b', email: 'b@example.com', nowSec });
 const tokenC = await makeSignedToken(privateKey, { projectId, uid: 'lru-c', email: 'c@example.com', nowSec });
 const users = new Map([
  [tokenA, { localId: 'lru-a', email: 'a@example.com', validSince: String(nowSec - 20) }],
  [tokenB, { localId: 'lru-b', email: 'b@example.com', validSince: String(nowSec - 20) }],
  [tokenC, { localId: 'lru-c', email: 'c@example.com', validSince: String(nowSec - 20) }]
 ]);
 let fetchCalls = 0;
 const verify = createFirebaseVerifier({
  projectId,
  apiKey: 'public-config',
  keys: publicKey,
  cache: true,
  cacheMaxEntries: 2,
  cacheTtlMs: 60_000,
  clock: () => nowMs,
  fetchImpl: async (_url, init) => {
   fetchCalls++;
   const { idToken } = JSON.parse(init.body);
   return { ok: true, json: async () => ({ users: [users.get(idToken)] }) };
  }
 });

 await verify(tokenA);
 await verify(tokenB);
 assert.equal(fetchCalls, 2);
 // Touch A so B becomes the least-recently-used entry
 await verify(tokenA);
 assert.equal(fetchCalls, 2);
 // Inserting C evicts B, keeping A cached
 await verify(tokenC);
 assert.equal(fetchCalls, 3);
 await verify(tokenA);
 assert.equal(fetchCalls, 3);
 await verify(tokenB);
 assert.equal(fetchCalls, 4);

 // Advancing past 60s TTL expires cached entries
 nowMs += 60_001;
 await verify(tokenB);
 assert.equal(fetchCalls, 5);
 for (const uid of ['lru-a', 'lru-b', 'lru-c']) invalidateFirebaseIdentityCache(uid);
});

test('in-flight deduplication shares a single lookup and invalidation blocks stale writes', async () => {
 const { privateKey, publicKey } = await generateKeyPair('RS256');
 const nowMs = Date.now();
 const nowSec = Math.floor(nowMs / 1000);
 const projectId = 'proj-dedup-race';
 const token1 = await makeSignedToken(privateKey, { projectId, uid: 'dedup-u1', email: 'u1@example.com', nowSec });
 const token2 = await makeSignedToken(privateKey, { projectId, uid: 'dedup-u2', email: 'u2@example.com', nowSec });

 let fetchCalls = 0;
 let releaseLookup;
 const lookupEntered = new Promise(resolve => { releaseLookup = resolve; });
 let resolveFetch;

 const verify = createFirebaseVerifier({
  projectId,
  apiKey: 'public-config',
  keys: publicKey,
  cache: true,
  clock: () => nowMs,
  fetchImpl: async (_url, init) => {
   fetchCalls++;
   const { idToken } = JSON.parse(init.body);
   if (idToken === token1) {
    return { ok: true, json: async () => ({ users: [{ localId: 'dedup-u1', email: 'u1@example.com', validSince: String(nowSec - 20) }] }) };
   }
   releaseLookup();
   await new Promise(resolve => { resolveFetch = resolve; });
   return { ok: true, json: async () => ({ users: [{ localId: 'dedup-u2', email: 'u2@example.com', validSince: String(nowSec - 20) }] }) };
  }
 });

 // 5 concurrent calls for token1 collapse into 1 lookup
 const parallel = await Promise.all([verify(token1), verify(token1), verify(token1), verify(token1), verify(token1)]);
 assert.equal(fetchCalls, 1);
 assert.ok(parallel.every(id => id.uid === 'dedup-u1'));

 // Invalidation during an in-flight verification prevents stale cache write
 const inflight = verify(token2);
 await lookupEntered;
 invalidateFirebaseIdentityCache('dedup-u2');
 resolveFetch();
 const res2 = await inflight;
 assert.equal(res2.uid, 'dedup-u2');
 assert.equal(fetchCalls, 2);

 // Subsequent call must perform a fresh lookup instead of hitting stale cache
 const verify2 = createFirebaseVerifier({
  projectId,
  apiKey: 'public-config',
  keys: publicKey,
  cache: true,
  clock: () => nowMs,
  fetchImpl: async () => {
   fetchCalls++;
   return { ok: true, json: async () => ({ users: [{ localId: 'dedup-u2', email: 'u2@example.com', validSince: String(nowSec - 20) }] }) };
  }
 });
 await verify2(token2);
 assert.equal(fetchCalls, 3);
 invalidateFirebaseIdentityCache('dedup-u1');
 invalidateFirebaseIdentityCache('dedup-u2');
});

