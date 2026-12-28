import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';

const pkg = JSON.parse(await readFile('package.json'));
const lock = JSON.parse(await readFile('package-lock.json'));
const sums = (await readFile('dist/SHA256SUMS.txt', 'utf8')).trim().split(/\r?\n/);
const temp = await mkdtemp(join(tmpdir(), 'vs-meet-release-'));
const clients = [];
let processServer;

async function extract(name, directory, prefix) {
  const bytes = await readFile(join('dist', name));
  const hash = createHash('sha256').update(bytes).digest('hex');
  assert.ok(sums.includes(hash + '  ' + name), 'Unexpected checksum for ' + name);
  const archive = unzipSync(bytes);
  const read = path => strFromU8(archive[prefix + path]);
  const manifest = JSON.parse(read('package.json'));
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.license, 'MIT');
  assert.equal(manifest.devDependencies, undefined);
  if (prefix) {
    assert.equal(manifest.name, pkg.name);
    assert.equal(manifest.publisher, pkg.publisher);
    assert.equal(manifest.preview, true);
    if (process.argv.includes('--marketplace')) {
      const xml = strFromU8(archive['extension.vsixmanifest']);
      assert.match(xml, /Id="Microsoft\.VisualStudio\.Code\.PreRelease" Value="true"/);
      assert.ok(archive['extension/LICENSE.txt'] || archive['extension/LICENSE']);
      // vsce canonicalizes the listing and changelog paths on all platforms.
      for (const file of ['readme.md', 'changelog.md', 'SUPPORT.md', 'SECURITY.md']) {
        assert.ok(archive['extension/' + file]?.length, 'Missing ' + file);
      }
      assert.ok(read('readme.md').includes(pkg.homepage + '/blob/v' + pkg.version + '/docs/'));
      assert.ok(xml.includes('extension/readme.md') && xml.includes('extension/changelog.md'));
      console.log('Verified Marketplace pre-release marker, listing, license and versioned links.');
    }
    assert.ok(archive[prefix + manifest.icon] && archive[prefix + manifest.main.slice(2)]);
    assert.ok(archive['[Content_Types].xml']);
    assert.ok(strFromU8(archive['extension.vsixmanifest']).includes('Version="' + pkg.version + '"'));
  } else {
    assert.equal(manifest.scripts.start, 'node server/index.js');
  }
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.dev) continue;
    assert.equal(JSON.parse(read(path + '/package.json')).version, entry.version, path);
  }
  for (const [path, content] of Object.entries(archive)) {
    if (prefix && ['[Content_Types].xml', 'extension.vsixmanifest'].includes(path)) continue;
    assert.ok(path.startsWith(prefix));
    const file = path.slice(prefix.length);
    assert.ok(file.split('/').every(part => /^[a-z0-9_@-][a-z0-9_.@-]*$/i.test(part)), path);
    assert.doesNotMatch(file, /^(tests|scripts|dist|out|coverage|node_modules\/fflate)\/|\.(env|log|pem|key|pfx|vsix)$/i);
    assert.doesNotMatch(file, prefix ? /^server\// : /^(extension|meeting)\//);
    const target = join(temp, directory, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, { flag: 'wx' });
  }
}

async function waitFor(check, label) {
  const end = Date.now() + 12000;
  while (!check()) {
    if (processServer.exitCode !== null || Date.now() >= end) throw new Error('Failed ' + label);
    await sleep(30);
  }
}

try {
  await extract(pkg.name + '-' + pkg.version + '.vsix', 'client', 'extension/');
  await extract('vs-meet-server-' + pkg.version + '.zip', 'server', '');

  // Exercise the documented entry point in a separate process outside the checkout.
  const reserve = createServer().listen(0, '127.0.0.1');
  await once(reserve, 'listening');
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  processServer = spawn(process.execPath, ['server/index.js'], {
    cwd: join(temp, 'server'), windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, NODE_PATH: '', HOST: '127.0.0.1', PORT: String(port) },
  });
  let ready = false;
  processServer.stdout.on('data', data => { if (data.toString().includes('VS Meet listening')) ready = true; });
  await once(processServer, 'spawn');
  await waitFor(() => ready, 'portable server startup');
  const url = 'http://127.0.0.1:' + port;
  assert.deepEqual(await (await fetch(url + '/health', { signal: AbortSignal.timeout(5000) })).json(),
    { status: 'ok' });
  const load = file => import(pathToFileURL(join(temp, 'client', 'extension', 'src', file)));
  const { createConnection } = await load('connection.js');
  await load('explorer.js');
  await load('terminal.js');
  const client = () => {
    const connection = createConnection(() => {});
    clients.push(connection);
    return connection;
  };
  const host = client();
  host.enter(url, { mode: 'create', name: 'Host' });
  await waitFor(() => host.state.phase === 'active', 'room creation');
  for (let i = 1; i < 4; i++) {
    const guest = client();
    guest.enter(url, { mode: 'join', name: 'Guest ' + i, code: host.state.code });
    await waitFor(() => host.state.requests.length === 1, 'request');
    host.moderate(host.state.requests[0].id, 'approve');
    await waitFor(() => guest.state.phase === 'active', 'approval');
  }
  host.workspace.share([{ path: 'demo.js', data: Buffer.from('initial') }], true);
  await waitFor(() => clients.every(c => c.state.editable), 'sharing');
  const documents = await Promise.all(clients.map(async c => (await c.workspace.browse()).open(0)));
  documents[1].replace('release check');
  await waitFor(() => documents.every(d => d.text === 'release check' && !d.pending), 'edits');
  documents[2].select(1, 4);
  await waitFor(() => documents[3].cursors().length === 1, 'cursor');
  assert.equal(await clients[2].sendMessage('hello'), 'sent');
  await waitFor(() => clients.every(c => c.messages.length === 1), 'chat');
  const id = (await import('node:crypto')).randomUUID();
  const received = new Set();
  for (const client of clients.slice(1)) client.onOutput(frame => {
    if (frame.text === 'build passed' && frame.id === id) received.add(client.state.self);
  });
  assert.ok(await host.terminal('share', { id, members: host.state.members.map(m => m.id) }));
  assert.ok(await host.terminal('output', { id, text: 'build passed' }));
  await waitFor(() => received.size === 3, 'terminal output');
  const call = new URL(await host.openVoice({ iceServers: [] }));
  for (const path of ['/', '/call.js', '/mesh.js', '/call.css', '/socket.io/socket.io.js']) {
    const response = await fetch(call.origin + path, { signal: AbortSignal.timeout(5000) });
    assert.ok(response.ok && (await response.text()).length > 0, path);
  }
  host.moderate(clients[3].state.self, 'remove');
  await waitFor(() => clients[3].state.phase === 'idle' && !documents[3].active, 'removal');
  await waitFor(() => host.state.terminal === null, 'terminal revocation');
  host.leave();
  await waitFor(() => clients.every(c => c.state.phase === 'idle'), 'room cleanup');
  console.log('Passed: checksums, packaged dependencies, self-hosted server, four seats, editing, cursors, chat, terminal output, call assets and revocation.');
} finally {
  for (const client of clients) client.leave();
  if (processServer?.pid && processServer.exitCode === null && !processServer.signalCode) {
    const done = once(processServer, 'exit');
    processServer.kill();
    await done;
  }
  await rm(temp, { recursive: true, force: true, maxRetries: 4 });
}
