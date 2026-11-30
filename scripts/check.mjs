// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CODE_DIRS = ['src', 'worker', 'server', 'shared', 'scripts', 'tests'];
const JS_EXTS = new Set(['.js', '.mjs', '.cjs']);

async function collectFiles(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      await collectFiles(full, out);
    } else if (JS_EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

const files = [path.join(ROOT, 'index.cjs')];
for (const dir of CODE_DIRS) {
  await collectFiles(path.join(ROOT, dir), files);
}

for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

for (const jsonFile of ['package.json', 'firebase.json', '.firebaserc']) {
  const raw = await readFile(path.join(ROOT, jsonFile), 'utf8');
  JSON.parse(raw);
}

const workflowsDir = path.join(ROOT, '.github', 'workflows');
try {
  const wfEntries = await readdir(workflowsDir);
  for (const name of wfEntries) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const raw = await readFile(path.join(workflowsDir, name), 'utf8');
    if (!raw.includes('jobs:') || !raw.includes('steps:')) {
      throw new Error(`Invalid workflow structure in ${name}`);
    }
  }
} catch (err) {
  if (err?.code !== 'ENOENT') throw err;
}

process.stdout.write(`Check passed: ${files.length} JS/MJS/CJS files and JSON/workflow configs valid.\n`);
