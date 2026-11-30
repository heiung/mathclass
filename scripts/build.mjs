// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeBasePath } from '../src/lib/base-path.mjs';

const basePath = normalizeBasePath(process.env.VITE_BASE_PATH || '/');
const outDir = 'dist';

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await cp('public', outDir, { recursive: true });

await build({
  entryPoints: ['src/app/app.js'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  outfile: `${outDir}/app.js`,
  define: {
    __MC_BASE_PATH__: JSON.stringify(basePath),
    __MC_API_BASE__: JSON.stringify(process.env.VITE_API_BASE || ''),
    __MC_APP_URL__: JSON.stringify(process.env.VITE_APP_URL || 'https://mathcenter.example.com'),
    __MC_SUPPORT_EMAIL__: JSON.stringify(process.env.VITE_SUPPORT_EMAIL || 'lienhe@example.com'),
    __MC_FIREBASE_API_KEY__: JSON.stringify(process.env.VITE_FIREBASE_API_KEY || ''),
    __MC_FIREBASE_AUTH_DOMAIN__: JSON.stringify(process.env.VITE_FIREBASE_AUTH_DOMAIN || ''),
    __MC_FIREBASE_PROJECT_ID__: JSON.stringify(process.env.VITE_FIREBASE_PROJECT_ID || ''),
    __MC_FIREBASE_APP_ID__: JSON.stringify(process.env.VITE_FIREBASE_APP_ID || '')
  }
});

await build({
  entryPoints: ['src/app/devtools-guard-entry.mjs'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  outfile: `${outDir}/devtools-guard.js`,
  define: {
    __MC_BASE_PATH__: JSON.stringify(basePath),
    __MC_API_BASE__: JSON.stringify(process.env.VITE_API_BASE || ''),
    __MC_APP_URL__: JSON.stringify(process.env.VITE_APP_URL || 'https://mathcenter.example.com'),
    __MC_SUPPORT_EMAIL__: JSON.stringify(process.env.VITE_SUPPORT_EMAIL || 'lienhe@example.com'),
    __MC_FIREBASE_API_KEY__: JSON.stringify(process.env.VITE_FIREBASE_API_KEY || ''),
    __MC_FIREBASE_AUTH_DOMAIN__: JSON.stringify(process.env.VITE_FIREBASE_AUTH_DOMAIN || ''),
    __MC_FIREBASE_PROJECT_ID__: JSON.stringify(process.env.VITE_FIREBASE_PROJECT_ID || ''),
    __MC_FIREBASE_APP_ID__: JSON.stringify(process.env.VITE_FIREBASE_APP_ID || '')
  }
});

const [appCssRaw, landingCssRaw, scrollCssRaw] = await Promise.all([
  readFile('src/styles/app.css', 'utf8'),
  readFile('src/styles/landing.css', 'utf8'),
  readFile('src/styles/scrollbars.css', 'utf8')
]);

const appCssBuilt = appCssRaw.replace(/url\(["']?\/fonts\//g, `url("${basePath}fonts/`);
await Promise.all([
  writeFile(`${outDir}/app.css`, appCssBuilt, 'utf8'),
  writeFile(`${outDir}/landing.css`, landingCssRaw, 'utf8'),
  writeFile(`${outDir}/scrollbars.css`, scrollCssRaw, 'utf8')
]);

const [jsBytes, guardBytes, cssBytes, landingBytes, scrollBytes] = await Promise.all([
  readFile(`${outDir}/app.js`),
  readFile(`${outDir}/devtools-guard.js`),
  readFile(`${outDir}/app.css`),
  readFile(`${outDir}/landing.css`),
  readFile(`${outDir}/scrollbars.css`)
]);

const sha10 = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 10);
const jsHash = sha10(jsBytes);
const guardHash = sha10(guardBytes);
const cssHash = sha10(cssBytes);
const landingHash = sha10(landingBytes);
const scrollHash = sha10(scrollBytes);

function rewriteHtmlForBasePath(rawHtml) {
  let html = rawHtml
    .replace(/\/app\.css(?:\?v=[^"']+)?/g, `/app.css?v=${cssHash}`)
    .replace(/\/app\.js(?:\?v=[^"']+)?/g, `/app.js?v=${jsHash}`)
    .replace(/\/devtools-guard\.js(?:\?v=[^"']+)?/g, `/devtools-guard.js?v=${guardHash}`)
    .replace(/\/(?:style|landing)\.css(?:\?v=[^"']+)?/g, `/landing.css?v=${landingHash}`)
    .replace(/\/scrollbars\.css(?:\?v=[^"']+)?/g, `/scrollbars.css?v=${scrollHash}`);

  if (basePath !== '/') {
    html = html
      .replace(/href="\/login"/g, `href="/app.html"`)
      .replace(/(href|src|srcset)="\/(?!\/)/g, `$1="${basePath}`);
  }
  return html;
}

for (const htmlFile of [
  'app.html',
  'index.html',
  'chinh-sach-bao-mat.html',
  'dieu-khoan-su-dung.html',
  'chinh-sach-cookie.html'
]) {
  const filePath = `${outDir}/${htmlFile}`;
  const rawHtml = await readFile(filePath, 'utf8');
  const nextHtml = rewriteHtmlForBasePath(rawHtml);
  await writeFile(filePath, nextHtml, 'utf8');
}

const builtAppHtml = await readFile(`${outDir}/app.html`, 'utf8');
await writeFile(`${outDir}/404.html`, builtAppHtml, 'utf8');
await writeFile(`${outDir}/.nojekyll`, '', 'utf8');

await cp('node_modules/mathlive/fonts', `${outDir}/mathlive/fonts`, { recursive: true });
await mkdir(`${outDir}/pdfjs`, { recursive: true });
await cp('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', `${outDir}/pdfjs/pdf.worker.min.mjs`);
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(`node_modules/pdfjs-dist/${dir}`, `${outDir}/pdfjs/${dir}`, { recursive: true });
}

await mkdir('.deploy/api', { recursive: true });
await build({
  entryPoints: ['worker/index.mjs'],
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  mainFields: ['browser', 'module', 'main'],
  target: 'es2022',
  external: ['node:*'],
  banner: {
    js: "import * as mcCrypto from 'node:crypto'; import {Buffer} from 'node:buffer'; const require = name => { if(name === 'node:crypto') return mcCrypto; throw new Error('Unsupported dependency'); };"
  },
  outfile: '.deploy/api/_worker.js'
});
await writeFile('.deploy/api/_routes.json', JSON.stringify({ version: 1, include: ['/*'], exclude: [] }));
await writeFile('.deploy/api/index.html', '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="color-scheme" content="only light"><title>MathCenter API</title><p>Dịch vụ MathCenter</p></html>');
await writeFile('.deploy/api/package.json', '{"type":"module"}');

const { default: runtime } = await import(pathToFileURL(resolve('.deploy/api/_worker.js')).href + '?build=' + Date.now());
const check = await runtime.fetch(new Request('https://test/api/health'), {});
if (check.status !== 200 || (await check.json()).ready !== false) {
  throw Error('Bản đóng gói không khởi động đúng.');
}
process.stdout.write(`Đã đóng gói frontend vào ${outDir}/ (BASE_PATH=${basePath}) và API worker.\n`);
