// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { createHash } from 'node:crypto';

export const D1_RATE_POLICIES = {
  begin: { max: 80, window: 900000 },
  beginGoogle: { max: 30, window: 900000 },
  beginGoogleIp: { max: 2500, window: 900000 },
  complete: { max: 100, window: 300000 },
  enrollment: { max: 50, window: 3600000 },
  urgent: { max: 3, window: 86400000 },
  staffRequest: { max: 20, window: 3600000 },
  forum: { max: 100, window: 3600000 },
  media: { max: 100, window: 3600000 },
  dataExport: { max: 10, window: 3600000 },
  dataRightsRequest: { max: 10, window: 3600000 }
};

export function createD1RateLimiter(db, clock = Date.now) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('D1 required');
  return async (request, action, subject = '') => {
    const rule = D1_RATE_POLICIES[action];
    const ip = request?.headers?.get?.('CF-Connecting-IP');
    const now = clock();
    if (!rule || !ip || ip.length > 80 || !Number.isSafeInteger(now)) return false;
    if (subject !== '' && (typeof subject !== 'string' || subject.length > 128)) return false;
    const bucket = Math.floor(now / rule.window);
    const scope = subject !== '' ? [action, 'uid', subject, bucket] : [action, ip, bucket];
    const key = createHash('sha256').update(JSON.stringify(scope)).digest('hex');
    const row = await db
      .prepare(
        'INSERT INTO rate_limits (id, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(id) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count'
      )
      .bind(key, (bucket + 2) * rule.window, rule.max)
      .first();
    return Boolean(row);
  };
}
