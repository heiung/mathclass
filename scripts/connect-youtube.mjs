// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// One-time, local-only YouTube authorization helper. Never log authorization
// codes, token bodies, client secrets, or resumable upload URLs.
import http from 'node:http';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  createAuthorization,
  exchangeCode,
  validateClient,
  validState,
  redirectUri,
  officialEmail,
  ConnectError
} from './youtube-connect-core.mjs';
import { createGoogleYoutube, YoutubeError } from '../worker/youtube.mjs';

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const project = process.env.CLOUDFLARE_PAGES_PROJECT || 'mathclass-api';
const secretNames = [
  'GOOGLE_YOUTUBE_CLIENT_ID',
  'GOOGLE_YOUTUBE_CLIENT_SECRET',
  'GOOGLE_YOUTUBE_REFRESH_TOKEN',
  'GOOGLE_YOUTUBE_CHANNEL_ID'
];
const root = path.resolve(import.meta.dirname, '..');
const npxPath = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
const sampleVideoPath = path.join(root, '.local', 'qa-notice-video.mp4');

function page(res, status, text) {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  res.end(text);
}

function createYoutubeConnectHandler({ flow, expires, run, onFinished, clock = Date.now }) {
  let started = false;
  let consumed = false;
  let outcome = 'processing';
  return async (req, res) => {
    if (
      req.method !== 'GET' ||
      req.headers.host !== '127.0.0.1:48422' ||
      typeof req.url !== 'string' ||
      req.url.length > 8192 ||
      !req.url.startsWith('/') ||
      req.url.startsWith('//')
    ) {
      page(res, 400, 'Yêu cầu không hợp lệ.');
      return;
    }
    let url;
    try {
      url = new URL(req.url, redirectUri);
    } catch {
      page(res, 400, 'Yêu cầu không hợp lệ.');
      return;
    }
    if (url.origin !== 'http://127.0.0.1:48422') {
      page(res, 400, 'Yêu cầu không hợp lệ.');
      return;
    }
    if (
      url.pathname === '/start' &&
      !consumed &&
      clock() < expires &&
      (!req.headers['sec-fetch-site'] || ['none', 'same-origin'].includes(req.headers['sec-fetch-site']))
    ) {
      started = true;
      res.writeHead(303, {
        location: flow.url,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer'
      });
      res.end();
      return;
    }
    if (url.pathname === '/status' && consumed) {
      if (outcome === 'processing') {
        res.writeHead(200, {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
          refresh: '2; url=/status'
        });
        res.end('Đang kiểm tra kết nối YouTube, vui lòng chờ.');
        return;
      }
      if (outcome === 'success') {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
          refresh: '5; url=https://mathcenter.example.com/app'
        });
        res.end(
          '<!doctype html><html lang="vi"><meta charset="utf-8"><title>Kết nối YouTube thành công</title><p>Đã kiểm tra kênh YouTube và lưu cấu hình. Đang trở về website lớp.</p><p><a href="https://mathcenter.example.com/app">Mở website Trung tâm bồi dưỡng Toán</a></p></html>'
        );
        return;
      }
      page(res, 200, 'Chưa hoàn tất kết nối YouTube. Hãy kiểm tra log trên terminal.');
      return;
    }
    if (
      url.pathname !== '/callback' ||
      !started ||
      consumed ||
      clock() >= expires ||
      !validState(url.searchParams.get('state'), flow.state) ||
      url.searchParams.getAll('state').length !== 1 ||
      url.searchParams.getAll('code').length !== 1
    ) {
      page(res, 400, 'Phiên ủy quyền không hợp lệ hoặc đã hết hạn.');
      return;
    }
    consumed = true;
    res.writeHead(303, {
      location: '/status',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer'
    });
    res.end();
    let failure;
    try {
      await run(url.searchParams.get('code'), flow.verifier);
      outcome = 'success';
    } catch (error) {
      outcome = 'failed';
      failure = error;
    } finally {
      onFinished(failure);
    }
  };
}

async function wrangler(args, input) {
  await access(npxPath);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [npxPath, '--no-install', 'wrangler', ...args], {
      cwd: root,
      windowsHide: true,
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let output = '';
    let overflow = false;
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.length > 200000) {
        overflow = true;
        child.kill();
      }
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
      if (output.length > 200000) {
        overflow = true;
        child.kill();
      }
    });
    child.on('error', () => reject(new ConnectError('wrangler')));
    child.on('close', (code) => (code === 0 && !overflow ? resolve(output) : reject(new ConnectError('wrangler'))));
    child.stdin.on('error', () => {});
    child.stdin.end(input === undefined ? '' : input);
  });
}

async function verifyDestination({ force = false } = {}) {
  const who = await wrangler(['whoami']);
  if (!who.toLowerCase().includes(`associated with the email ${officialEmail}.`) || !who.includes(accountId)) {
    throw new ConnectError('wrong_cloudflare_account');
  }
  if (!force) {
    const listed = await wrangler(['pages', 'secret', 'list', '--project-name', project]);
    if (secretNames.some((name) => new RegExp(`(?:^|\\s)${name}(?:\\s|:)`, 'm').test(listed))) {
      throw new ConnectError('secret_exists');
    }
  }
}

async function verifyAuthorizedUser(accessToken) {
  let response;
  try {
    response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { authorization: `Bearer ${accessToken}` },
      redirect: 'error'
    });
  } catch {
    throw new ConnectError('userinfo_network');
  }
  if (!response.ok) throw new ConnectError('userinfo_failed');
  let info;
  try {
    info = await response.json();
  } catch {
    throw new ConnectError('userinfo_invalid');
  }
  if (typeof info?.email !== 'string' || info.email.toLowerCase() !== officialEmail || info.email_verified !== true) {
    throw new ConnectError('wrong_google_account');
  }
}

async function verifyYoutubeAndSmokeUpload(accessToken, { skipUploadTest = false } = {}) {
  let stage = 'verify_channel';
  try {
    const youtube = createGoogleYoutube({ accessToken });
    const channel = await youtube.verifyChannel();
    process.stdout.write(
      `Kênh YouTube: ${channel.channelId} (${channel.title || 'Không tên'}) · longUploadsStatus=${channel.longUploadsStatus || 'unknown'}\n`
    );
    if (!skipUploadTest) {
      stage = 'read_sample';
      const bytes = new Uint8Array(await readFile(sampleVideoPath));
      stage = 'start_upload';
      const sessionUrl = await youtube.startResumableUpload({
        title: `MC Kiem thu YouTube ${Date.now()}`,
        description: 'Video kiểm thử kết nối YouTube API cho Trung tâm bồi dưỡng Toán.',
        contentType: 'video/mp4',
        total: bytes.byteLength
      });
      stage = 'upload_chunk';
      const upResult = await youtube.uploadResumableChunk({
        sessionUrl,
        total: bytes.byteLength,
        offset: 0,
        bytes,
        contentType: 'video/mp4'
      });
      const videoId = upResult.videoId;
      let cleanupFailed = false;
      try {
        stage = 'check_video';
        const info = await youtube.getVideo({ id: videoId });
        process.stdout.write(
          `Kiểm thử tải lên: videoId=${info.id} · privacyStatus=${info.privacyStatus} · embeddable=${info.embeddable}\n`
        );
        if (info.privacyStatus === 'private') {
          throw new ConnectError('video_locked_private');
        }
        if (info.privacyStatus !== 'unlisted' || info.embeddable !== true) {
          throw new ConnectError('unexpected_video_status');
        }
      } finally {
        stage = 'delete_test_video';
        try {
          await youtube.deleteVideo({ id: videoId });
        } catch {
          cleanupFailed = true;
        }
        if (cleanupFailed) {
          throw new ConnectError('cleanup_failed');
        }
      }
    }
    return channel;
  } catch (error) {
    if (error instanceof YoutubeError && /^[a-z_]+$/.test(error.code)) {
      throw new ConnectError(`youtube_${stage}_${error.code}`);
    }
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  let clientFile = '';
  let force = false;
  let skipUploadTest = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--client-file' && args[i + 1]) {
      clientFile = args[++i];
    } else if (args[i] === '--force') {
      force = true;
    } else if (args[i] === '--skip-upload-test') {
      skipUploadTest = true;
    }
  }
  if (!clientFile) {
    process.stdout.write(
      'Cách dùng: node scripts/connect-youtube.mjs --client-file <đường-dẫn-JSON-OAuth> [--force] [--skip-upload-test]\n'
    );
    return;
  }
  let client;
  try {
    const file = JSON.parse(await readFile(clientFile, 'utf8'));
    client = validateClient(file);
  } catch {
    throw new ConnectError('invalid_client');
  }
  await verifyDestination({ force });
  const flow = createAuthorization({ clientId: client.clientId });
  const expires = Date.now() + 10 * 60_000;
  const server = http.createServer(
    createYoutubeConnectHandler({
      flow,
      expires,
      run: async (code, verifier) => {
        const token = await exchangeCode({ ...client, code, verifier });
        await verifyAuthorizedUser(token.accessToken);
        const channel = await verifyYoutubeAndSmokeUpload(token.accessToken, { skipUploadTest });
        await verifyDestination({ force });
        for (const [name, value] of [
          [secretNames[0], client.clientId],
          [secretNames[1], client.clientSecret],
          [secretNames[2], token.refreshToken],
          [secretNames[3], channel.channelId]
        ]) {
          await wrangler(['pages', 'secret', 'put', name, '--project-name', project], value);
        }
      },
      onFinished: (error) => {
        if (error) {
          process.stderr.write(
            `Không hoàn tất kết nối YouTube (${error instanceof ConnectError ? error.code : 'youtube_or_network'}).\n`
          );
          process.exitCode = 1;
        } else {
          process.stdout.write('Đã kiểm tra YouTube và lưu thông tin kết nối vào Cloudflare Pages.\n');
        }
        const closeTimer = setTimeout(() => server.close(), 60_000);
        closeTimer.unref();
      }
    })
  );
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.listen(48422, '127.0.0.1', () =>
    process.stdout.write('Mở trong trình duyệt: http://127.0.0.1:48422/start\n')
  );
  server.on('error', () => {
    process.stderr.write('Không thể mở cổng nội bộ 48422.\n');
    process.exitCode = 1;
  });
  const timeout = setTimeout(() => {
    server.close();
    process.exitCode = 1;
    process.stderr.write('Phiên kết nối đã hết hạn.\n');
  }, 10 * 60_000);
  timeout.unref();
  server.on('close', () => clearTimeout(timeout));
}

main().catch((error) => {
  process.stderr.write(
    `Chưa thể chuẩn bị kết nối YouTube (${error instanceof ConnectError ? error.code : 'setup_failed'}).\n`
  );
  process.exitCode = 1;
});
