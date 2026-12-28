import assert from 'node:assert/strict';
import test from 'node:test';
import { installExplorer } from '../extension/src/explorer.js';
import { fixture, until } from './fixture.js';

function editor() {
  const api = {
    Uri: { from: value => value },
    FileType: { Directory: 2, File: 1 }, FilePermission: { Readonly: 1 },
    FileChangeType: { Deleted: 3 },
    FileSystemError: {
      NoPermissions: () => new Error('Denied'), FileNotFound: () => new Error('Missing'),
      Unavailable: () => new Error('Unavailable'),
    },
    EventEmitter: class { fire() {} },

    workspace: {
      workspaceFile: { scheme: 'file' },
      workspaceFolders: [{ uri: { scheme: 'file', path: '/mine' } }],
      onDidChangeWorkspaceFolders(callback) { api.event = callback; },
      updateWorkspaceFolders(index, count, ...added) {
        const removed = this.workspaceFolders.splice(index, count, ...added);
        api.event({ added, removed });
        return true;
      },
      onDidOpenTextDocument() {}, onDidCloseTextDocument() {}, onDidChangeTextDocument() {},
      registerFileSystemProvider(scheme, provider, options) {
        if (scheme === 'vsmeet-live') return;
        assert.equal(scheme, 'vsmeet');
        assert.equal(options.isReadonly, true);
        api.fs = provider;
      },
    },
    window: {
      visibleTextEditors: [],
      createTextEditorDecorationType() { return {}; },
      onDidChangeActiveTextEditor() {}, onDidChangeVisibleTextEditors() {}, onDidChangeTextEditorSelection() {},
      showQuickPick: async items => items[0],
      showErrorMessage(message) { assert.fail(message); },
    },
    commands: { async executeCommand(name) { api.lastCommand = name; } },
  };
  return api;
}

test('Explorer opens allowed documents on demand, rejects mutations and drops stale URIs', async t => {
  const { host, admit } = await fixture(t, { blockUpgrade: true });
  const guest = await admit('Explorer');
  const api = editor();
  const explorer = installExplorer(api, { subscriptions: [] }, guest);
  const files = [{ path: 'src/main.js', data: Buffer.from('const a = 1;') }];
  host.workspace.share(files);
  await until(() => guest.state.workspace);
  await explorer.browse();
  assert.equal(api.lastCommand, 'workbench.view.explorer');
  await explorer.browse();
  assert.equal(api.workspace.workspaceFolders.length, 2);
  const root = api.workspace.workspaceFolders[1].uri;
  assert.deepEqual(api.fs.readDirectory({ ...root, path: '/src' }), [['main.js', 1]]);
  const uri = { ...root, path: '/src/main.js' };
  assert.equal(api.fs.stat(uri).permissions, 1);
  assert.equal((await api.fs.readFile(uri)).toString(), 'const a = 1;');
  for (const method of ['writeFile', 'delete', 'rename', 'copy', 'createDirectory']) {
    assert.throws(() => api.fs[method](uri), /Denied/);
  }
  await assert.rejects(api.fs.readFile({ ...uri, path: '/.env' }), /Missing/);
  host.workspace.stop();
  await until(() => guest.state.workspace === null);
  explorer.sync(guest.state);
  assert.equal(api.workspace.workspaceFolders.length, 1);
  assert.equal(api.workspace.workspaceFolders[0].uri.path, '/mine');
  host.workspace.share(files);
  await until(() => guest.state.workspace);
  await explorer.browse();
  await assert.rejects(api.fs.readFile(uri), /Missing/);
});

test('empty and single-folder windows open a file in place without switching workspace mid-call', async t => {
  const { host, admit } = await fixture(t);
  const guest = await admit('Guest');
  host.workspace.share([{ path: 'file.js', data: Buffer.from('hi') }]);
  await until(() => guest.state.workspace);
  for (const count of [0, 1]) {
    const api = editor();
    api.workspace.workspaceFile = undefined;
    api.workspace.workspaceFolders.length = count;
    const explorer = installExplorer(api, { subscriptions: [] }, guest);
    await explorer.browse();
    assert.equal(api.lastCommand, 'vscode.open');
    assert.equal(api.workspace.workspaceFolders.length, count);
  }
});

test('a late add after stop removes only that share and keeps a new share and unrelated folders', async () => {
  const { workspaceMount } = await import('../extension/src/folders.js');
  const api = editor();
  const { workspace } = api;
  const mount = workspaceMount(api, { subscriptions: [] });
  const queue = [];
  const update = workspace.updateWorkspaceFolders.bind(workspace);
  workspace.updateWorkspaceFolders = (...args) => { queue.push(() => update(...args)); return true; };
  const uri = { scheme: 'vsmeet', path: '/', authority: 'first' };
  mount.attach(uri, false);
  mount.clear();
  mount.attach({ ...uri, authority: 'second' }, true);
  assert.equal(queue.length, 1);
  queue.shift()();
  queue.shift()();
  queue.shift()();
  assert.equal(workspace.workspaceFolders[1].uri.authority, 'second');
  update(1, 0, { uri: { scheme: 'file', path: '/local' } });
  mount.clear();
  queue.shift()();
  assert.deepEqual(workspace.workspaceFolders.map(f => f.uri.path), ['/mine', '/local']);
  assert.equal(queue.length, 0);
});
