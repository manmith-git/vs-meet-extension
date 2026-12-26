import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { fixture, until } from './fixture.js';
import { moveSelection } from '../shared/social.js';

const files = ['main.js', 'helper.js'].map(path => ({ path, data: Buffer.from('a😀bcdef') }));
const open = async (person, index = 0) => (await person.workspace.browse()).open(index);
const range = doc => doc.cursors().map(({ name, anchor, active }) => [name, anchor, active]);

test('chat goes to current room members only, survives roster changes and clears on exit', async t => {
  const { host, admit, guest, client } = await fixture(t, { blockUpgrade: true });
  const a = await admit('A');
  const b = await admit('B');
  const pending = guest('C');
  const other = client('Unrelated');
  await until(() => other.state.phase === 'active' && pending.state.phase === 'waiting');
  assert.equal(await pending.sendMessage('waiting'), 'denied');
  const message = '<b>plain text</b>\nsecond line 💬';
  assert.equal(await a.sendMessage(message), 'sent');
  await until(() => host.messages.length && b.messages.length);
  assert.equal(host.messages[0].sender, a.state.self);
  assert.equal(host.messages[0].name, 'A');
  assert.equal(b.messages[0].text, message);
  assert.deepEqual(host.messages, a.messages);
  assert.deepEqual(pending.messages, []);
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => pending.state.phase === 'active');
  assert.deepEqual(pending.messages, []);
  assert.equal(await pending.sendMessage('hello'), 'sent');
  await until(() => [host, a, b].every(p => p.messages.length === 2));
  assert.equal(await other.sendMessage('other room'), 'sent');
  assert.deepEqual(other.messages.map(m => m.text), ['other room']);
  assert.deepEqual(host.messages.map(m => m.text), [message, 'hello']);
  const slot = host.messages[0].color;
  a.leave();
  assert.deepEqual(a.messages, []);
  await until(() => host.state.members.length === 3);
  const replacement = await admit('Replacement');
  assert.equal(new Set(replacement.state.members.map(m => m.color)).size, 4);
  assert.equal(replacement.state.members.find(m => m.id === replacement.state.self).color, slot);
  assert.deepEqual(replacement.messages, []);
  host.leave();
  await until(() => b.state.phase === 'idle');
  assert.deepEqual(b.messages, []);
  assert.equal(other.messages.length, 1);
});

test('server authenticates sender from the socket, checks membership and bounds chat bursts', async t => {
  const { host, code, url } = await fixture(t);
  const raw = io(url, { forceNew: true, reconnection: false });
  t.after(() => raw.disconnect());
  const send = value => raw.timeout(2000).emitWithAck('chat:send', value);
  raw.emit('room:enter', { mode: 'join', name: 'Visitor', code });
  await until(() => host.state.requests.length === 1);
  assert.equal(await send('early'), 'denied');
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => host.state.members.length === 2);
  for (const value of [{ name: 'Host', text: 'spoof' }, ' ', '\0x', 'x'.repeat(1001)]) {
    assert.equal(await send(value), 'invalid');
  }
  for (let i = 0; i < 8; i++) assert.equal(await send('message ' + i), 'sent');
  assert.equal(await send('extra'), 'slow');
  await until(() => host.messages.length === 8);
  assert.ok(host.messages.every(m => m.name === 'Visitor'));
  assert.equal(await host.sendMessage('independent'), 'sent');
});

test('carets and reverse selections track edits at boundaries', () => {
  const caret = { anchor: 3, active: 3 };
  assert.deepEqual(moveSelection(caret, [3, 'xy', 1]), { anchor: 5, active: 5 });
  assert.deepEqual(moveSelection({ anchor: 4, active: 2 }, [2, 'x', 2, 'y']),
    { anchor: 5, active: 3 });
  assert.deepEqual(moveSelection({ anchor: 3, active: 5 }, [1, -5, 1]), { anchor: 1, active: 1 });
});

test('four live editors see each other, rebase across queued edits, switch files and revoke', async t => {
  const { host, admit } = await fixture(t);
  host.workspace.share(files, true);
  const a = await admit('A'), b = await admit('B'), c = await admit('C');
  const h = await open(host), first = await open(a);
  assert.equal(first.select(1, 2), false); // Inside the emoji.
  assert.equal(first.select(5, 3), true);
  await until(() => h.cursors().length === 1);
  const second = await open(b), third = await open(c);
  await until(() => third.cursors().length === 1);
  assert.deepEqual(range(third), [['A', 5, 3]]);
  h.select(0, 0);
  second.select(4, 4);
  third.select(6, 6);
  const all = [h, first, second, third];
  await until(() => all.every(doc => doc.cursors().length === 3));
  second.replace('xy' + second.text);
  second.replace('!' + second.text);
  assert.deepEqual(range(second).find(([name]) => name === 'A'), ['A', 8, 6]);
  h.replace('H' + h.text);
  await until(() => all.every(doc => doc.version === 3 && !doc.pending));
  for (const doc of [h, second, third]) {
    assert.deepEqual(range(doc).find(([name]) => name === 'A'), ['A', 9, 7]);
  }
  const other = await open(a, 1);
  const observer = await open(host, 1);
  other.select(0, 1);
  await until(() => observer.cursors().length === 1 && h.cursors().length === 2);
  assert.equal(range(h).some(([name]) => name === 'A'), false);
  other.clearSelection();
  await until(() => !observer.cursors().length);
  c.leave();
  await until(() => host.state.members.length === 3 && h.cursors().length === 1);
  assert.deepEqual(third.cursors(), []);
  host.workspace.stop();
  await until(() => !first.active);
  assert.deepEqual(first.cursors(), []);
  assert.equal(first.select(0, 0), false);
  assert.equal(await a.sendMessage('chat still works'), 'sent');
});

test('cursor events require file access and an active share, and cannot spoof another peer', async t => {
  const { host, url, code, client } = await fixture(t);
  host.workspace.share(files, true);
  const outsider = client('Other');
  await until(() => host.state.editable && outsider.state.phase === 'active');
  outsider.workspace.share(files, true);
  await until(() => outsider.state.editable);
  const h = await open(host), separate = await open(outsider);
  const raw = io(url, { forceNew: true, reconnection: false });
  t.after(() => raw.disconnect());
  raw.emit('room:enter', { mode: 'join', name: 'Guest', code });
  await until(() => host.state.requests.length === 1);
  const id = host.state.workspace;
  const send = (anchor, version = 0, share = id) => raw.emit('presence:set',
    { id: share, peer: host.state.self, index: 0, selection: { anchor, active: 0, version } });
  send(1);
  await raw.timeout(1500).emitWithAck('chat:send', 'barrier');
  assert.deepEqual(h.cursors(), []);
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => host.state.members.length === 2);
  send(1);
  await raw.timeout(1500).emitWithAck('chat:send', 'barrier');
  assert.deepEqual(h.cursors(), []);
  const sync = new Promise(resolve => raw.once('edit:packet', resolve));
  raw.emit('edit:packet', { id, index: 0, type: 'open' });
  await sync;
  send(-1);
  send(1000);
  send(1, 100);
  send(1, 0, outsider.state.workspace);
  await raw.timeout(1500).emitWithAck('chat:send', 'barrier');
  await until(() => host.messages.length === 2);
  assert.deepEqual(h.cursors(), []);
  h.replace('prefix' + h.text);
  send(1);
  await until(() => h.cursors().length === 1);
  assert.deepEqual(range(h), [['Guest', 7, 6]]);
  assert.deepEqual(separate.cursors(), []);
  raw.disconnect();
  await until(() => h.cursors().length === 0);
});
