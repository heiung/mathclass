'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthFlow, DEFAULT_SESSION_LIFETIME_MS } = require('../server/domain/auth-flow.cjs');
function fixture() {
  const data = new Map(); let now = 1000000; let valid = true;
  const flow = createAuthFlow({ verifyIdentity: async token => token === 'firebase' ? { uid: 'u1', email: 'student@example.com' } : null,
    otp: { issue: async x => ({ identity: x.uid, challengeId: 'challenge' }), verify: async x => valid && x.uid === 'u1' && x.code === '123456' },
    sessions: {
      create: async (key, value) => data.set(key, value),
      get: async key => data.get(key),
      delete: async key => data.delete(key),
      deleteByUid: async uid => { for (const [k, v] of data.entries()) if (v.uid === uid) data.delete(k); }
    },
    clock: () => now, random: () => 'a'.repeat(43), lifetimeMs: 60000 });
  return { flow, data, advance: n => { now += n; }, invalidate: () => { valid = false; } };
}
test('identity alone does not authorize, OTP creates a hashed session and logout revokes it', async () => {
  const { flow, data } = fixture();
  assert.equal(await flow.authenticate('firebase'), null);
  assert.equal((await flow.begin('firebase')).identity, 'u1');
  await assert.rejects(flow.complete('firebase', 'challenge', '000000'));
  const session = await flow.complete('firebase', 'challenge', '123456');
  assert.equal(data.has(session.token), false);
  const authRes = await flow.authenticate(session.token);
  assert.deepEqual(authRes, { uid: 'u1' });
  assert.equal(typeof authRes.idHash, 'string');
  assert.equal(authRes.createdAt, 1000000);
  assert.equal(authRes.expiresAt, 1060000);
  await flow.logout(session.token);
  assert.equal(await flow.authenticate(session.token), null);
  const s2 = await flow.complete('firebase', 'challenge', '123456');
  await flow.logoutAll('u1');
  assert.equal(await flow.authenticate(s2.token), null);
});
test('expired sessions and invalid identities fail closed', async () => {
  const f = fixture();
  await assert.rejects(f.flow.begin('bad'));
  const session = await f.flow.complete('firebase', 'challenge', '123456');
  f.advance(60000);
  assert.equal(await f.flow.authenticate(session.token), null);
});
test('default 14-day idle sessions renew silently on activity, clamp legacy long expiry, and expire after 14 days idle', async () => {
  const data = new Map();
  let now = 1_800_000_000_000;
  let extensions = 0;
  const flow = createAuthFlow({
    verifyIdentity: async () => ({ uid: 'u1', email: 'student@example.com' }),
    otp: { issue: async x => ({ identity: x.uid, challengeId: 'c1' }), verify: async () => true },
    sessions: {
      create: async (key, value) => data.set(key, value),
      get: async key => data.get(key),
      extend: async (key, expiresAt) => {
        extensions++;
        const rec = data.get(key);
        if (rec) rec.expiresAt = expiresAt;
      },
      delete: async key => data.delete(key)
    },
    clock: () => now,
    random: () => 'b'.repeat(43)
  });
  assert.equal(DEFAULT_SESSION_LIFETIME_MS, 14 * 24 * 60 * 60 * 1000);
  const created = await flow.complete('firebase', 'c1', '123456');
  assert.equal(created.expiresAt, now + DEFAULT_SESSION_LIFETIME_MS);

  // Immediately calling renew before 6h elapsed should not write to store
  const early = await flow.renew(created.token);
  assert.deepEqual(early, { uid: 'u1', expiresAt: created.expiresAt, renewed: false });
  assert.equal(extensions, 0);

  // After 2 days of usage, renew rolls expiry forward by another 14 days
  now += 2 * 24 * 60 * 60 * 1000;
  const rolled = await flow.renew(created.token);
  assert.deepEqual(rolled, { uid: 'u1', expiresAt: now + DEFAULT_SESSION_LIFETIME_MS, renewed: true });
  assert.equal(extensions, 1);

  // Legacy 30-day session silently clamps back down to 14 days on next activity
  const key = [...data.keys()][0];
  data.get(key).expiresAt = now + 30 * 24 * 60 * 60 * 1000;
  const clamped = await flow.renew(created.token);
  assert.deepEqual(clamped, { uid: 'u1', expiresAt: now + DEFAULT_SESSION_LIFETIME_MS, renewed: true });
  assert.equal(extensions, 2);

  // Inactive for full 14 days -> session expires automatically
  now += DEFAULT_SESSION_LIFETIME_MS;
  assert.equal(await flow.authenticate(created.token), null);
  assert.equal(await flow.renew(created.token), null);
});

test('canSkipOtp allows direct session issuance on begin() without calling otp.issue while preserving OTP for others', async () => {
  const data = new Map();
  let otpIssued = 0;
  let now = 1_800_000_000_000;
  const flow = createAuthFlow({
    verifyIdentity: async t => (
      t === 'google-existing'
        ? { uid: 'g-old', email: 'old@gmail.com', signInProvider: 'google.com', emailVerified: true }
        : { uid: 'p-user', email: 'pass@gmail.com', signInProvider: 'password', emailVerified: true }
    ),
    otp: {
      issue: async x => { otpIssued++; return { challengeId: `ch-${x.uid}`, expiresAt: now + 300000 }; },
      verify: async () => true
    },
    canSkipOtp: async user => user.signInProvider === 'google.com' && user.emailVerified === true && user.uid === 'g-old',
    sessions: {
      create: async (key, value) => data.set(key, value),
      get: async key => data.get(key),
      delete: async key => data.delete(key)
    },
    clock: () => now,
    random: () => 'c'.repeat(43)
  });

  const direct = await flow.begin('google-existing');
  assert.equal(direct.authenticated, true);
  assert.equal(direct.token, 'c'.repeat(43));
  assert.equal(otpIssued, 0);
  assert.equal((await flow.authenticate(direct.token)).uid, 'g-old');

  const passwordLogin = await flow.begin('password-user');
  assert.equal(passwordLogin.authenticated, undefined);
  assert.equal(passwordLogin.challengeId, 'ch-p-user');
  assert.equal(otpIssued, 1);
});

test('requireConsent pauses new Google accounts before issuing OTP and proceeds once consentPrivacy is true', async () => {
  const data = new Map();
  let otpIssued = 0;
  const now = 1700000000000;
  const flow = createAuthFlow({
    verifyIdentity: async () => ({ uid: 'g-new', email: 'new@gmail.com', signInProvider: 'google.com', emailVerified: true }),
    otp: {
      issue: async x => { otpIssued++; return { challengeId: `ch-${x.uid}`, expiresAt: now + 300000 }; },
      verify: async () => true
    },
    requireConsent: async (user, opts) => user.signInProvider === 'google.com' && opts?.consentPrivacy !== true,
    sessions: {
      create: async (key, value) => data.set(key, value),
      get: async key => data.get(key),
      delete: async key => data.delete(key)
    },
    clock: () => now,
    random: () => 'd'.repeat(43)
  });

  const needsConsent = await flow.begin('google-new');
  assert.deepEqual(needsConsent, { requiresConsent: true, email: 'new@gmail.com', policyVersion: '1.2' });
  assert.equal(otpIssued, 0);

  const issued = await flow.begin('google-new', { consentPrivacy: true, policyVersion: '1.2' });
  assert.equal(issued.challengeId, 'ch-g-new');
  assert.equal(otpIssued, 1);
});
