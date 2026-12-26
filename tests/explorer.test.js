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
    TreeItem: class {}, TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
    ThemeIcon: { File: {}, Folder: {} },
    workspace: {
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
      registerTreeDataProvider(id, tree) { api.tree = tree; },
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
  assert.equal(api.lastCommand, 'vsMeet.files.focus');
  const [dir] = api.tree.getChildren();
  assert.deepEqual(api.fs.readDirectory(dir.uri), [['main.js', 1]]);
  const [file] = api.tree.getChildren(dir);
  const item = api.tree.getTreeItem(file);
  const uri = item.resourceUri;
  assert.equal(item.command.command, 'vscode.open');
  assert.equal(api.fs.stat(uri).permissions, 1);
  assert.equal((await api.fs.readFile(uri)).toString(), 'const a = 1;');
  for (const method of ['writeFile', 'delete', 'rename', 'copy', 'createDirectory']) {
    assert.throws(() => api.fs[method](uri), /Denied/);
  }
  await assert.rejects(api.fs.readFile({ ...uri, path: '/.env' }), /Missing/);
  host.workspace.stop();
  await until(() => guest.state.workspace === null);
  explorer.sync(guest.state);
  assert.deepEqual(api.tree.getChildren(), []);
  host.workspace.share(files);
  await until(() => guest.state.workspace);
  await explorer.browse();
  await assert.rejects(api.fs.readFile(uri), /Missing/);
});
