// Copyright (c) 2026 HeiuNG. All Rights Reserved.
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function computeAgeYears(dobIso, refMs = Date.now()) {
  if (typeof dobIso !== 'string') return null;
  const trimmed = dobIso.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  const vnNow = new Date((Number.isFinite(Number(refMs)) ? Number(refMs) : Date.now()) + 7 * 3600_000);
  const nowYear = vnNow.getUTCFullYear();
  const nowMonth = vnNow.getUTCMonth() + 1;
  const nowDay = vnNow.getUTCDate();
  let age = nowYear - year;
  if (nowMonth < month || (nowMonth === month && nowDay < day)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

export function isUnder16(dobIso, refMs = Date.now()) {
  const age = computeAgeYears(dobIso, refMs);
  return age !== null && age < 16;
}

export function validateOptionalEmail(raw) {
  const email = typeof raw === 'string' ? raw.trim() : '';
  if (!email) return { valid: true, email: '', error: '' };
  if (email.length > 254 || !VALID_EMAIL_RE.test(email)) {
    return { valid: false, email: '', error: 'Địa chỉ email phụ huynh không hợp lệ.' };
  }
  return { valid: true, email, error: '' };
}
