import { randomUUID } from 'node:crypto';
import { previewFolder } from './snapshot.js';
import { bindLiveEditor, liveScheme } from './liveEditor.js';
import { workspaceMount } from './folders.js';
import { serverLabel } from './connection.js';

const scheme = 'vsmeet';

// One virtual filesystem per extension host. A fresh authority prevents stale
// editor URIs from resolving to a file in a later room.
export function installExplorer(vscode, context, connection) {
  const denied = () => { throw vscode.FileSystemError.NoPermissions('VS Meet snapshots are read-only.'); };
  const changed = new vscode.EventEmitter();
  const folders = workspaceMount(vscode, context);
  const nodes = new Map();
  const live = bindLiveEditor(vscode, context);
  let current;
  let busy = false;

  function clear() {
    live.clear();
    void vscode.commands.executeCommand('setContext', 'vsMeet.editHost', false);
    const deleted = [...nodes.values()].map(({ uri }) => ({ type: vscode.FileChangeType.Deleted, uri }));
    nodes.clear();
    current = undefined;
    changed.fire(deleted);
    folders.clear();
  }

  function mount(source) {
    const authority = randomUUID();
    const time = Date.now();
    const create = (path, type, size, index) => {
      const uri = vscode.Uri.from({ scheme: source.editable ? liveScheme : scheme, authority, path });
      const stat = { type, size, mtime: time, ctime: time };
      if (!source.editable) stat.permissions = vscode.FilePermission.Readonly;
      const node = { uri, stat, index, name: path.split('/').at(-1), children: [] };
      nodes.set(path, node);
      return node;
    };
    const root = create('/', vscode.FileType.Directory, 0);
    source.files.forEach(({ path, size }, index) => {
      let parent = root;
      const parts = path.split('/');
      let full = '';
      for (const part of parts) {
        full += '/' + part;
        if (!nodes.has(full)) {
          const child = full === '/' + path
            ? create(full, vscode.FileType.File, size, index)
            : create(full, vscode.FileType.Directory, 0);
          parent.children.push(child);
        }
        parent = nodes.get(full);
      }
    });
    for (const node of nodes.values()) {
      node.children.sort((a, b) => b.stat.type - a.stat.type || a.name.localeCompare(b.name));
    }
    current = { source, authority };
  }

  function lookup(uri) {
    const node = nodes.get(uri.path);
    if (!node || uri.scheme !== node.uri.scheme || uri.authority !== current?.authority ||
        uri.query || uri.fragment) throw vscode.FileSystemError.FileNotFound(uri);
    return node;
  }

  const provider = {
    onDidChangeFile: changed.event,
    watch: () => new vscode.Disposable(() => {}),
    stat: uri => lookup(uri).stat,
    readDirectory(uri) {
      const node = lookup(uri);
      if (node.stat.type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(uri);
      return node.children.map(child => [child.name, child.stat.type]);
    },
    async readFile(uri) {
      const { index } = lookup(uri);
      if (index === undefined) throw vscode.FileSystemError.FileIsADirectory(uri);
      const session = current;
      try {
        if (session.source.editable) {
          const doc = await session.source.open(index);
          if (session !== current || !doc.active) throw new Error('Sharing ended');
          return live.read(uri, doc);
        }
        const bytes = await session.source.read(index);
        if (session === current) return bytes;
      } catch { /* Do not expose transport errors or host paths. */ }
      throw vscode.FileSystemError.Unavailable('Shared file unavailable. Check the room and retry.');
    },
    writeFile: denied, rename: denied, delete: denied, createDirectory: denied, copy: denied,
  };

  context.subscriptions.push(changed,
    vscode.workspace.registerFileSystemProvider(scheme, provider, { isReadonly: true, isCaseSensitive: true }),
    vscode.workspace.registerFileSystemProvider(liveScheme, {
      ...provider,
      writeFile(uri, bytes) {
        const node = lookup(uri);
        if (node.index === undefined || uri.scheme !== liveScheme) return denied();
        live.write(uri, bytes);
        node.stat.size = bytes.length;
        node.stat.mtime = Date.now();
      },
    }, { isCaseSensitive: true }));

  return {
    get root() { return nodes.get('/')?.uri; },
    save: live.save,
    sync(state) {
      if (current && (state.phase !== 'active' || current.source.id !== state.workspace)) clear();
    },
    async browse(pick = false) {
      const session = connection.workspace;
      if (!session || busy) return;
      busy = true;
      try {
        if (!current) {
          const source = await session.browse();
          if (connection.workspace !== session || source.id !== connection.state.workspace) return;
          mount(source);
        }
        const active = current;
        await vscode.commands.executeCommand('setContext', 'vsMeet.editHost',
          Boolean(current?.source.editable && connection.state.host === connection.state.self));
        if (!active || current !== active) return;
        if (!pick && folders.attach(nodes.get('/').uri, active.source.editable)) {
          await vscode.commands.executeCommand('workbench.view.explorer');
          return;
        }
        // A single-folder or empty window cannot safely switch workspace
        // type mid-call. Keep the session and open the file in this editor.
        const choices = active.source.files.map(({ path }) => ({
          label: path.replaceAll('$(', '\\$('), uri: nodes.get('/' + path).uri,
        }));
        const file = await vscode.window.showQuickPick(choices, {
          title: 'Open a shared file in this window', matchOnDescription: true,
          placeHolder: 'Choose a file from the host’s selection',
        });
        if (file && current === active) await vscode.commands.executeCommand('vscode.open', file.uri);
      } catch {
        vscode.window.showErrorMessage('Could not open shared files. Check the room and try again.');
      } finally { busy = false; }
    },
    async share(editable = false) {
      const session = connection.workspace;
      const { self, host, origin, workspace } = connection.state;
      if (busy || !session || !self || self !== host || workspace !== null) return;
      busy = true;
      try {
        const [folder] = await vscode.window.showOpenDialog({
          canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
          openLabel: 'Preview for VS Meet', title: 'Choose one local project folder',
        }) || [];
        if (!folder || session !== connection.workspace) return;
        if (folder.scheme !== 'file' || folder.authority) {
          return vscode.window.showWarningMessage('Choose a folder on this computer.');
        }
        const files = await vscode.window.withProgress({
          location: vscode.ProgressLocation.Window, title: 'Checking shareable files…',
        }, () => previewFolder(folder.fsPath));
        if (session !== connection.workspace) return;
        if (!files.length) return vscode.window.showInformationMessage('No eligible text files in this folder.');
        const choices = files.map(file => ({
          label: file.path.replaceAll('$(', '\\$('), description: file.data.length + ' bytes', file,
        }));
        const selected = await vscode.window.showQuickPick(choices, {
          canPickMany: true, title: editable ? 'VS Meet · Live files up to 16 KiB' : 'VS Meet · Choose read-only files',
          placeHolder: 'Select only files safe to share. Check their contents for secrets first.',
        });
        if (!selected?.length || session !== connection.workspace) return;
        const action = editable ? 'Allow live editing' : 'Share snapshot';
        const answer = await vscode.window.showWarningMessage(
          'Share ' + selected.length + ' files ' + (editable ? 'for editing' : 'read-only') + ' with this room?', {
            modal: true,
            detail: (editable ? 'All current and future admitted guests can edit these files in memory. ' +
              'Only you can save to disk. Unsaved changes disappear when sharing ends. ' :
              'All current and future admitted guests can read and copy the selected snapshot. ') +
              serverLabel(origin) + ' can read requested files. Stopping cannot recall copies.',
          }, action);
        if (answer === action && session === connection.workspace) {
          session.share(selected.map(choice => choice.file), editable);
          if (editable) vscode.window.showInformationMessage(
            'Open the shared copy to edit. Use VS Meet: Save Shared File to Disk to save reviewed changes.');
        }
      } catch (error) {
        if (error.message === 'Unsupported live file') {
          return vscode.window.showWarningMessage('Choose files up to 16 KiB for editing or share a read-only snapshot.');
        }
        const message = error.message === 'Folder too large'
          ? 'Choose a smaller folder or exclude more files. Preview supports 120 files and 2 MiB.'
          : 'Could not preview this folder. Check read access and the rules in .vsmeetignore.';
        vscode.window.showErrorMessage(message);
      } finally { busy = false; }
    },
  };
}
