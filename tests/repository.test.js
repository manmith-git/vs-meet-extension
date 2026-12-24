import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { MAX_PARTICIPANTS, ROOM_CODE_LENGTH, DEFAULT_MEDIA } from '../shared/constants.js';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(join(root, file), 'utf8');

test('rooms have one host, three guest seats and nine-character codes', () => {
  assert.equal(MAX_PARTICIPANTS - 1, 3);
  assert.equal(ROOM_CODE_LENGTH, 9);
});

test('media defaults are immutable and opt-in', () => {
  assert.deepEqual(DEFAULT_MEDIA, { microphone: false, camera: false });
  assert.ok(Object.isFrozen(DEFAULT_MEDIA));
});

test('license and package metadata agree', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json')).packages[''];
  assert.match(read('LICENSE'), /^MIT License/);
  assert.equal(pkg.license, 'MIT');
  for (const field of ['name', 'version', 'license']) {
    assert.equal(lock[field], pkg[field]);
  }
});

function* markdown(dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory() && !['.git', 'node_modules'].includes(item.name)) {
      yield* markdown(path);
    } else if (item.isFile() && item.name.endsWith('.md')) {
      yield path;
    }
  }
}

test('local Markdown links point to existing files', () => {
  for (const file of markdown(root)) {
    const body = readFileSync(file, 'utf8');
    for (const [, target] of body.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/i.test(target)) continue;
      const path = resolve(dirname(file), target.split('#')[0]);
      assert.ok(existsSync(path), `Broken link in ${file}: ${target}`);
    }
  }
});
