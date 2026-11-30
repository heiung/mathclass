// Copyright (c) 2026 HeiuNG. All Rights Reserved.
'use strict';

const SUBMISSION_SIGNATURE_MIMES = Object.freeze([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
]);

const MIME_PREFIXES = Object.freeze({
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
});

function hasBytesAt(bytes, offset, expected) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

function matchesMimeSignature(bytes, contentType) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return false;
  if (contentType === 'image/webp') {
    return (
      bytes.byteLength >= 12 &&
      hasBytesAt(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && // RIFF
      hasBytesAt(bytes, 8, [0x57, 0x45, 0x42, 0x50]) // WEBP
    );
  }
  const prefix = MIME_PREFIXES[contentType];
  if (!prefix) return false;
  return hasBytesAt(bytes, 0, prefix);
}

function detectAllowedMimeType(bytes, allowedTypes = SUBMISSION_SIGNATURE_MIMES) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || !Array.isArray(allowedTypes)) return null;
  for (const mime of allowedTypes) {
    if (matchesMimeSignature(bytes, mime)) return mime;
  }
  return null;
}

module.exports = {
  SUBMISSION_SIGNATURE_MIMES,
  detectAllowedMimeType,
  matchesMimeSignature
};
