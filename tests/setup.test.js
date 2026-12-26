import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRoomCode, reviewSetup } from '../shared/setup.js';

const host = { mode: 'create', name: '  Ada  ', microphone: true, camera: false };

test('an invite accepts compact or grouped codes and normalizes case', () => {
  for (const input of ['K7M4xp9QL', ' k7m-4xp-9ql ', 'K7M 4XP 9QL']) {
    assert.equal(formatRoomCode(input), 'K7M-4XP-9QL');
  }
  for (const input of [true, 'short', 'ABC-234 DEF', 'ABC-DEF-GH!', 'abcdefghi0']) {
    assert.equal(formatRoomCode(input), null);
  }
});

test('Create ignores a stale Join code and preserves device choices', () => {
  assert.deepEqual(reviewSetup({ ...host, code: 'old', admin: true }).setup,
    { ...host, name: 'Ada', code: null });
});

test('Join validates name and code together', () => {
  const guest = { ...host, mode: 'join', code: 'abc123xyz' };
  assert.equal(reviewSetup(guest).setup.code, 'ABC-123-XYZ');
  const { errors } = reviewSetup({ ...guest, name: '  ', code: '' });
  assert.ok(errors.name && errors.code);
});

test('malformed messages and invalid names are rejected', () => {
  for (const message of [null, {}, { ...host, mode: 'approve' }, { ...host, camera: 'true' }]) {
    assert.ok(reviewSetup(message).errors.form);
  }
  for (const name of [null, 'a'.repeat(41), 'a\nb', 'a\u202eb', 'a\u2028b', 'a\ud800']) {
    assert.ok(reviewSetup({ ...host, name }).errors.name);
  }
});
