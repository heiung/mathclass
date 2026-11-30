// Copyright (c) 2026 HeiuNG. All Rights Reserved.
'use strict';
const { matchesMimeSignature, SUBMISSION_SIGNATURE_MIMES } = require('../../shared/file-signature.cjs');
// Server-only Storage adapter. The caller MUST authorize the actor and resource
// before calling; a Supabase secret key bypasses row-level security.
function createSupabaseStorage({ projectUrl, secretKey, fetchImpl = fetch }) {
  const base = new URL(projectUrl);
  if (base.protocol !== 'https:' || !/^[a-z0-9]{20}\.supabase\.co$/.test(base.hostname) || base.pathname !== '/' || base.search || base.hash || base.username || base.password || typeof secretKey !== 'string' || !secretKey) throw new TypeError('Invalid Supabase configuration');
  // Modern sb_secret keys are opaque, not JWTs. Only legacy keys use Bearer.
  const headers = { apikey: secretKey, ...(!secretKey.startsWith('sb_secret_') ? {authorization: `Bearer ${secretKey}`} : {}) };
  function target(bucket, path) {
    if (!['mc-submissions','mc-materials'].includes(bucket) || typeof path !== 'string' || path.length > 400 || !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(path) || path.split('/').some(x => x === '.' || x === '..')) throw new TypeError('Invalid storage path');
    return `${base.origin}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
  }
  async function upload({ bucket, path, bytes, contentType }) {
    const uri = target(bucket,path);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > (bucket === 'mc-submissions' ? 10_000_000 : 50_000_000) || !SUBMISSION_SIGNATURE_MIMES.includes(contentType)) throw new TypeError('Invalid file');
    if (!matchesMimeSignature(bytes, contentType)) throw new TypeError('File content does not match type');
    // Workers supports manual/follow only. Reject redirects without forwarding keys.
    const response = await fetchImpl(uri, { method:'POST', headers:{...headers,'content-type':contentType,'x-upsert':'false'}, body:bytes, redirect:'manual' });
    if (!response.ok) throw new Error('Storage upload failed');
    return { bucket, path, size:bytes.byteLength, contentType };
  }
  async function download({ bucket,path }) {
    const uri = target(bucket,path).replace('/object/','/object/authenticated/');
    const response = await fetchImpl(uri,{method:'GET',headers,redirect:'manual'});
    if (!response.ok) throw new Error('Storage download failed');
    return response;
  }
  async function remove({ bucket,path }) {
    const response = await fetchImpl(target(bucket,path),{method:'DELETE',headers,redirect:'manual'});
    if (!response.ok && response.status !== 404) throw new Error('Storage cleanup failed');
  }
  async function trash({ bucket = 'mc-submissions', objectPaths = [] } = {}) {
    const paths = (Array.isArray(objectPaths) ? objectPaths : []).filter(p => typeof p === 'string' && p && !p.startsWith('drive:'));
    let firstError = null;
    for (const path of paths) {
      try {
        await remove({ bucket, path });
      } catch (err) {
        if (!firstError) firstError = err;
      }
    }
    if (firstError) throw firstError;
  }
  return {upload, download, remove, trash};
}
module.exports = {createSupabaseStorage};


