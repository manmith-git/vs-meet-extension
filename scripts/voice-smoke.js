// Optional end-to-end check. Use a disposable copy to instrument the browser
// without adding any test endpoints or permissions to the shipped voice page.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRoomServer } from '../server/server.js';

const executable = process.argv[2];
assert.ok(executable, 'Pass the path of a Chromium-based browser as the first argument.');
const root = resolve(import.meta.dirname, '..');
const parent = join(root, '.vscode-test');
mkdirSync(parent, { recursive: true });
const copy = mkdtempSync(join(parent, 'voice-'));
for (const folder of ['extension/src', 'meeting', 'shared']) {
  cpSync(join(root, folder), join(copy, folder), { recursive: true });
}
const page = join(copy, 'meeting/call.js');
writeFileSync(page, readFileSync(join(root, 'scripts/probe.js'), 'utf8') + '\n' + readFileSync(page, 'utf8'));
const { createConnection } = await import(pathToFileURL(join(copy, 'extension/src/connection.js')));
const server = createRoomServer();
const clients = [];
let browser;
const heard = new Set();
const stopped = new Set();
const released = new Set();
const continuous = new Set();

async function waitFor(check, seconds = 15) {
  const deadline = Date.now() + seconds * 1000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for ' + check);
    await sleep(100);
  }
}

try {
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  const url = 'http://127.0.0.1:' + server.http.address().port;
  for (let i = 0; i < 4; i++) {
    const client = createConnection(() => {});
    const host = clients[0];
    clients.push(client);
    client.enter(url, { mode: host ? 'join' : 'create', name: 'Peer ' + i, code: host?.state.code });
    if (host) {
      await waitFor(() => host.state.requests.length);
      host.moderate(host.state.requests[0].id, 'approve');
    }
    await waitFor(() => client.state.phase === 'active');
  }
  const links = await Promise.all(clients.map(client => client.openVoice({ iceServers: [] })));
  browser = spawn(executable, [
    '--headless', '--no-first-run', '--disable-gpu', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking',
    '--enable-logging=stderr', '--mute-audio', '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-popup-blocking', '--user-data-dir=' + join(copy, 'profile'),
    links[0] + ',' + links.slice(1).map(encodeURIComponent).join(','),
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  await once(browser, 'spawn');
  createInterface({ input: browser.stderr }).on('line', line => {
    const result = line.match(/VS_MEET_CHECK (heard|stopped|ready|denied|restarted|released|continuous)/)?.[1];
    if (!result) {
      const error = line.match(/(?:Uncaught )?(?:TypeError|SyntaxError|ReferenceError|net::ERR_[A-Z_]+|NotAllowedError)/)?.[0];
      if (error) console.error('Browser diagnostic:', error);
      return;
    }
    const i = links.findIndex(url => line.includes(new URL(url).origin + '/'));
    if (i < 0) return;
    console.log('Peer', i, result);
    if (result === 'restarted') heard.add(i);
    if (result === 'stopped') stopped.add(i);
    if (result === 'released') released.add(i);
    if (result === 'continuous') continuous.add(i);
  });
  await waitFor(() => {
    if (browser.exitCode !== null) throw new Error('Browser exited during setup with code ' + browser.exitCode);
    return clients[0].state.members.every(m => m.voice);
  }, 40);
  await waitFor(() => {
    if (browser.exitCode !== null) throw new Error('Browser exited early.');
    return heard.size === 4;
  }, 45);
  clients[2].stopCamera();
  await waitFor(() => released.has(2) && continuous.size === 4);
  assert.deepEqual(clients[0].state.members.map(p => p.voice.camera), [true, true, false, true]);
  clients[1].muteVoice();
  await waitFor(() => stopped.has(1) && clients[0].state.members[1].voice.muted);
  assert.deepEqual(clients[0].state.members.map(p => p.voice.muted), [false, true, false, false]);
  clients[0].moderate(clients[3].state.self, 'remove');
  await waitFor(() => stopped.has(3) && released.has(3) && clients[3].state.phase === 'idle' &&
    clients.slice(0, 3).every(c => c.state.members?.length === 3));
  assert.deepEqual(clients[0].state.members.map(p => p.voice.camera), [true, true, false]);
  assert.deepEqual(clients[0].state.members.map(p => p.voice.muted), [false, true, false]);
  clients[0].leave();
  await waitFor(() => stopped.size === 4 && released.size === 4 && clients.every(c => c.state.phase === 'idle'));
  console.log('Passed: 12 audio and 12 video streams, ICE restart, camera off with continuous audio, mute, removal and cleanup.');
} finally {
  for (const client of clients) client.leave();
  browser?.kill();
  await server.close();
  if (dirname(realpathSync(copy)) === join(realpathSync(root), '.vscode-test')) {
    await rm(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}
