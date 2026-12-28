const assert = require('node:assert/strict');
const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');

exports.run = async function run() {
  const pkg = require('../../package.json');
  const id = pkg.publisher + '.' + pkg.name;
  const report = path.resolve(__dirname, '../../.vscode-test/install-result.txt');
  fs.mkdirSync(path.dirname(report), { recursive: true });
  fs.writeFileSync(report, 'Starting clean install check');
  const clients = [];
  let server;
  try {
    const ext = vscode.extensions.getExtension(id);
    assert.ok(ext, 'Install the VSIX in the isolated extensions folder first.');
    const expected = path.resolve(__dirname, '../../.vscode-test/release-' + pkg.version + '/extensions', id + '-' + pkg.version);
    assert.equal(path.relative(expected, ext.extensionPath), '');
    assert.equal(ext.packageJSON.version, pkg.version);
    assert.notEqual(ext.extensionPath, path.resolve(__dirname, '../..'));
    await ext.activate();
    assert.ok(ext.isActive);
    const commands = await vscode.commands.getCommands();
    assert.ok(commands.includes('vsMeet.open') && commands.includes('vsMeet.saveShared') && commands.includes('vsMeet.stopOutput'));
    await vscode.commands.executeCommand('vsMeet.open');
    const root = path.dirname(path.dirname(ext.extensionPath));
    const load = file => import(pathToFileURL(file).href);
    const { createRoomServer } = await load(path.join(root, 'server', 'server', 'server.js'));
    const { createConnection } = await load(path.join(ext.extensionPath, 'extension', 'src', 'connection.js'));
    const { until } = await import('../fixture.js');
    server = createRoomServer();
    server.http.listen(0, '127.0.0.1');
    await once(server.http, 'listening');
    const url = 'http://127.0.0.1:' + server.http.address().port;
    const host = createConnection(() => {});
    const guest = createConnection(() => {});
    clients.push(host, guest);
    host.enter(url, { mode: 'create', name: 'Host' });
    await until(() => host.state.phase === 'active', 15000);
    guest.enter(url, { mode: 'join', name: 'Guest', code: host.state.code });
    await until(() => host.state.requests.length === 1);
    host.moderate(host.state.requests[0].id, 'approve');
    await until(() => guest.state.phase === 'active');
    assert.equal(await guest.sendMessage('clean install'), 'sent');
    await until(() => host.messages[0]?.text === 'clean install');
    const passed = 'Passed: installed ' + id + '@' + pkg.version +
      ', activation from installed files, sidebar command, portable server, admission and chat.';
    fs.writeFileSync(report, passed);
    console.log(passed);
  } catch (error) {
    fs.writeFileSync(report, String(error.stack));
    throw error;
  } finally {
    for (const client of clients) client.leave();
    await server?.close();
  }
};
