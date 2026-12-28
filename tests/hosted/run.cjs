// Explicit VS Code launch only. Use synthetic data and never log codes or voice URLs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { io } = require('socket.io-client');

exports.run = async function run() {
  const { createConnection, HOSTED_SERVER } = await import('../../extension/src/connection.js');
  const { until } = await import('../fixture.js');
  const report = path.resolve(__dirname, '../../.vscode-test/hosted-result.txt');
  fs.mkdirSync(path.dirname(report), { recursive: true });
  const clients = [];
  const tabs = [];
  function progress(text) {
    fs.appendFileSync(report, new Date().toISOString() + ' ' + text + '\n');
    console.log(text);
  }
  function connect(name, code) {
    const client = createConnection(() => {});
    clients.push(client);
    client.enter(HOSTED_SERVER, { name, mode: code ? 'join' : 'create', code });
    return client;
  }
  const active = client => client.state.phase === 'active';
  const idle = client => client.state.phase === 'idle';
  try {
    fs.writeFileSync(report, '');
    progress('Connecting to the Singapore room server');
    const host = connect('Preview host');
    await until(() => active(host) || idle(host), 105000);
    assert.ok(active(host), host.state.notice);
    assert.ok(host.state.social && host.state.canRemove, 'Server needs the current room protocol');
    progress('Checking four seats and admission over ' + host.state.transport);
    for (let i = 1; i <= 3; i++) {
      const name = 'Preview guest ' + i;
      const guest = connect(name, host.state.code);
      const pending = () => host.state.requests?.find(request => request.name === name);
      await until(() => pending() || idle(guest) || idle(host), 45000);
      assert.ok(!idle(host), host.state.notice);
      assert.ok(!idle(guest), guest.state.notice);
      progress('Approving guest ' + i);
      host.moderate(pending().id, 'approve');
      await until(() => (active(guest) && !pending()) || idle(guest) || idle(host), 30000);
      assert.ok(active(host), host.state.notice);
      assert.ok(active(guest), guest.state.notice);
      progress('Guest ' + i + ' joined over ' + guest.state.transport);
    }
    await until(() => clients.every(c => c.state.members?.length === 4), 12000);
    progress('Checking chat, shared files, edits and presence');
    assert.equal(await clients[1].sendMessage('VS Meet release check'), 'sent');
    await until(() => clients.every(c => c.messages.length === 1), 10000);
    const files = [{ path: 'demo.js', data: Buffer.from('initial') }];
    host.workspace.share(files);
    await until(() => clients.every(c => c.state.workspace), 12000);
    const snapshot = await clients[2].workspace.browse();
    assert.equal((await snapshot.read(0)).toString(), 'initial');
    host.workspace.stop();
    await until(() => clients.every(c => c.state.workspace === null), 12000);
    await assert.rejects(snapshot.read(0));
    host.workspace.share(files, true);
    await until(() => clients.every(c => c.state.editable), 12000);
    const docs = await Promise.all(clients.map(async c => (await c.workspace.browse()).open(0)));
    docs[1].replace('shared text');
    await until(() => docs.every(doc => !doc.pending && doc.text === 'shared text'), 15000);
    docs[2].select(0, 6);
    await until(() => docs[3].cursors().some(cursor => cursor.active === 6), 12000);
    progress('Checking read-only terminal output for all three guests');
    assert.equal(host.state.terminal, null, 'Server needs the 0.11 terminal protocol');
    const id = require('node:crypto').randomUUID();
    const readers = new Set();
    for (const c of clients.slice(1)) c.onOutput(frame => {
      if (frame.id === id && frame.text === 'preview check') readers.add(c.state.self);
    });
    assert.ok(await host.terminal('share', { id, members: host.state.members.map(m => m.id) }));
    assert.ok(await host.terminal('output', { id, text: 'preview check' }));
    await until(() => readers.size === 3, 12000);
    progress('Checking call signaling without camera or microphone access');
    for (const c of [host, clients[3]]) {
      const url = new URL(await c.openVoice({ iceServers: [] }));
      const tab = io(url.origin, { auth: { token: url.hash.slice(1) }, transports: ['websocket'],
        extraHeaders: { Origin: url.origin }, reconnection: false });
      tab.on('roster', roster => { tab.roster = roster; });
      tabs.push(tab);
    }
    await until(() => tabs.every(tab => tab.roster?.people.length === 2), 15000);
    let delivered = false;
    tabs[1].on('signal', signal => { delivered = signal.data?.type === 'restart'; });
    tabs[0].emit('signal', { from: tabs[0].roster.self, to: tabs[1].roster.self, data: { type: 'restart' } });
    await until(() => delivered, 12000);
    host.moderate(clients[3].state.self, 'remove');
    await until(() => idle(clients[3]) && !tabs[1].connected && !docs[3].active, 12000);
    await until(() => clients.slice(0, 3).every(c => c.state.terminal === null), 12000);
    assert.equal(await host.terminal('output', { id, text: 'after removal' }), false);
    host.leave();
    await until(() => clients.every(idle), 12000);
    progress('Passed: Singapore, four seats, chat, snapshot, live edits, cursors, read-only terminal output, call signaling, revocation and host exit.');
  } catch (error) {
    for (const client of clients) progress(client.state.phase + ' ' + (client.state.notice || client.state.problem || ''));
    progress('Hosted check failed. ' + error.message);
    throw error;
  } finally {
    for (const client of clients) client.leave();
    for (const tab of tabs) tab.disconnect();
  }
};
