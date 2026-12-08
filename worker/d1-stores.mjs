// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Cloudflare D1 stores for OTP challenges and application sessions with RAM caching.
// Compare-and-swap ensures concurrent OTP attempts cannot both consume a code.

export const D1_SESSION_CACHE_MAX_ENTRIES = 5000;
export const D1_SESSION_CACHE_TTL_MS = 60_000;
export const D1_SESSION_EXTEND_MIN_DELTA_MS = 15 * 60 * 1000;

const d1SessionCache = new Map();
const d1InFlightSessions = new Map();
let d1SessionInvalidationVersion = 0;

export function invalidateD1SessionCache(uidOrId) {
  d1SessionInvalidationVersion++;
  if (!uidOrId) {
    d1SessionCache.clear();
    return;
  }
  d1SessionCache.delete(uidOrId);
  for (const [key, entry] of d1SessionCache.entries()) {
    if (entry?.value?.uid === uidOrId) d1SessionCache.delete(key);
  }
}

function pruneD1SessionCache(now, maxEntries) {
  for (const [key, entry] of d1SessionCache.entries()) {
    if (!entry || entry.cachedUntil <= now || !entry.value || entry.value.expiresAt <= now) {
      d1SessionCache.delete(key);
    }
  }
  while (d1SessionCache.size >= maxEntries) {
    const oldestKey = d1SessionCache.keys().next().value;
    if (oldestKey === undefined) break;
    d1SessionCache.delete(oldestKey);
  }
}

export function createD1OtpStore(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('D1 required');
  return {
    async update(uid, update) {
      if (typeof uid !== 'string' || !uid || uid.length > 128 || typeof update !== 'function') {
        throw new TypeError('Invalid OTP update');
      }
      for (let tries = 0; tries < 12; tries++) {
        const row = await db.prepare('SELECT version, payload FROM otp_challenges WHERE uid = ?').bind(uid).first();
        const result = update(row ? JSON.parse(row.payload) : null);
        if (!result || !Object.hasOwn(result, 'next') || !Object.hasOwn(result, 'value')) {
          throw new TypeError('Invalid update');
        }
        if (!row && result.next == null) return result.value;
        let write;
        if (!row) {
          write = await db
            .prepare('INSERT OR IGNORE INTO otp_challenges (uid, version, payload) VALUES (?, 1, ?)')
            .bind(uid, JSON.stringify(result.next))
            .run();
        } else if (result.next == null) {
          write = await db
            .prepare('DELETE FROM otp_challenges WHERE uid = ? AND version = ?')
            .bind(uid, row.version)
            .run();
        } else {
          write = await db
            .prepare('UPDATE otp_challenges SET version = version + 1, payload = ? WHERE uid = ? AND version = ?')
            .bind(JSON.stringify(result.next), uid, row.version)
            .run();
        }
        if (write.meta?.changes === 1) return result.value;
      }
      throw new Error('Concurrent update limit');
    }
  };
}

export function createD1SessionStore(
  db,
  {
    cache = false,
    cacheMaxEntries = D1_SESSION_CACHE_MAX_ENTRIES,
    cacheTtlMs = D1_SESSION_CACHE_TTL_MS,
    extendMinDeltaMs = D1_SESSION_EXTEND_MIN_DELTA_MS,
    clock = Date.now
  } = {}
) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('D1 required');
  if (
    !Number.isSafeInteger(cacheMaxEntries) ||
    cacheMaxEntries < 1 ||
    !Number.isSafeInteger(cacheTtlMs) ||
    cacheTtlMs < 1 ||
    typeof clock !== 'function'
  ) {
    throw new TypeError('Invalid D1 session cache configuration');
  }
  const valid = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
  const storeInCache = (id, val, now) => {
    const cachedUntil = Math.min(val.expiresAt, now + cacheTtlMs);
    if (cachedUntil > now) {
      pruneD1SessionCache(now, cacheMaxEntries);
      d1SessionCache.set(id, { value: { ...val }, cachedUntil });
    }
  };

  return {
    async create(id, value) {
      if (
        !valid(id) ||
        !value ||
        typeof value.uid !== 'string' ||
        !value.uid ||
        value.uid.length > 128 ||
        !Number.isSafeInteger(value.createdAt) ||
        !Number.isSafeInteger(value.expiresAt) ||
        value.expiresAt <= value.createdAt
      ) {
        throw new TypeError('Invalid session');
      }
      await db
        .prepare('INSERT INTO sessions (id, uid, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(id, value.uid, value.createdAt, value.expiresAt)
        .run();
      if (cache) {
        storeInCache(id, { uid: value.uid, createdAt: value.createdAt, expiresAt: value.expiresAt }, clock());
      }
    },

    async get(id) {
      if (!valid(id)) return null;
      if (cache) {
        const now = clock();
        const cached = d1SessionCache.get(id);
        if (cached && cached.cachedUntil > now && cached.value.expiresAt > now) {
          d1SessionCache.delete(id);
          d1SessionCache.set(id, cached);
          return { ...cached.value };
        }
        if (cached) d1SessionCache.delete(id);
        const pending = d1InFlightSessions.get(id);
        if (pending) return pending.then(v => (v ? { ...v } : null));
      }
      const startVersion = d1SessionInvalidationVersion;
      const load = async () => {
        const row = await db
          .prepare('SELECT uid, created_at, expires_at FROM sessions WHERE id = ?')
          .bind(id)
          .first();
        if (!row) return null;
        const val = {
          uid: row.uid,
          createdAt: Number(row.created_at),
          expiresAt: Number(row.expires_at)
        };
        if (cache && d1SessionInvalidationVersion === startVersion) {
          storeInCache(id, val, clock());
        }
        return { ...val };
      };
      if (!cache) return load();
      const promise = load().finally(() => {
        if (d1InFlightSessions.get(id) === promise) d1InFlightSessions.delete(id);
      });
      d1InFlightSessions.set(id, promise);
      return promise.then(v => (v ? { ...v } : null));
    },

    async extend(id, expiresAt) {
      if (!valid(id) || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
        throw new TypeError('Invalid session expiry');
      }
      const now = clock();
      const cached = cache ? d1SessionCache.get(id) : null;
      if (
        cached &&
        cached.value &&
        Number.isSafeInteger(cached.value.expiresAt) &&
        Math.abs(expiresAt - cached.value.expiresAt) < extendMinDeltaMs
      ) {
        return;
      }
      await db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(expiresAt, id).run();
      if (cache && cached && cached.value) {
        // Update in-place without bumping global invalidation version for other users.
        storeInCache(id, { ...cached.value, expiresAt }, now);
      } else if (cache) {
        d1SessionCache.delete(id);
      }
    },

    async delete(id) {
      if (valid(id)) {
        await db.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();
        invalidateD1SessionCache(id);
      }
    },

    async deleteByUid(uid) {
      if (typeof uid === 'string' && uid && uid.length <= 128) {
        await db.prepare('DELETE FROM sessions WHERE uid = ?').bind(uid).run();
        invalidateD1SessionCache(uid);
      }
    }
  };
}
