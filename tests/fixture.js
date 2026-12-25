import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRoomServer } from '../server/server.js';
import { createConnection } from '../extension/src/connection.js';

export async function fixture(t, options) {
  const server = createRoomServer(options);
  if (options?.blockUpgrade) {
    server.http.removeAllListeners('upgrade');
    server.http.on('upgrade', (_req, socket) => socket.destroy());
  }
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  const url = 'http://127.0.0.1:' + server.http.address().port;
  t.after(() => server.close());
  function client(name, code) {
    const connection = createConnection(() => {});
    t.after(() => connection.leave());
    connection.enter(url, { mode: code ? 'join' : 'create', name, code });
    return connection;
  }
  const host = client('Host');
  await until(() => host.state.phase === 'active');
  const code = host.state.code;
  const guest = name => client(name, code);
  async function admit(name) {
    const participant = guest(name);
    await until(() => host.state.requests.some(r => r.name === name));
    host.moderate(host.state.requests.find(r => r.name === name).id, 'approve');
    await until(() => participant.state.phase === 'active');
    return participant;
  }
  return { host, guest, client, code, admit, url };
}

export async function until(check) {
  const limit = Date.now() + 3500;
  while (!check()) {
    if (Date.now() >= limit) assert.fail('Timed out waiting for ' + check);
    await sleep(10);
  }
}
