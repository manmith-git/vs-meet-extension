// A change to the first root can restart the extension host and end the room.
// Only append to a workspace that already has a stable first folder.
export function workspaceMode(workspace) {
  if (!workspace.workspaceFolders?.length) return 'empty';
  return workspace.workspaceFile ? 'ready' : 'single';
}

export function workspaceMount(vscode, context) {
  const { workspace, window } = vscode;
  let desired;
  let pending;
  const same = (a, b) => a && b && a.scheme === b.scheme &&
    a.authority === b.authority && a.path === b.path && !a.query && !a.fragment;
  const owned = new Map();

  function reconcile() {
    if (pending) return;
    const folders = workspace.workspaceFolders || [];
    for (const [id, uri] of owned) {
      if (same(uri, desired?.uri)) continue;
      const index = folders.findIndex(f => same(f.uri, uri));
      if (index < 0) { owned.delete(id); continue; }
      if (index === 0) {
        window.showWarningMessage('The first folder is now an expired VS Meet share. Remove it from the workspace manually.');
        owned.delete(id);
        continue;
      }
      return update(uri, index, 1);
    }
    if (!desired || folders.some(f => same(f.uri, desired.uri))) return;
    if (workspaceMode(workspace) !== 'ready') return;
    owned.set(desired.uri.authority, desired.uri);
    update(desired.uri, folders.length, 0, desired);
  }

  // VS Code applies updates asynchronously. A stop or replacement can arrive
  // while the add is in flight. Reconcile again only after its matching event.
  function update(uri, index, remove, folder) {
    pending = { uri, remove };
    try {
      if (workspace.updateWorkspaceFolders(index, remove, ...(folder ? [folder] : []))) return;
    } catch { /* Surface a failed workspace change below. */ }
    pending = undefined;
    owned.delete(uri.authority);
    if (folder) desired = undefined;
    window.showWarningMessage(folder ? 'Could not add the shared folder. Choose a shared file instead.' :
      'Access has ended. Remove the unavailable VS Meet folder from the workspace.');
    reconcile();
  }

  context.subscriptions.push(workspace.onDidChangeWorkspaceFolders(event => {
    if (pending && (pending.remove ? event.removed : event.added).some(f => same(f.uri, pending.uri))) {
      pending = undefined;
      reconcile();
    } else if (desired && event.removed.some(f => same(f.uri, desired.uri))) {
      owned.delete(desired.uri.authority);
      desired = undefined;
    }
  }));
  return {
    attach(uri, editable) {
      if (workspaceMode(workspace) !== 'ready') return false;
      desired = { uri, name: editable ? 'VS Meet · Live' : 'VS Meet · Read only' };
      reconcile();
      return Boolean(desired);
    },
    clear() { desired = undefined; reconcile(); },
  };
}
