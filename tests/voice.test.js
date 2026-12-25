import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { fixture, until } from './fixture.js';
import { iceConfig } from '../extension/src/voice.js';

function browser(t, address, origin = address.origin) {
  const socket = io(address.origin, {
    forceNew: true, reconnection: false, transports: ['websocket'],
    extraHeaders: { Origin: origin }, auth: { token: address.hash.slice(1) },
  });
  t.after(() => socket.disconnect());
  socket.on('roster', roster => { socket.roster = roster; });
  socket.on('signal', message => socket.signals.push(message));
  socket.signals = [];
  return socket;
}

async function call(t, client) {
  const url = new URL(await client.openVoice({ iceServers: [] }));
  const socket = browser(t, url);
  await until(() => socket.roster);
  return socket;
}

test('voice links require admission, the correct origin and a one-time fragment', async t => {
  const { guest, host } = await fixture(t);
  const pending = guest('Waiting');
  await until(() => pending.state.phase === 'waiting');
  assert.equal(await pending.openVoice(), undefined);
  const address = new URL(await host.openVoice());
  const response = await fetch(address);
  assert.equal(response.headers.get('permissions-policy'), 'camera=(self), microphone=(self)');
  const body = await response.text();
  assert.ok(!body.includes(address.hash.slice(1)));
  for (const path of ['/call.js', '/mesh.js', '/call.css', '/socket.io/socket.io.js']) {
    assert.equal((await fetch(address.origin + path)).status, 200);
  }
  assert.equal((await fetch(address.origin + '/package.json')).status, 404);
  await once(browser(t, address, 'https://elsewhere.example'), 'connect_error');
  await once(browser(t, new URL(address.origin + '/#wrong')), 'connect_error');
  const valid = browser(t, address);
  await until(() => valid.roster);
  await once(browser(t, address), 'connect_error');
  assert.equal(host.state.members.length, 1);
  assert.equal(valid.roster.people[0].muted, true);
  assert.equal(valid.roster.people[0].name, 'Host');
});

test('four voice tabs keep four seats, mute independently and release on room exit', async t => {
  const { host, admit } = await fixture(t);
  const clients = [host, await admit('A'), await admit('B'), await admit('C')];
  const tabs = await Promise.all(clients.map(c => call(t, c)));
  await until(() => tabs.every(s => s.roster.people.length === 4));
  tabs[1].emit('muted', false);
  await until(() => tabs.every(s => !s.roster.people[1].muted));
  assert.deepEqual(host.state.members.map(p => p.voice.muted), [true, false, true, true]);
  const muted = once(tabs[1], 'mute');
  clients[1].muteVoice();
  await muted;
  tabs[1].emit('muted', true);
  clients[2].stopVoice();
  await until(() => !tabs[2].connected && tabs[0].roster.people.length === 3);
  assert.equal(host.state.members.length, 4);
  const replacement = await call(t, clients[2]);
  assert.notEqual(tabs[2].roster.self, replacement.roster.self);
  tabs[3].disconnect();
  await until(() => !host.state.members[3].voice);
  assert.equal(host.state.members.length, 4);
  host.leave();
  await until(() => [...tabs, replacement].every(s => !s.connected));
});

test('signals reach only the intended current voice peer within the same room', async t => {
  const { host, admit, client } = await fixture(t);
  const other = client('Other');
  const guest = await admit('Guest');
  const sender = await call(t, host);
  const outsider = await call(t, other);
  const previous = await call(t, guest);
  const target = await call(t, guest);
  const from = sender.roster.self;
  const to = target.roster.self;
  const data = { type: 'offer', sdp: 'sample' };
  sender.emit('signal', { from, to: outsider.roster.self, data });
  sender.emit('signal', { from, to: previous.roster.self, data });
  sender.emit('signal', { from: previous.roster.self, to, data });
  sender.emit('signal', { from, to, data: { type: 'file' } });
  sender.emit('signal', { from, to, data: { ...data, unexpected: true } });
  await until(() => target.signals.length > 0);
  assert.deepEqual(target.signals, [{ from, to, data }]);
  assert.deepEqual(outsider.signals, []);
  assert.deepEqual(sender.signals, []);
});

test('camera state is opt-in, independent of audio and reset on rejoining', async t => {
  const { host, admit } = await fixture(t);
  const guest = await admit('Guest');
  const first = await call(t, host);
  const second = await call(t, guest);
  assert.ok(second.roster.people.every(p => p.camera === false));
  first.emit('camera', true);
  second.emit('camera', 'true');
  second.emit('muted', false);
  await until(() => second.roster.people[0].camera && !first.roster.people[1].muted);
  assert.deepEqual(first.roster.people.map(p => [p.camera, p.muted]), [[true, true], [false, false]]);
  const stop = once(first, 'stopCamera');
  host.stopCamera();
  await stop;
  first.emit('camera', false);
  await until(() => !second.roster.people[0].camera);
  assert.equal(second.roster.people[1].muted, false);
  first.emit('camera', true);
  const next = await call(t, host);
  assert.equal(next.roster.people[0].camera, false);
});

test('video offers above the former voice-only size limit reach the right participant', async t => {
  const { host, admit } = await fixture(t);
  const a = await call(t, host);
  const b = await call(t, await admit('Guest'));
  const data = { type: 'offer', sdp: 'a'.repeat(12 * 1024) };
  a.emit('signal', { from: a.roster.self, to: b.roster.self, data });
  await until(() => b.signals.length === 1);
  assert.deepEqual(b.signals[0].data, data);
});

test('ICE defaults use STUN only and optional relay configuration stays local', () => {
  assert.equal(iceConfig({}).iceServers[0].urls, 'stun:stun.cloudflare.com:3478');
  const servers = [{ urls: 'turn:example.org', username: 'sample', credential: 'temporary' }];
  assert.deepEqual(iceConfig({
    VS_MEET_ICE_SERVERS: JSON.stringify(servers), VS_MEET_RELAY_ONLY: '1',
  }), { iceServers: servers, iceTransportPolicy: 'relay' });
  assert.throws(() => iceConfig({ VS_MEET_ICE_SERVERS: '42' }));
});
