const assert = require('node:assert/strict');
const vscode = require('vscode');
const { mkdirSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

// Run with --extensionTestsPath in a clean VS Code profile. The relay and
// clients are on loopback, and all document contents are synthetic.
exports.run = async function run() {
  console.log('Starting VS Meet Explorer check');
  const directory = resolve(__dirname, '../../.vscode-test');
  mkdirSync(directory, { recursive: true });
  const report = message => writeFileSync(resolve(directory, 'workspace-result.txt'), message);
  report('Starting VS Meet Explorer check');
  const cleanup = [];
  const subscriptions = [];
  try {
    const { installExplorer } = await import('../../extension/src/explorer.js');
    const { fixture, until } = await import('../fixture.js');
    const { host, admit } = await fixture({ after: fn => cleanup.push(fn) }, { startupTimeout: 15_000 });
    host.workspace.share([{ path: 'src/demo.js', data: Buffer.from('const greeting = "hello";') }]);
    const guest = await admit('Guest');
    const explorer = installExplorer(vscode, { subscriptions }, guest);
    const { tree } = explorer;
    await explorer.browse();
    const [dir] = tree.getChildren();
    const [child] = tree.getChildren(dir);
    const uri = tree.getTreeItem(child).resourceUri;
    assert.equal(uri.path, '/src/demo.js');
    assert.equal(vscode.workspace.fs.isWritableFileSystem(uri.scheme), false);
    assert.deepEqual(await vscode.workspace.fs.readDirectory(dir.uri), [['demo.js', vscode.FileType.File]]);
    const doc = await vscode.workspace.openTextDocument(uri);
    assert.equal(doc.getText(), 'const greeting = "hello";');
    assert.equal((await vscode.workspace.fs.stat(uri)).permissions, vscode.FilePermission.Readonly);
    await assert.rejects(async () => vscode.workspace.fs.writeFile(uri, Buffer.from('no')));
    host.workspace.stop();
    await until(() => guest.state.workspace === null);
    explorer.sync(guest.state);
    assert.equal(tree.getChildren().length, 0);
    await assert.rejects(async () => vscode.workspace.fs.readFile(uri));
    host.workspace.share([{ path: 'src/live.js', data: Buffer.from('start') }], true);
    await until(() => guest.state.editable);
    explorer.sync(guest.state);
    await explorer.browse();
    const liveUri = tree.getChildren(tree.getChildren()[0])[0].uri;
    assert.equal(liveUri.scheme, 'vsmeet-live');
    assert.equal(vscode.workspace.fs.isWritableFileSystem(liveUri.scheme), true);
    const document = await vscode.workspace.openTextDocument(liveUri);
    await vscode.window.showTextDocument(document);
    const original = await (await host.workspace.browse()).open(0);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(liveUri, new vscode.Position(0, 5), ' guest');
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    await until(() => original.text === 'start guest');
    original.replace('123 start guest');
    original.replace('123 start guest 😀');
    await until(() => document.getText() === '123 start guest 😀');
    assert.equal(original.version, 3);
    assert.equal(await document.save(), true);
    assert.equal(original.version, 3);
    host.workspace.stop();
    await until(() => guest.state.workspace === null);
    explorer.sync(guest.state);
    await assert.rejects(async () => vscode.workspace.fs.readFile(liveUri));
    const passed = 'Passed: read-only Explorer, guest typing, host edits, no echo, virtual save and revocation.';
    report(passed);
    console.log(passed);
  } catch (error) {
    report(String(error.stack));
    console.error('Workspace check failed', error);
    throw error;
  } finally {
    for (const item of subscriptions.reverse()) item.dispose();
    for (const release of cleanup.reverse()) await release();
  }
};
