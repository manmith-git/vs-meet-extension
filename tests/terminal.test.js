import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { fixture, until } from './fixture.js';
import { HOSTED_SERVER, sidebarState } from '../extension/src/connection.js';
import { installTerminal, plainOutput } from '../extension/src/terminal.js';

const offer = host => ({ id: randomUUID(), members: host.state.members.map(m => m.id) });

test('connection and retry state keep the service URI and retry code out of the sidebar', () => {
  const retry = { origin: HOSTED_SERVER, name: 'guest', mode: 'join', code: 'hidden' };
  for (const phase of ['idle', 'connecting', 'active']) {
    const view = sidebarState({ phase, origin: HOSTED_SERVER, retry });
    assert.match(view.serverName, /Singapore/);
    assert.doesNotMatch(JSON.stringify(view), /onrender|hidden/);
  }
});

test('only the host can stream, pending participants and other rooms receive nothing', async t => {
  const { host, admit, code, url, client } = await fixture(t, { blockUpgrade: true });
  const guest = await admit('Guest');
  const other = client('Other room');
  const pending = io(url, { reconnection: false });
  t.after(() => pending.disconnect());
  const frames = [];
  pending.on('terminal:output', () => frames.push('pending'));
  pending.emit('room:enter', { mode: 'join', code, name: 'Waiting' });
  await until(() => host.state.requests.length && other.state.phase === 'active');
  guest.onOutput(f => frames.push(f.text));
  other.onOutput(() => frames.push('other'));
  const share = offer(host);
  const { id } = share;
  assert.equal(await pending.timeout(2000).emitWithAck('terminal:share', share), false);
  assert.ok(await host.terminal('share', share));
  await until(() => guest.state.terminal === id);
  assert.equal(await pending.timeout(2000).emitWithAck('terminal:output', { id, text: 'pending' }), false);
  assert.equal(await guest.terminal('output', { id, text: 'guest' }), false);
  for (const text of ['', 'a'.repeat(4097), '\x1b]0;title\x07', '\x9b', 'abc\u202e', '\r', '\ud800']) {
    assert.equal(await host.terminal('output', { id, text }), false);
  }
  assert.ok(await host.terminal('output', { id, text: 'build ✓' }));
  await until(() => frames.includes('build ✓'));
  assert.ok(await host.terminal('share', { stop: id }));
  assert.equal(await host.terminal('output', { id, text: 'late' }), false);
  await until(() => guest.state.terminal === null);
  assert.deepEqual(frames, ['build ✓']);
});

test('approval changes invalidate pending consent and revoke the previous audience', async t => {
  const { host, admit } = await fixture(t);
  const first = await admit('One');
  const old = offer(host);
  assert.ok(await host.terminal('share', old));
  const second = await admit('Two');
  await until(() => first.state.terminal === null);
  assert.equal(second.state.terminal, null);
  assert.equal(await host.terminal('share', old), false);
  const next = offer(host);
  assert.ok(await host.terminal('share', next));
  assert.equal(await host.terminal('output', { id: old.id, text: 'stale' }), false);
  host.moderate(first.state.self, 'remove');
  await until(() => first.state.phase === 'idle' && second.state.terminal === null);
  assert.equal(await host.terminal('output', { id: next.id, text: 'late' }), false);
});

function terminalApi(t, connection) {
  const chosen = { name: 'build', shellIntegration: {}, show() {} };
  const subscriptions = [];
  const output = [];
  const window = {
    terminals: [chosen],
    showQuickPick: async items => items[0],
    showWarningMessage: async () => 'Share output',
    showInformationMessage() {},
    onDidStartTerminalShellExecution(fn) { this.start = fn; },
    onDidCloseTerminal(fn) { this.close = fn; },
    createTerminal({ pty }) {
      assert.equal(pty.handleInput, undefined);
      pty.open();
      return { show() {}, dispose() { pty.close(); window.closed = true; } };
    },
  };
  class EventEmitter {
    fire(text) { output.push(text); }
    dispose() {}
  }
  const api = installTerminal({ window, EventEmitter, workspace: { isTrusted: true } }, { subscriptions }, connection);
  t.after(() => subscriptions.forEach(s => s?.dispose()));
  return { api, window, output, chosen };
}

test('only future output of the chosen shell reaches the read-only terminal, with queued output revoked on close', async t => {
  const { host, admit } = await fixture(t);
  const guest = await admit('Reader');
  const sender = terminalApi(t, host);
  const reader = terminalApi(t, guest);
  const write = (terminal, text) => sender.window.start({ terminal, execution: { read: () => [text] } });
  assert.equal(plainOutput('\x1b[31mred\x1b[0m\r\n'), 'red\n');
  await write(sender.chosen, 'before');
  await sender.api.share();
  await until(() => guest.state.terminal);
  reader.api.watch();
  await write({}, 'private terminal');
  await write(sender.chosen, 'x'.repeat(4095) + '😀\r\nok');
  await until(() => reader.output.join('').endsWith('ok'));
  assert.equal(reader.output.slice(1).join(''), 'x'.repeat(4095) + '😀\r\nok');
  await write(sender.chosen, 'after stop');
  sender.window.close(sender.chosen);
  await until(() => guest.state.terminal === null);
  reader.api.sync(guest.state);
  assert.ok(reader.window.closed);
  assert.doesNotMatch(reader.output.join(''), /before|private|after stop/);
});
