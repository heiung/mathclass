import test from 'node:test';import assert from 'node:assert/strict';import worker,{createWorker} from '../worker/index.mjs';import {createHash} from 'node:crypto';
const origin='https://mathcenter.example.com';
const env={ALLOWED_ORIGIN:origin,SUPABASE_URL:'https://demoprojectref000001.supabase.co',SUPABASE_SECRET:'test-only',OTP_SECRET:'x'.repeat(32),MAIL_SECRET:'x'.repeat(32),MAIL_ENDPOINT:'https://script.google.com/macros/s/test/exec',FIREBASE_API_KEY:'public-config'};
test('unconfigured Worker and cross-origin requests fail closed',async()=>{
 const r=await worker.fetch(new Request('https://example.test/api/auth/begin',{method:'POST',headers:{origin}}),{ALLOWED_ORIGIN:origin});assert.equal(r.status,503);
 const health=await worker.fetch(new Request('https://example.test/api/health?sync=1'),{});assert.equal(health.status,200);assert.equal((await health.json()).sync,undefined);
 const bad=await worker.fetch(new Request('https://example.test/api/me',{headers:{origin:'https://evil.test'}}),env);assert.equal(bad.status,403);assert.equal(bad.headers.get('access-control-allow-origin'),null);
 const options=await worker.fetch(new Request('https://example.test/api/me',{method:'OPTIONS',headers:{origin,'access-control-request-method':'GET','access-control-request-headers':'Authorization, X-Firebase-Token'}}),env);assert.equal(options.status,204);assert.equal(options.headers.get('access-control-allow-origin'),origin);assert.equal(options.headers.get('access-control-allow-credentials'),null);
});

test('health distinguishes configuration from database connectivity',async()=>{
 let reads=0,failed=false;
 const db={from(){return {select(){return this;},async limit(){reads++;return failed?{error:{message:'offline'}}:{data:[],error:null};}};}};
 const app=createWorker({db});const req=()=>new Request('https://example.test/api/health');
 const first=await (await app.fetch(req(),env)).json();assert.equal(first.configured,true);assert.equal(first.ready,true);assert.equal(first.checks.database,'ok');assert.equal(first.checks.mail,'not_checked');
 await app.fetch(req(),env);assert.equal(reads,1);
 failed=true;const offline=createWorker({db});const result=await (await offline.fetch(req(),env)).json();assert.equal(result.configured,true);assert.equal(result.ready,false);assert.equal(result.checks.database,'unavailable');
});
test('CORS preflights enforce the exact website, method and header allowlist without touching the database',async()=>{
 const app=createWorker({db:{from(){throw Error('Preflight must not query data');}}});
 const headers={origin,'access-control-request-method':'POST','access-control-request-headers':'authorization, content-type, x-firebase-token'};
 const preflight=(changes={},config=env,path='/api/enrollment/submit')=>app.fetch(new Request('https://example.test'+path,{method:'OPTIONS',headers:{...headers,...changes}}),config);
 const good=await preflight();assert.equal(good.status,204);assert.equal(good.headers.get('access-control-max-age'),'600');assert.match(good.headers.get('vary'),/Access-Control-Request-Headers/);assert.match(good.headers.get('vary'),/Origin/);
 for(const changes of [{origin:'null'},{origin:'https://mathcenter.example.com.evil.test'},{'access-control-request-method':'DELETE'},{'access-control-request-headers':'authorization,x-unapproved'}])assert.equal((await preflight(changes)).status,403);
 assert.equal((await preflight({},env,'/other')).status,403);
 for(const allowed of ['*','https://evil.test',undefined]){const bad=await preflight({}, {...env,ALLOWED_ORIGIN:allowed});assert.equal(bad.status,403);assert.equal(bad.headers.get('access-control-allow-origin'),null);}
});
test('browser-visible authorization errors have CORS and no-store headers; absent origins gain no access',async()=>{
 const unauthorized=await worker.fetch(new Request('https://example.test/api/me',{headers:{origin,authorization:'ConnectionCheck','x-firebase-token':'connection-check'}}),env);
 assert.equal(unauthorized.status,401);assert.equal(unauthorized.headers.get('access-control-allow-origin'),origin);assert.equal(unauthorized.headers.get('cache-control'),'no-store');
 const absent=await worker.fetch(new Request('https://example.test/api/me'),env);assert.equal(absent.status,403);assert.equal(absent.headers.get('access-control-allow-origin'),null);assert.match(absent.headers.get('vary'),/Origin/);
});
test('Firebase ID token cannot replace an OTP session; session must belong to the current Firebase identity',async()=>{
 const token='a'.repeat(43),hash=createHash('sha256').update(token).digest('hex');
 const db={from(name){assert.equal(name,'mc_sessions');return {select(){return {eq(_,value){return {maybeSingle:async()=>({data:value===hash?{uid:'owner',created_at:Date.now()-1000,expires_at:Date.now()+60000}:null,error:null})}}}}}}};
 const app=createWorker({db,verify:async()=>({uid:'different-user'})});
 for(const authorization of ['Bearer firebase-token',`Session ${token}`]){const r=await app.fetch(new Request('https://example.test/api/me',{headers:{origin,authorization,'x-firebase-token':'firebase'}}),env);assert.equal(r.status,401);}
});
test('concurrent lesson uploads are bounded per worker and the slot is released after failure',async()=>{
 const token='a'.repeat(43),hash=createHash('sha256').update(token).digest('hex');
 const db={rpc:async()=>({data:true,error:null}),from(name){let value;const q={select(){return q},eq(_,v){value=v;return q},maybeSingle:async()=>({data:name==='mc_sessions'&&value===hash?{uid:'owner',created_at:Date.now()-1000,expires_at:Date.now()+60000}:name==='mc_accounts'?{uid:'owner',display_name:'Owner',email:'test@example.test',status:'active',roles:['admin']}:null,error:null}),then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)}};return q}};
 let release,started;const entered=new Promise(resolve=>{started=resolve});let calls=0;
 const app=createWorker({db,verify:async()=>({uid:'owner'}),business:async()=>{calls++;if(calls===1){started();await new Promise(resolve=>{release=resolve});throw Error('synthetic failure');}return new Response('{}',{status:200});}});
 const send=()=>app.fetch(new Request('https://example.test/api/classes/c/lessons/l/files',{method:'POST',headers:{origin,authorization:`Session ${token}`,'x-firebase-token':'test','CF-Connecting-IP':'127.0.0.1'}}),env);
 const first=send();await entered;assert.equal((await send()).status,429);release();assert.equal((await first).status,500);assert.equal((await send()).status,200);assert.equal(calls,2);
});

test('sessions created before Firebase revocation (validSinceMs), after logout, or after account disable/unlock or role change are rejected', async () => {
 const token = 'z'.repeat(43);
 const tokenHash = createHash('sha256').update(token).digest('hex');
 const now = Date.now();
 const tables = {
  mc_sessions: [{ id: tokenHash, uid: 'user-1', created_at: now - 60_000, expires_at: now + 3_600_000 }],
  mc_accounts: [
   { uid: 'user-1', display_name: 'HS 1', email: 'hs1@example.test', status: 'active', roles: ['student', 'teacher'], pending_staff_role: null },
   { uid: 'admin-1', display_name: 'Admin', email: 'adm@example.test', status: 'active', roles: ['admin'], pending_staff_role: null }
  ],
  mc_class_memberships: [],
  mc_parent_links: []
 };
 const db = {
  from(name) {
   let rows = tables[name] || [];
   const filters = [];
   let action = 'select';
   let patch = null;
   let single = false;
   const q = {
    select() { return q; },
    eq(k, v) { filters.push(r => r[k] === v); return q; },
    in(k, vals) { filters.push(r => vals.includes(r[k])); return q; },
    update(p) { action = 'update'; patch = p; return q; },
    delete() { action = 'delete'; return q; },
    maybeSingle() { single = true; return q; },
    then(resolve) {
     if (action === 'delete') {
      const removed = [];
      tables[name] = rows.filter(r => {
       const match = filters.every(fn => fn(r));
       if (match) removed.push(r);
       return !match;
      });
      return Promise.resolve({ data: removed, error: null }).then(resolve);
     }
     const matched = rows.filter(r => filters.every(fn => fn(r)));
     if (action === 'update') {
      for (const r of matched) Object.assign(r, patch);
      return Promise.resolve({ data: matched, error: null }).then(resolve);
     }
     return Promise.resolve({ data: single ? matched[0] || null : matched, error: null }).then(resolve);
    }
   };
   return q;
  }
 };

 {
  const identityWithRevoke = { uid: 'user-1', email: 'hs1@example.test', name: 'HS 1' };
  Object.defineProperties(identityWithRevoke, {
   authTimeMs: { value: now - 10_000, enumerable: false },
   validSinceMs: { value: now - 5_000, enumerable: false }
  });
  const app = createWorker({ db, verify: async () => identityWithRevoke });
  const r = await app.fetch(new Request('https://example.test/api/me', {
   headers: { origin, authorization: `Session ${token}`, 'x-firebase-token': 'fb' }
  }), env);
  assert.equal(r.status, 401);
  assert.equal(tables.mc_sessions.length, 0);
 }

 {
  tables.mc_sessions.push({ id: tokenHash, uid: 'user-1', created_at: now - 1000, expires_at: now + 3_600_000 });
  const app = createWorker({ db, verify: async () => ({ uid: 'user-1', email: 'hs1@example.test' }) });
  assert.equal((await app.fetch(new Request('https://example.test/api/me', { headers: { origin, authorization: `Session ${token}`, 'x-firebase-token': 'fb' } }), env)).status, 200);
  assert.equal((await app.fetch(new Request('https://example.test/api/auth/logout', { method: 'POST', headers: { origin, authorization: `Session ${token}`, 'x-firebase-token': 'fb' } }), env)).status, 200);
  assert.equal(tables.mc_sessions.length, 0);
  assert.equal((await app.fetch(new Request('https://example.test/api/me', { headers: { origin, authorization: `Session ${token}`, 'x-firebase-token': 'fb' } }), env)).status, 401);
 }

 {
  const admToken = 'a'.repeat(43);
  const admHash = createHash('sha256').update(admToken).digest('hex');
  tables.mc_sessions.push(
   { id: tokenHash, uid: 'user-1', created_at: now - 1000, expires_at: now + 3_600_000 },
   { id: admHash, uid: 'admin-1', created_at: now - 1000, expires_at: now + 3_600_000 }
  );
  const app = createWorker({
   db,
   verify: async t => ({ uid: t === 'adm-fb' ? 'admin-1' : 'user-1' })
  });
  const lockRes = await app.fetch(new Request('https://example.test/api/admin/accounts', {
   method: 'POST',
   headers: { origin, authorization: `Session ${admToken}`, 'x-firebase-token': 'adm-fb', 'content-type': 'application/json' },
   body: JSON.stringify({ uid: 'user-1', status: 'disabled', roles: ['student', 'teacher'] })
  }), env);
  assert.equal(lockRes.status, 200);
  assert.equal(tables.mc_sessions.some(s => s.uid === 'user-1'), false);

  const unlockRes = await app.fetch(new Request('https://example.test/api/admin/accounts', {
   method: 'POST',
   headers: { origin, authorization: `Session ${admToken}`, 'x-firebase-token': 'adm-fb', 'content-type': 'application/json' },
   body: JSON.stringify({ uid: 'user-1', status: 'active', roles: ['student', 'teacher'] })
  }), env);
  assert.equal(unlockRes.status, 200);
  assert.equal((await app.fetch(new Request('https://example.test/api/me', { headers: { origin, authorization: `Session ${token}`, 'x-firebase-token': 'fb' } }), env)).status, 401);

  tables.mc_sessions.push({ id: tokenHash, uid: 'user-1', created_at: now - 1000, expires_at: now + 3_600_000 });
  const roleRes = await app.fetch(new Request('https://example.test/api/admin/accounts', {
   method: 'POST',
   headers: { origin, authorization: `Session ${admToken}`, 'x-firebase-token': 'adm-fb', 'content-type': 'application/json' },
   body: JSON.stringify({ uid: 'user-1', status: 'active', roles: ['student'] })
  }), env);
  assert.equal(roleRes.status, 200);
  assert.equal(tables.mc_sessions.some(s => s.uid === 'user-1'), false);
 }
});

test('Google login skips OTP only when account already exists and is not disabled; new Google signup and password logins still require OTP', async t => {
 const tables = {
  mc_accounts: [
   { uid: 'google-active', display_name: 'G Active', email: 'ga@gmail.com', status: 'active', roles: ['student'] },
   { uid: 'google-pending', display_name: 'G Pending', email: 'gp@gmail.com', status: 'pending', roles: [] },
   { uid: 'google-disabled', display_name: 'G Disabled', email: 'gd@gmail.com', status: 'disabled', roles: ['student'] },
   { uid: 'pass-active', display_name: 'P Active', email: 'pa@gmail.com', status: 'active', roles: ['student'] }
  ],
  mc_sessions: [],
  mc_otp_challenges: [],
  mc_class_memberships: [],
  mc_parent_links: []
 };
 const db = {
  async rpc() { return { data: true, error: null }; },
  from(name) {
   const filters = [];
   let action = 'select';
   let payload = null;
   let single = false;
   const q = {
    select() { return q; },
    insert(row) { action = 'insert'; payload = row; return q; },
    upsert(row) { action = 'upsert'; payload = row; return q; },
    update(row) { action = 'update'; payload = row; return q; },
    delete() { action = 'delete'; return q; },
    eq(k, v) { filters.push(r => r[k] === v); return q; },
    in(k, vals) { filters.push(r => vals.includes(r[k])); return q; },
    maybeSingle() { single = true; return q; },
    then(resolve) {
     const list = tables[name] || (tables[name] = []);
     if (action === 'insert') {
      list.push({ ...payload });
      return Promise.resolve({ data: [payload], error: null }).then(resolve);
     }
     if (action === 'upsert') {
      if (!list.some(r => r.uid === payload.uid)) list.push({ ...payload });
      return Promise.resolve({ data: [payload], error: null }).then(resolve);
     }
     const matched = list.filter(r => filters.every(fn => fn(r)));
     if (action === 'update') {
      for (const r of matched) Object.assign(r, payload);
      return Promise.resolve({ data: matched, error: null }).then(resolve);
     }
     if (action === 'delete') {
      tables[name] = list.filter(r => !filters.every(fn => fn(r)));
      return Promise.resolve({ data: matched, error: null }).then(resolve);
     }
     return Promise.resolve({ data: single ? matched[0] || null : matched, error: null }).then(resolve);
    }
   };
   return q;
  }
 };

 let mailCalls = 0;
 t.mock.method(globalThis, 'fetch', async () => {
  mailCalls++;
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
 });

 const identities = {
  'tok-google-new': { uid: 'google-brand-new', email: 'newg@gmail.com', name: 'New Google', signInProvider: 'google.com', emailVerified: true },
  'tok-google-active': { uid: 'google-active', email: 'ga@gmail.com', name: 'G Active', signInProvider: 'google.com', emailVerified: true },
  'tok-google-pending': { uid: 'google-pending', email: 'gp@gmail.com', name: 'G Pending', signInProvider: 'google.com', emailVerified: true },
  'tok-google-disabled': { uid: 'google-disabled', email: 'gd@gmail.com', name: 'G Disabled', signInProvider: 'google.com', emailVerified: true },
  'tok-google-unverified': { uid: 'google-active', email: 'ga@gmail.com', name: 'G Active', signInProvider: 'google.com', emailVerified: false },
  'tok-pass-active': { uid: 'pass-active', email: 'pa@gmail.com', name: 'P Active', signInProvider: 'password', emailVerified: true }
 };

 const app = createWorker({ db, verify: async token => identities[token] });
 const beginReq = (token, body) => app.fetch(new Request('https://example.test/api/auth/begin', {
  method: 'POST',
  headers: {
   origin,
   authorization: `Bearer ${token}`,
   'CF-Connecting-IP': '198.51.100.10',
   ...(body ? { 'content-type': 'application/json' } : {})
  },
  ...(body ? { body: JSON.stringify(body) } : {})
 }), env);

 // 1. Brand-new Google signup without consent -> returns requiresConsent and does NOT send OTP mail
 const consentPromptRes = await beginReq('tok-google-new');
 assert.equal(consentPromptRes.status, 200);
 const consentPromptJson = await consentPromptRes.json();
 assert.equal(consentPromptJson.requiresConsent, true);
 assert.equal(consentPromptJson.email, 'newg@gmail.com');
 assert.equal(consentPromptJson.authenticated, undefined);
 assert.equal(mailCalls, 0);

 // 1b. Brand-new Google signup WITH consentPrivacy: true -> issues OTP email
 const newGoogleRes = await beginReq('tok-google-new', { consentPrivacy: true, policyVersion: '1.1' });
 assert.equal(newGoogleRes.status, 200);
 const newGoogleJson = await newGoogleRes.json();
 assert.equal(newGoogleJson.authenticated, undefined);
 assert.match(newGoogleJson.challengeId, /^[a-f0-9]{32}$/);
 assert.equal(mailCalls, 1);

 // 2. Existing active Google account -> skips OTP (0 mail), returns active session immediately
 const activeGoogleRes = await beginReq('tok-google-active');
 assert.equal(activeGoogleRes.status, 200);
 const activeGoogleJson = await activeGoogleRes.json();
 assert.equal(activeGoogleJson.authenticated, true);
 assert.match(activeGoogleJson.token, /^[A-Za-z0-9_-]{43}$/);
 assert.equal(mailCalls, 1);
 const meRes = await app.fetch(new Request('https://example.test/api/me', {
  headers: { origin, authorization: `Session ${activeGoogleJson.token}`, 'x-firebase-token': 'tok-google-active' }
 }), env);
 assert.equal(meRes.status, 200);
 assert.equal((await meRes.json()).uid, 'google-active');

 // 3. Existing pending Google account -> skips OTP so user reaches onboarding/pending status without re-OTP
 const pendingGoogleRes = await beginReq('tok-google-pending');
 assert.equal(pendingGoogleRes.status, 200);
 const pendingGoogleJson = await pendingGoogleRes.json();
 assert.equal(pendingGoogleJson.authenticated, true);
 assert.equal(mailCalls, 1);

 // 4. Existing Email/Password account -> MUST still require OTP email
 const passRes = await beginReq('tok-pass-active');
 assert.equal(passRes.status, 200);
 const passJson = await passRes.json();
 assert.equal(passJson.authenticated, undefined);
 assert.match(passJson.challengeId, /^[a-f0-9]{32}$/);
 assert.equal(mailCalls, 2);

 // 5. Disabled or unverified Google login cannot bypass OTP
 const disRes = await beginReq('tok-google-disabled');
 assert.equal((await disRes.json()).authenticated, undefined);
 assert.equal(mailCalls, 3);
 const unvRes = await beginReq('tok-google-unverified');
 assert.equal((await unvRes.json()).authenticated, undefined);
 assert.equal(mailCalls, 4);
});
