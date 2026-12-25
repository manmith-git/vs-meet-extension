import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { connectionProblem, desktopPolling, serverOrigin, roomServer } from '../extension/src/connection.js';
import { fixture, until } from './fixture.js';

test('desktop HTTPS adapter carries a guest through admission and disconnect', async t => {
  const { host, url, code } = await fixture(t, { blockUpgrade: true });
  const methods = new Set();
  const net = {
    fetch(target, options) {
      assert.equal(this, net);
      assert.equal(new URL(target).origin, url);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      methods.add(options.method);
      return fetch(target, options);
    },
  };
  const guest = io(url, { transports: [desktopPolling(net)], reconnection: false });
  t.after(() => guest.disconnect());
  const states = [];
  guest.on('room:state', state => states.push(state.phase));
  guest.emit('room:enter', { mode: 'join', name: 'Desktop', code });
  await until(() => states.includes('waiting') && host.state.requests.length === 1);
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => states.includes('active'));
  assert.deepEqual(methods, new Set(['GET', 'POST']));
  guest.disconnect();
  await until(() => host.state.members.length === 1);
});

test('host and guest can use a room when a proxy blocks WebSocket upgrades', async t => {
  const { host, admit } = await fixture(t, { blockUpgrade: true });
  const member = await admit('Guest');
  await until(() => host.state.members.length === 2);
  assert.equal(host.state.transport, 'polling');
  assert.equal(member.state.transport, 'polling');
  member.leave();
  await until(() => host.state.members.length === 1);
  assert.equal(host.state.transport, 'polling');
});

test('transport errors identify DNS, TLS and HTTP without disclosing raw details', () => {
  const problem = code => connectionProblem({ description: { error: { code, message: 'secret' } } });
  assert.match(problem('ENOTFOUND'), /DNS/);
  assert.match(problem('CERT_HAS_EXPIRED'), /TLS/);
  assert.match(connectionProblem({ description: 503 }), /HTTP 503/);
  assert.doesNotMatch(problem('UNKNOWN'), /secret/);
});

test('connection limits refuse extra attempts while existing rooms remain active', async t => {
  const { host, guest } = await fixture(t, { connectionLimit: 1 });
  const extra = guest('Extra');
  await until(() => extra.state.phase === 'idle');
  assert.match(extra.state.notice, /Cannot reach/);
  assert.equal(host.state.phase, 'active');
});

test('the sidebar can choose the deployed server, loopback or a trusted application setting', () => {
  const configured = 'https://example.org';
  assert.equal(roomServer('hosted', configured), 'https://vs-meet-rooms.onrender.com');
  assert.equal(roomServer('local', configured), 'http://127.0.0.1:3737');
  assert.equal(roomServer('custom', configured), configured);
  assert.equal(roomServer('https://untrusted.invalid', configured), configured);
});

test('room server URLs allow TLS and loopback development only', () => {
  assert.equal(serverOrigin('https://meet.example/'), 'https://meet.example');
  assert.equal(serverOrigin('http://localhost:3737'), 'http://localhost:3737');
  for (const address of ['http://remote.example', 'file:///app', 'https://a:b@example.com', 'https://abc/path']) {
    assert.throws(() => serverOrigin(address));
  }
});

test('host controls admission and waiting people see no roster', async t => {
  const { host, guest, code, url } = await fixture(t);
  assert.match(code, /^[A-Z0-9]{3}(-[A-Z0-9]{3}){2}$/);
  assert.deepEqual(await (await fetch(url + '/health')).json(), { status: 'ok' });
  const first = guest('One');
  await until(() => first.state.phase === 'waiting' && host.state.requests.length === 1);
  assert.equal(first.state.members, undefined);
  assert.equal(host.state.members.length, 1);
  host.moderate(host.state.requests[0].id, 'deny');
  await until(() => first.state.phase === 'idle');
  assert.match(first.state.notice, /declined/);
  const next = guest('Two');
  await until(() => host.state.requests.length === 1);
  next.leave();
  await until(() => !host.state.requests.length);
});

test('two approvals for one seat never exceed four, and a departed seat can be reused', async t => {
  const { host, guest, admit } = await fixture(t);
  const first = await admit('One');
  const second = await admit('Two');
  const last = guest('Three');
  await until(() => host.state.requests.length === 1);
  const extra = guest('Four');
  await until(() => host.state.requests.length === 2);
  for (const request of host.state.requests) host.moderate(request.id, 'approve');
  await until(() => last.state.phase === 'active' && extra.state.phase === 'idle');
  assert.match(extra.state.notice, /full/);
  await until(() => [host, first, second, last].every(c => c.state.members.length === 4));
  const fifth = guest('Five');
  await until(() => fifth.state.phase === 'idle');
  assert.match(fifth.state.notice, /full/);
  first.leave();
  await until(() => host.state.members.length === 3);
  const replacement = await admit('Replacement');
  assert.deepEqual(replacement.state.members.map(m => m.name), ['Host', 'Two', 'Three', 'Replacement']);
});

test('host exit closes active and waiting sessions, invalidates the code and preserves other rooms', async t => {
  const { host, guest, admit, client, code } = await fixture(t);
  const other = client('Other host');
  const member = await admit('Member');
  const pending = guest('Pending');
  await until(() => pending.state.phase === 'waiting' && other.state.phase === 'active');
  assert.notEqual(other.state.code, code);
  assert.deepEqual(member.state.requests, []);
  host.leave();
  await until(() => [member, pending].every(c => c.state.phase === 'idle'));
  assert.match(member.state.notice, /ended/);
  const late = guest('Late');
  await until(() => late.state.phase === 'idle');
  assert.match(late.state.notice, /not found/);
  assert.equal(other.state.members.length, 1);
});

test('the server ignores a forged approval from a guest and repeated entry', async t => {
  const { url, host, code, guest } = await fixture(t);
  const raw = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  t.after(() => raw.disconnect());
  await once(raw, 'connect');
  raw.emit('room:enter', { mode: 'join', name: 'Guest', code, host: true });
  await until(() => host.state.requests.length === 1);
  host.moderate(host.state.requests[0].id, 'approve');
  const pending = guest('Waiting');
  await until(() => pending.state.phase === 'waiting' && host.state.requests.length === 1);
  raw.emit('room:moderate', { decision: 'approve', id: host.state.requests[0].id });
  raw.emit('room:enter', { mode: 'create', name: 'Other' });
  raw.disconnect();
  await until(() => host.state.members.length === 1);
  assert.equal(pending.state.phase, 'waiting');
  assert.equal(host.state.requests.length, 1);
});

test('a timed-out request is removed without consuming a seat', async t => {
  const { host, guest } = await fixture(t, { requestTimeout: 150 });
  const pending = guest('No response');
  await until(() => pending.state.phase === 'idle' && host.state.requests.length === 0);
  assert.match(pending.state.notice, /in time/);
  assert.equal(host.state.members.length, 1);
});
