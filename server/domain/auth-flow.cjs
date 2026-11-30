// Copyright (c) 2026 HeiuNG. All Rights Reserved.
'use strict';
const { randomBytes, createHash } = require('node:crypto');
const { AuthError } = require('./auth-error.cjs');

const DEFAULT_SESSION_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_SESSION_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_INTERVAL_MS = 6 * 60 * 60 * 1000;

// The caller must verify Firebase ID tokens with revocation checking enabled.
// Neither an ID token nor an OTP challenge alone is an application session.
function createAuthFlow({ verifyIdentity, otp, sessions, onVerified = async () => {}, canSkipOtp = async () => false, requireConsent = async () => false, clock = Date.now, random = () => randomBytes(32).toString('base64url'), lifetimeMs = DEFAULT_SESSION_LIFETIME_MS }) {
  if (typeof verifyIdentity !== 'function' || !otp || typeof otp.issue !== 'function' || typeof otp.verify !== 'function' || !sessions || typeof sessions.create !== 'function' || typeof sessions.get !== 'function' || typeof sessions.delete !== 'function' || typeof canSkipOtp !== 'function' || typeof requireConsent !== 'function' || !Number.isSafeInteger(lifetimeMs) || lifetimeMs < 60000 || lifetimeMs > MAX_SESSION_LIFETIME_MS) throw new TypeError('Auth configuration missing');
  const hash = token => createHash('sha256').update(token).digest('hex');
  async function identity(idToken) {
    if (typeof idToken !== 'string' || !idToken || idToken.length > 16384) throw new AuthError('IDENTITY_REQUIRED', 'Authentication required');
    const user = await verifyIdentity(idToken);
    if (!user || typeof user.uid !== 'string' || !user.uid || typeof user.email !== 'string' || !user.email || user.disabled === true) throw new AuthError('IDENTITY_REQUIRED', 'Authentication required');
    return user;
  }
  async function issueSession(user) {
    const token = random();
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid session generator');
    const now = clock();
    if (!Number.isSafeInteger(now)) throw new Error('Invalid clock');
    await onVerified(user);
    await sessions.create(hash(token), { uid: user.uid, createdAt: now, expiresAt: now + lifetimeMs });
    return { token, expiresAt: now + lifetimeMs };
  }
  async function begin(idToken, options = {}) {
    const user = await identity(idToken);
    if (await canSkipOtp(user, options)) {
      const created = await issueSession(user);
      return { authenticated: true, token: created.token, expiresAt: created.expiresAt };
    }
    if (await requireConsent(user, options)) {
      return { requiresConsent: true, email: user.email, policyVersion: options?.policyVersion || '1.1' };
    }
    return otp.issue({ uid: user.uid, email: user.email });
  }
  async function complete(idToken, challengeId, code) {
    const user = await identity(idToken);
    if (!await otp.verify({ uid: user.uid, email: user.email, challengeId, code })) throw new AuthError('INVALID_OTP', 'Invalid or expired code', 400);
    return issueSession(user);
  }
  async function authenticate(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const idHash = hash(token);
    const record = await sessions.get(idHash);
    const now = clock();
    if (!Number.isSafeInteger(now) || !record || typeof record.uid !== 'string' || !record.uid || !Number.isSafeInteger(record.expiresAt) || now >= record.expiresAt) return null;
    const result = { uid: record.uid };
    Object.defineProperties(result, {
      idHash: { value: idHash, enumerable: false },
      createdAt: { value: record.createdAt, enumerable: false },
      expiresAt: { value: record.expiresAt, enumerable: false }
    });
    return result;
  }
  async function renew(token, { minIntervalMs = SESSION_RENEW_INTERVAL_MS } = {}) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const idHash = hash(token);
    const record = await sessions.get(idHash);
    const now = clock();
    if (!Number.isSafeInteger(now) || !record || typeof record.uid !== 'string' || !record.uid || !Number.isSafeInteger(record.expiresAt) || now >= record.expiresAt) return null;
    const nextExpiresAt = now + lifetimeMs;
    const effectiveInterval = Number.isSafeInteger(minIntervalMs) && minIntervalMs >= 0
      ? Math.min(minIntervalMs, Math.floor(lifetimeMs / 2))
      : Math.floor(lifetimeMs / 2);
    const needsExtend = nextExpiresAt - record.expiresAt >= effectiveInterval;
    const needsClamp = record.expiresAt > nextExpiresAt + effectiveInterval;
    if (typeof sessions.extend === 'function' && (needsExtend || needsClamp)) {
      await sessions.extend(idHash, nextExpiresAt);
      return { uid: record.uid, expiresAt: nextExpiresAt, renewed: true };
    }
    return { uid: record.uid, expiresAt: record.expiresAt, renewed: false };
  }
  async function logout(token) {
    if (typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)) await sessions.delete(hash(token));
  }
  async function logoutAll(uid) {
    if (typeof uid === 'string' && uid && typeof sessions.deleteByUid === 'function') await sessions.deleteByUid(uid);
  }
  return { begin, complete, authenticate, renew, logout, logoutAll };
}
module.exports = {
  createAuthFlow,
  DEFAULT_SESSION_LIFETIME_MS,
  MAX_SESSION_LIFETIME_MS,
  SESSION_RENEW_INTERVAL_MS
};


