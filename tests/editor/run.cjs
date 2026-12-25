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
    const { host, admit } = await fixture({ after: fn => cleanup.push(fn) });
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
    const passed = 'Passed: Explorer tree, real VS Code document, denied write, revoked read.';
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
