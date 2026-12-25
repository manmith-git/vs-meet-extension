import { isUtf8 } from 'node:buffer';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { CHUNK, FILE_COUNT, FILE_LIMIT, SNAPSHOT_LIMIT, safePath,
  validCatalog, validRead } from '../../shared/workspace.js';

const excluded = /^(node_modules|vendor|bower_components|venv|__pycache__|dist|build|coverage|target|out|id_(rsa|dsa|ed25519|ecdsa)(\.pub)?)$/i;
const sensitive = /(^|[._-])(env|credentials?|secrets?|passwords?|tokens?|private[._-]?key|service[._-]?account|kubeconfig)([._-]|$)|\.(pem|key|ppk|pfx|p12|jks|keystore|kdbx|der|crt|cer|log|sqlite3?|db|vsix|code-workspace)$/i;

// Simple exclusion globs only. Reject unsupported rules instead of silently
// sharing something the user expected to exclude.
function ignoreRules(text) {
  const rules = [];
  for (let line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    if (/[\\!{}\[\]\x00-\x1f]/.test(line) || line.length > 256 || rules.length >= 128) {
      throw new Error('Invalid .vsmeetignore');
    }
    line = line.replace(/\/$/, '').toLowerCase();
    const anchored = line.includes('/');
    const segments = line.replace(/^\//, '').split('/');
    if (segments.some(s => !s || s === '..' || s === '.' || (s !== '**' && s.includes('**')))) {
      throw new Error('Invalid .vsmeetignore');
    }
    rules.push({ anchored, segments });
  }
  return path => rules.some(({ anchored, segments }) => {
    const names = path.toLowerCase().split('/');
    const values = anchored ? names : names.slice(-1);
    let positions = new Set([0]);
    for (const pattern of segments) {
      const next = new Set();
      for (const i of positions) {
        if (pattern === '**') {
          for (let j = i; j <= values.length; j++) next.add(j);
        } else if (i < values.length && match(pattern, values[i])) next.add(i + 1);
      }
      positions = next;
    }
    return positions.has(values.length);
  });
}

function match(pattern, name) {
  let p = 0, i = 0, star = -1, retry = 0;
  while (i < name.length) {
    if (pattern[p] === '*') { star = p++; retry = i; }
    else if (pattern[p] === '?' || pattern[p] === name[i]) { p++; i++; }
    else if (star !== -1) { p = star + 1; i = ++retry; }
    else return false;
  }
  return /^\**$/.test(pattern.slice(p));
}

async function readText(path, stat, limit) {
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit || await realpath(path) !== path) return;
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const actual = await handle.stat();
    if (!actual.isFile() || actual.nlink !== 1 || actual.ino !== stat.ino ||
        actual.dev !== stat.dev || actual.size !== stat.size || await realpath(path) !== path) return;
    const buffer = Buffer.alloc(actual.size + 1);
    const { bytesRead } = await handle.read(buffer);
    const data = buffer.subarray(0, bytesRead);
    if (bytesRead === actual.size && isUtf8(data) && !data.includes(0)) return data;
  } finally {
    await handle.close();
  }
}

// Finish all filesystem access before the preview. Network requests cannot
// follow a changed link, pick up new files or read later edits.
export async function previewFolder(folder) {
  if (!(await lstat(resolve(folder))).isDirectory()) throw new Error('Select a real folder');
  const root = await realpath(folder);
  const config = join(root, '.vsmeetignore');
  const info = await lstat(config).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const rules = info ? await readText(config, info, 16 * 1024) : Buffer.alloc(0);
  if (!rules) throw new Error('Invalid .vsmeetignore');
  const ignored = ignoreRules(rules.toString());
  const files = [];
  let visited = 0;
  let total = 0;
  async function visit(directory) {
    const parent = join(root, directory);
    if (await realpath(parent) !== parent) return;
    for (const name of (await readdir(parent)).sort()) {
      if (++visited > 2000) throw new Error('Folder too large');
      const path = directory ? directory + '/' + name : name;
      if (!safePath(path) || excluded.test(name) || sensitive.test(name) || ignored(path)) continue;
      const entry = join(root, path);
      const stat = await lstat(entry);
      if (stat.isDirectory()) {
        await visit(path);
      } else {
        const data = await readText(entry, stat, FILE_LIMIT);
        if (!data) continue;
        total += data.length;
        if (files.length >= FILE_COUNT || total > SNAPSHOT_LIMIT) throw new Error('Folder too large');
        files.push({ path, data });
      }
    }
  }
  await visit('');
  return files;
}

export function snapshot(files) {
  const catalog = files.map(({ path, data }) => ({ path, size: data.length }));
  if (!validCatalog(catalog)) throw new Error('Invalid selection');
  const contents = files.map(file => file.data);
  return request => {
    if (!validRead(request)) return null;
    const { index, part } = request;
    if (index === -1) return catalog;
    const data = contents[index];
    const start = part * CHUNK;
    if (!data || start >= data.length) return null;
    return data.subarray(start, start + CHUNK).toString('base64');
  };
}
