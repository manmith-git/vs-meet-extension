import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import { readyToEnter } from '../extension/src/recovery.js';
import { fixture, until } from './fixture.js';
import { createRoomServer } from '../server/server.js';

const files = ['demo.js', 'unchanged.txt'].map(path => ({ path, data: Buffer.from('initial') }));
const open = async client => (await client.workspace.browse()).open(0);
const idle = client => client.state.phase === 'idle';
const active = client => client.state.phase === 'active';

test('eight simultaneous join requests fill exactly three seats and duplicate approvals are harmless', async t => {
  const { host, guest } = await fixture(t);
  const clients = Array.from({ length: 8 }, (_, i) => guest('Guest ' + i));
  await until(() => host.state.requests.length === clients.length);
  for (const { id } of host.state.requests) {
    host.moderate(id, 'approve');
    host.moderate(id, 'approve');
  }
  await until(() => clients.every(c => idle(c) || (active(c) && c.state.members.length === 4)));
  assert.equal(clients.filter(active).length, 3);
  assert.equal(host.state.requests.length, 0);
  assert.equal(new Set(host.state.members.map(m => m.id)).size, 4);
  assert.ok(clients.filter(idle).every(c => /full/.test(c.state.notice) && !c.state.retry));
});

test('host removal revokes live files, cursor, chat and call while the other members keep working', async t => {
  const { host, admit } = await fixture(t, { blockUpgrade: true });
  host.workspace.share(files, true);
  const guest = await admit('Member');
  const other = await admit('Other');
  const original = await open(host);
  const doc = await open(guest);
  const id = guest.state.self;
  const link = new URL(await guest.openVoice({ iceServers: [] }));
  const tab = io(link.origin, {
    transports: ['websocket'], reconnection: false, extraHeaders: { Origin: link.origin },
    auth: { token: link.hash.slice(1) },
  });
  t.after(() => tab.disconnect());
  await once(tab, 'roster');
  doc.select(0, 2);
  assert.equal(await guest.sendMessage('hello'), 'sent');
  await until(() => original.cursors().length && guest.messages.length);
  assert.equal(host.state.canRemove, true);
  assert.equal(guest.state.canRemove, false);
  host.moderate(id, 'remove');
  await until(() => idle(guest) && !tab.connected && host.state.members.length === 2 &&
    !original.cursors().length && other.state.members.length === 2);
  assert.match(guest.state.notice, /removed/);
  assert.equal(guest.state.retry, undefined);
  assert.deepEqual(guest.messages, []);
  assert.deepEqual(guest.drafts, []);
  assert.equal(guest.workspace, undefined);
  assert.equal(await guest.sendMessage('late'), 'denied');
  assert.equal(await guest.openVoice(), undefined);
  assert.throws(() => doc.replace('late'));
  const replacement = await admit('Member');
  assert.notEqual(replacement.state.self, id);
  host.moderate(id, 'remove');
  const current = await open(other);
  current.replace('still active');
  await until(() => original.text === 'still active');
  assert.equal((await open(replacement)).text, original.text);
});

test('only the host can remove an admitted guest and the host cannot remove itself', async t => {
  const { host, url, code, admit } = await fixture(t);
  const member = await admit('Member');
  const raw = io(url, { reconnection: false });
  t.after(() => raw.disconnect());
  raw.emit('room:enter', { mode: 'join', code, name: 'Other' });
  await until(() => host.state.requests.length);
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => host.state.members.length === 3);
  for (const id of [member.state.self, host.state.self]) {
    raw.emit('room:moderate', { id, decision: 'remove' });
  }
  host.moderate(host.state.self, 'remove');
  assert.equal(await raw.timeout(2000).emitWithAck('chat:send', 'still here'), 'sent');
  await until(() => member.messages.length === 1);
  assert.equal(host.state.members.length, 3);
  assert.ok(active(member));
});

test('a guest transport drop needs a new admission and resyncs from the latest host revision', async t => {
  const { host, admit, server } = await fixture(t);
  host.workspace.share(files, true);
  const [guest, socket] = await Promise.all([admit('Guest'), once(server.io, 'connection').then(([s]) => s)]);
  const doc = await open(guest);
  const original = await open(host);
  const id = guest.state.self;
  doc.replace('edit');
  await until(() => original.text === 'edit');
  assert.equal(await guest.sendMessage('before'), 'sent');
  socket.conn.close();
  await until(() => idle(guest) && host.state.members.length === 1);
  assert.equal(guest.state.retry.mode, 'join');
  assert.equal(doc.active, false);
  assert.deepEqual(guest.drafts, []);
  original.replace('changed while away');
  guest.retry();
  guest.retry();
  await until(() => guest.state.phase === 'waiting' && host.state.requests.length === 1);
  assert.equal(await guest.sendMessage('before approval'), 'denied');
  await assert.rejects(guest.workspace.browse());
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => active(guest));
  assert.notEqual(guest.state.self, id);
  assert.deepEqual(guest.messages, []);
  assert.equal((await open(guest)).text, original.text);
  assert.throws(() => doc.replace('stale'));
});

test('a host transport drop preserves only unsaved host drafts and ends old sessions', async t => {
  const { host, server, guest, admit, code } = await fixture(t);
  const [hostSocket] = server.io.sockets.sockets.values();
  host.workspace.share(files, true);
  const member = await admit('Member');
  const pending = guest('Waiting');
  const doc = await open(member);
  doc.replace('unsaved changes');
  await until(() => !doc.pending && pending.state.phase === 'waiting');
  hostSocket.conn.close();
  await until(() => [host, member, pending].every(idle));
  assert.equal(host.state.retry.mode, 'create');
  assert.equal(host.state.draftCount, 1);
  assert.deepEqual(host.drafts, [{ path: 'demo.js', text: 'unsaved changes' }]);
  assert.ok(!JSON.stringify(host.state).includes('unsaved changes'));
  assert.equal(member.state.retry, undefined);
  assert.equal(doc.active, false);
  host.retry();
  assert.ok(idle(host));
  const confirm = answer => readyToEnter({ window: { showWarningMessage: () => answer } }, host);
  assert.equal(await confirm(undefined), false);
  assert.equal(host.drafts.length, 1);
  assert.equal(await confirm('Clear and continue'), true);
  host.retry();
  await until(() => active(host));
  assert.deepEqual(host.drafts, []);
  assert.notEqual(host.state.code, code);
  assert.equal(host.state.workspace, null);
  assert.equal(host.state.members.length, 1);
  const late = guest('Late');
  await until(() => idle(late));
  assert.match(late.state.notice, /not found/);
});

test('restart on the same port expires codes, active seats, pending approvals and live documents', async t => {
  const { host, server, guest, admit, code } = await fixture(t);
  host.workspace.share(files, true);
  const member = await admit('Member');
  const pending = guest('Waiting');
  const live = await open(member);
  await until(() => pending.state.phase === 'waiting');
  const { port } = server.http.address();
  await Promise.all([server.close(), server.close()]);
  await until(() => [host, member, pending].every(idle));
  assert.match(host.state.notice, /shutting down/);
  assert.equal(live.active, false);
  assert.deepEqual(host.drafts, []);
  host.retry();
  await until(() => idle(host));
  assert.match(host.state.notice, /Cannot reach/);
  assert.equal(host.state.retry.mode, 'create');
  const restarted = createRoomServer();
  t.after(() => restarted.close());
  restarted.http.listen(port, '127.0.0.1');
  await once(restarted.http, 'listening');
  const old = guest('Old code');
  await until(() => idle(old));
  assert.match(old.state.notice, /not found/);
  host.retry();
  await until(() => active(host));
  assert.notEqual(host.state.code, code);
  assert.deepEqual(host.state.requests, []);
  assert.equal(host.state.members.length, 1);
  assert.equal(host.state.workspace, null);
});

test('revoking a share while a read is in flight discards the late reply', async t => {
  const { url, client } = await fixture(t);
  const owner = io(url, { reconnection: false });
  t.after(() => owner.disconnect());
  const next = () => once(owner, 'room:state').then(([state]) => state);
  owner.emit('room:enter', { mode: 'create', name: 'Owner' });
  const { code } = await next();
  const visitor = client('Guest', code);
  const { requests } = await next();
  owner.emit('room:moderate', { decision: 'approve', id: requests[0].id });
  await next();
  owner.emit('workspace:share', randomUUID());
  await until(() => visitor.state.workspace);
  const fetch = once(owner, 'workspace:fetch');
  const read = assert.rejects(visitor.workspace.browse(), /Sharing ended/);
  const [, respond] = await fetch;
  owner.emit('workspace:share', null);
  await until(() => visitor.state.workspace === null);
  respond([{ path: 'old.txt', size: 4 }]);
  await read;
  assert.ok(active(visitor));
});
