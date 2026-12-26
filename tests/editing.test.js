import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { io } from 'socket.io-client';
import { apply, difference, transform, LIVE_BYTES } from '../shared/edit.js';
import { previewFolder } from '../extension/src/snapshot.js';
import { fixture, until } from './fixture.js';

const file = text => ({ path: 'main.js', data: Buffer.from(text) });
const open = async (person, index = 0) => (await person.workspace.browse()).open(index);

test('concurrent replacements and overlapping deletes converge for all short ranges', () => {
  const base = 'abcd';
  const operations = [];
  for (let i = 0; i <= base.length; i++) {
    for (let end = i; end <= base.length; end++) {
      for (const insert of ['', '😀', 'x']) {
        const text = base.slice(0, i) + insert + base.slice(end);
        const operation = difference(base, text);
        assert.equal(apply(base, operation), text);
        operations.push(operation);
      }
    }
  }
  for (const a of operations) for (const b of operations) {
    const [afterB, afterA] = transform(a, b);
    assert.equal(apply(apply(base, a), afterA), apply(apply(base, b), afterB));
  }
  assert.equal(apply('😄', difference('😄', '😃')), '😃');
  for (const malformed of [[1], [0], ['\0'], [NaN], [-1, 1], ['a'.repeat(LIVE_BYTES + 1)]]) {
    assert.throws(() => apply('😀', malformed));
  }
});

test('four editors converge under simultaneous typing, rejoin and revocation', async t => {
  const { host, admit } = await fixture(t, { blockUpgrade: true });
  host.workspace.share([file('start'), { path: 'other.txt', data: Buffer.from('other') }], true);
  const participants = [host, await admit('A'), await admit('B'), await admit('C')];
  const docs = await Promise.all(participants.map(p => open(p)));
  const other = await open(participants[1], 1);
  for (let i = 0; i < docs.length; i++) {
    docs[i].replace('start' + i);
    docs[i].replace(docs[i].text + '!');
  }
  await until(() => docs.every(doc => doc.version === 8 && !doc.pending));
  assert.equal(new Set(docs.map(doc => doc.text)).size, 1);
  assert.equal([...docs[0].text.slice(5)].sort().join(''), '!!!!0123');
  assert.equal(other.text, 'other');
  await assert.rejects(docs[1].save(docs[1].version));
  participants[1].leave();
  await until(() => host.state.members.length === 3);
  assert.throws(() => docs[1].replace('stale'));
  docs[0].replace('updated during disconnect');
  const returning = await admit('A');
  const rejoined = await open(returning);
  assert.equal(rejoined.text, docs[0].text);
  rejoined.replace('back');
  await until(() => docs[0].text === 'back' && docs[2].text === 'back' && !rejoined.pending);
  host.workspace.stop();
  await until(() => !rejoined.active);
  assert.throws(() => rejoined.replace('stale'));
  host.workspace.share([file('snapshot')]);
  await until(() => returning.state.workspace);
  await assert.rejects(open(returning));
});

test('only reviewed live revisions save once, preserving BOM and line endings', async t => {
  const root = await mkdtemp(join(tmpdir(), 'vsmeet-save-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'test.txt');
  const original = '\uFEFForiginal\r\nline';
  await writeFile(path, original);
  const { host, admit } = await fixture(t);
  host.workspace.share(await previewFolder(root), true);
  const guest = await admit('A');
  const a = await open(host), b = await open(guest);
  assert.equal(host.workspace.unsaved(), false);
  assert.equal(a.text, 'original\nline');
  b.replace('hello\nworld');
  await until(() => a.version === 1);
  assert.equal(host.workspace.unsaved(), true);
  assert.equal(guest.workspace.unsaved(), false);
  assert.equal(await readFile(path, 'utf8'), original);
  await assert.rejects(a.save(0));
  await assert.rejects(a.save(1, () => false));
  assert.equal(await a.save(1), true);
  assert.equal(host.workspace.unsaved(), false);
  assert.equal(await a.save(1), false);
  assert.equal(await readFile(path, 'utf8'), '\uFEFFhello\r\nworld');
  await writeFile(path, '\uFEFFHELLO\r\nWORLD');
  a.replace('short');
  await assert.rejects(a.save(2));
  assert.equal(await readFile(path, 'utf8'), '\uFEFFHELLO\r\nWORLD');
  host.workspace.stop();
  await assert.rejects(a.save(2));
});

test('waiting clients and snapshot guests cannot open a live stream or publish changes', async t => {
  const { url, host, code } = await fixture(t);
  assert.throws(() => host.workspace.share([file('a'.repeat(LIVE_BYTES + 1))], true));
  host.workspace.share([file('protected')], true);
  await until(() => host.state.editable);
  const raw = io(url, { forceNew: true, reconnection: false });
  t.after(() => raw.disconnect());
  const received = [];
  raw.on('edit:packet', packet => received.push(packet));
  raw.emit('room:enter', { mode: 'join', name: 'Waiting', code });
  await until(() => host.state.requests.length === 1);
  const request = { id: host.state.workspace, index: 0, type: 'open' };
  raw.emit('edit:packet', request);
  const waitForRelay = () => raw.timeout(2000).emitWithAck('workspace:read', {
    id: host.state.workspace, index: -1, part: 0,
  });
  assert.equal(await waitForRelay(), null);
  assert.deepEqual(received, []);
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => host.state.members.length === 2);
  raw.emit('edit:packet', request);
  await until(() => received.length === 1);
  assert.equal(received[0].type, 'sync');
  const body = Buffer.from(JSON.stringify([-9, 'changed'])).toString('base64');
  raw.emit('edit:packet', { ...request, type: 'commit', version: 1, body, peer: host.state.self });
  await waitForRelay();
  assert.equal((await open(host)).text, 'protected');
  host.workspace.stop();
  await until(() => host.state.workspace === null);
  host.workspace.share([file('snapshot')]);
  await until(() => host.state.workspace);
  raw.emit('edit:packet', { ...request, id: host.state.workspace });
  await waitForRelay();
  assert.equal(received.length, 1);
});
