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
    const commands = await vscode.commands.getCommands();
    for (const command of ['workbench.action.terminal.newWithProfile', 'workbench.action.addRootFolder', 'workbench.action.saveWorkspaceAs']) {
      assert.ok(commands.includes(command), command);
    }
    const { installExplorer } = await import('../../extension/src/explorer.js');
    const { fixture, until } = await import('../fixture.js');
    const { host, admit, server } = await fixture({ after: fn => cleanup.push(fn) }, { startupTimeout: 15_000 });
    host.workspace.share([{ path: 'src/demo.js', data: Buffer.from('const greeting = "hello";') }]);
    const guest = await admit('Guest');
    const explorer = installExplorer(vscode, { subscriptions }, guest);
    const folders = () => vscode.workspace.workspaceFolders || [];
    const initial = folders().map(f => f.uri.toString());
    assert.ok(initial.length && vscode.workspace.workspaceFile, 'Run with the isolated .code-workspace fixture');
    await explorer.browse();
    await until(() => folders().length === initial.length + 1, 10000);
    const dir = vscode.Uri.joinPath(explorer.root, 'src');
    const uri = vscode.Uri.joinPath(dir, 'demo.js');
    assert.equal(vscode.workspace.getWorkspaceFolder(uri).name, 'VS Meet · Read only');
    assert.equal(uri.path, '/src/demo.js');
    assert.equal(vscode.workspace.fs.isWritableFileSystem(uri.scheme), false);
    assert.deepEqual(await vscode.workspace.fs.readDirectory(dir), [['demo.js', vscode.FileType.File]]);
    const doc = await vscode.workspace.openTextDocument(uri);
    assert.equal(doc.getText(), 'const greeting = "hello";');
    assert.equal((await vscode.workspace.fs.stat(uri)).permissions, vscode.FilePermission.Readonly);
    await assert.rejects(async () => vscode.workspace.fs.writeFile(uri, Buffer.from('no')));
    host.workspace.stop();
    await until(() => guest.state.workspace === null);
    explorer.sync(guest.state);
    await until(() => folders().length === initial.length);
    assert.deepEqual(folders().map(f => f.uri.toString()), initial);
    await assert.rejects(async () => vscode.workspace.fs.readFile(uri));
    host.workspace.share([{ path: 'src/live.js', data: Buffer.from('start') }], true);
    await until(() => guest.state.editable);
    explorer.sync(guest.state);
    await explorer.browse();
    await until(() => folders().length === initial.length + 1, 10000);
    const liveUri = vscode.Uri.joinPath(explorer.root, 'src', 'live.js');
    assert.equal(vscode.workspace.getWorkspaceFolder(liveUri).name, 'VS Meet · Live');
    assert.equal(liveUri.scheme, 'vsmeet-live');
    assert.equal(vscode.workspace.fs.isWritableFileSystem(liveUri.scheme), true);
    // Simulate an Explorer preview, followed by an edit before opening.
    await vscode.workspace.fs.readFile(liveUri);
    const original = await (await host.workspace.browse()).open(0);
    const remote = await (await guest.workspace.browse()).open(0);
    original.replace('start!');
    await until(() => remote.text === 'start!');
    const document = await vscode.workspace.openTextDocument(liveUri);
    assert.equal(document.getText(), 'start!');
    const editor = await vscode.window.showTextDocument(document);
    original.replace('start');
    await until(() => document.getText() === 'start');
    editor.selection = new vscode.Selection(0, 4, 0, 1);
    await until(() => original.cursors().some(c => c.anchor === 4 && c.active === 1));
    original.select(1, 3);
    await until(() => remote.cursors().some(c => c.name === 'Host' && c.active === 3));
    assert.equal(await guest.sendMessage('Checking the room'), 'sent');
    await until(() => host.messages[0]?.text === 'Checking the room');
    const edit = new vscode.WorkspaceEdit();
    edit.insert(liveUri, new vscode.Position(0, 5), ' guest');
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    await until(() => original.text === 'start guest');
    original.replace('123 start guest');
    original.replace('123 start guest 😀');
    await until(() => document.getText() === '123 start guest 😀');
    assert.equal(original.version, 5);
    assert.equal(await document.save(), true);
    assert.equal(original.version, 5);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(resolve(__dirname, 'package.json')));
    await until(() => original.cursors().length === 0);
    host.workspace.stop();
    await until(() => guest.state.workspace === null);
    explorer.sync(guest.state);
    await assert.rejects(async () => vscode.workspace.fs.readFile(liveUri));
    await until(() => folders().length === initial.length);
    assert.deepEqual(folders().map(f => f.uri.toString()), initial);
    const { installTerminal } = await import('../../extension/src/terminal.js');
    const watch = installTerminal(vscode, { subscriptions }, guest);
    const id = require('node:crypto').randomUUID();
    assert.ok(await host.terminal('share', { id, members: host.state.members.map(m => m.id) }));
    await until(() => guest.state.terminal === id);
    watch.watch();
    const viewer = () => vscode.window.terminals.find(t => t.name === 'VS Meet · Read only');
    await until(viewer, 8000);
    assert.ok(await host.terminal('output', { id, text: 'Synthetic build passed\n' }));
    assert.ok(await host.terminal('share', { stop: id }));
    await until(() => guest.state.terminal === null);
    watch.sync(guest.state);
    await until(() => !viewer(), 8000);
    let shellCheck = 'shell integration unavailable';
    const gitBash = process.platform === 'win32' &&
      require('node:path').join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe');
    const shell = vscode.window.createTerminal({
      name: 'VS Meet isolated output test', isTransient: true,
      ...(gitBash && require('node:fs').existsSync(gitBash) ? { shellPath: gitBash } : {}),
    });
    subscriptions.push(shell);
    report('Waiting for shell integration');
    shell.show();
    for (let i = 0; i < 150 && !shell.shellIntegration; i++) await new Promise(r => setTimeout(r, 100));
    if (shell.shellIntegration) {
      // The test chooses only its own temporary terminal. No prior output is read.
      const sender = installTerminal({
        workspace: { isTrusted: vscode.workspace.isTrusted },
        window: {
          terminals: [shell],
          onDidStartTerminalShellExecution: vscode.window.onDidStartTerminalShellExecution,
          onDidCloseTerminal: vscode.window.onDidCloseTerminal,
          showQuickPick: async items => items[0],
          showWarningMessage: async (message, options, action) => {
            if (!action) throw new Error(message);
            return action;
          },
        },
      }, { subscriptions }, host);
      let sawMarker = false;
      subscriptions.push(guest.onOutput(({ text }) => { if (text.includes('vsmeet_shell_ok')) sawMarker = true; }));
      await sender.share();
      await until(() => guest.state.terminal);
      shell.shellIntegration.executeCommand('echo vsmeet_shell_ok');
      await until(() => sawMarker, 12000);
      sender.stop();
      await until(() => guest.state.terminal === null);
      shellCheck = 'integrated shell output delivered';
    }
    shell.dispose();
    host.workspace.share([{ path: 'draft.js', data: Buffer.from('before') }], true);
    await until(() => host.state.editable);
    const draft = await (await host.workspace.browse()).open(0);
    draft.replace('after interruption');
    await server.close();
    await until(() => host.state.draftCount === 1);
    const { reviewDrafts } = await import('../../extension/src/recovery.js');
    // Select the synthetic file without prompting. VS Code opens the actual editor.
    await reviewDrafts({
      workspace: vscode.workspace,
      window: { showQuickPick: items => items, showTextDocument: vscode.window.showTextDocument },
    }, host);
    const recovered = vscode.window.activeTextEditor.document;
    assert.equal(recovered.isUntitled, true);
    assert.equal(recovered.getText(), 'after interruption');
    assert.equal(recovered.languageId, 'plaintext');
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    const passed = 'Passed: ' + shellCheck + ', prefetch before editing, native workspace add/remove, read-only terminal, live edits, guest selection, host cursor, chat, private tab cleanup, save, revocation and untitled draft recovery.';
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
