import { randomUUID } from 'node:crypto';
import { previewFolder } from './snapshot.js';
import { bindLiveEditor, liveScheme } from './liveEditor.js';

const scheme = 'vsmeet';
const contextKey = 'vsMeet.browsing';

// One virtual filesystem per extension host. A fresh authority prevents stale
// editor URIs from resolving to a file in a later room.
export function installExplorer(vscode, context, connection) {
  const denied = () => { throw vscode.FileSystemError.NoPermissions('VS Meet snapshots are read-only.'); };
  const changed = new vscode.EventEmitter();
  const refreshed = new vscode.EventEmitter();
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
    refreshed.fire();
    void vscode.commands.executeCommand('setContext', contextKey, false);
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
    refreshed.fire();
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

  const tree = {
    onDidChangeTreeData: refreshed.event,
    getChildren: item => (item || nodes.get('/'))?.children || [],
    getTreeItem(node) {
      const folder = node.stat.type === vscode.FileType.Directory;
      const item = new vscode.TreeItem(node.name, folder
        ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
      item.resourceUri = node.uri;
      item.iconPath = folder ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
      if (!folder) item.command = { command: 'vscode.open', title: 'Open read-only file', arguments: [node.uri] };
      return item;
    },
  };
  context.subscriptions.push(changed, refreshed,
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
    }, { isCaseSensitive: true }),
    vscode.window.registerTreeDataProvider('vsMeet.files', tree));

  return {
    tree,
    save: live.save,
    sync(state) {
      if (current && (state.phase !== 'active' || current.source.id !== state.workspace)) clear();
    },
    async browse() {
      const session = connection.workspace;
      if (!session || busy) return;
      busy = true;
      try {
        if (!current) {
          const source = await session.browse();
          if (connection.workspace !== session || source.id !== connection.state.workspace) return;
          mount(source);
        }
        await vscode.commands.executeCommand('setContext', contextKey, true);
        await vscode.commands.executeCommand('setContext', 'vsMeet.editHost',
          Boolean(current?.source.editable && connection.state.host === connection.state.self));
        if (current) await vscode.commands.executeCommand('vsMeet.files.focus');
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
              'The server at ' + origin + ' can read requested files. Stopping cannot recall copies.',
          }, action);
        if (answer === action && session === connection.workspace) {
          session.share(selected.map(choice => choice.file), editable);
          if (editable) vscode.window.showInformationMessage(
            'Open in Explorer to edit. Use VS Meet: Save Shared File to Disk to save reviewed changes.');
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
