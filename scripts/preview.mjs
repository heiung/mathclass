// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeBasePath } from '../src/lib/base-path.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const BASE_PATH = normalizeBasePath(process.env.VITE_BASE_PATH || '/');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (BASE_PATH !== '/' && urlPath === BASE_PATH.slice(0, -1)) {
    res.writeHead(302, { Location: BASE_PATH });
    res.end();
    return;
  }

  let rel = urlPath;
  if (BASE_PATH !== '/') {
    if (!urlPath.startsWith(BASE_PATH)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    rel = '/' + urlPath.slice(BASE_PATH.length);
  }

  if (rel === '/') rel = '/index.html';
  const safeRel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  let target = path.join(DIST_DIR, safeRel);

  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) target = path.join(target, 'index.html');
    const data = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    if (path.extname(safeRel)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    try {
      const fallback = await fs.readFile(path.join(DIST_DIR, '404.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(fallback);
    } catch {
      res.writeHead(404);
      res.end('Not Found');
    }
  }
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`Preview server running at http://127.0.0.1:${PORT}${BASE_PATH}\n`);
});
