import { apply, difference, transform } from '../../shared/edit.js';
import { bindCursors } from './cursors.js';

export const liveScheme = 'vsmeet-live';
const normalize = text => text.replace(/\r\n?/g, '\n');

// VS Code offsets refer to the document before the event. Retain untouched
// spans between cursors so edits in another user's selection survive.
function localOperation(before, after, changes) {
  let offset = 0;
  const parts = [];
  for (const change of [...changes].sort((a, b) => a.rangeOffset - b.rangeOffset)) {
    if (change.rangeOffset < offset) return difference(normalize(before), after);
    const keep = before.slice(offset, change.rangeOffset);
    offset = change.rangeOffset + change.rangeLength;
    const removed = before.slice(change.rangeOffset, offset);
    parts.push(normalize(keep).length, -normalize(removed).length, normalize(change.text));
  }
  parts.push(normalize(before.slice(offset)).length);
  const operation = parts.filter(Boolean);
  return apply(normalize(before), operation) === after ? operation : difference(normalize(before), after);
}

export function bindLiveEditor(vscode, context) {
  const bindings = new Map();
  const find = uri => uri?.scheme === liveScheme ? bindings.get(uri.toString()) : undefined;
  const cursors = bindCursors(vscode, context, find);
  const synced = binding => binding && binding.doc.active && !binding.failed && !binding.doc.failed &&
    !binding.incoming.length && !binding.doc.pending;

  function warn(binding) {
    if (binding.failed) return;
    binding.failed = true;
    cursors.schedule();
    vscode.window.showErrorMessage('Live editing paused. Copy unsynced text before leaving and rejoining. ' +
      'Check the connection and the 16 KiB live file limit.');
  }

  async function flush(binding) {
    if (!binding.editor || binding.busy || binding.failed || !binding.doc.active) return;
    binding.busy = true;
    try {
      while (binding.incoming.length && binding.editor && binding.doc.active && !binding.failed) {
        const editor = binding.editor;
        const before = normalize(binding.visible);
        const expected = apply(before, binding.incoming[0]);
        if (before === expected) {
          binding.incoming.shift();
          continue;
        }
        // Apply just the changed range. Track the expected echo instead of
        // ignoring unrelated keystrokes while VS Code applies the edit.
        const delta = difference(before, expected);
        const start = typeof delta[0] === 'number' && delta[0] > 0 ? delta[0] : 0;
        const length = -(delta.find(value => typeof value === 'number' && value < 0) || 0);
        const replacement = delta.find(value => typeof value === 'string') || '';
        const position = offset => {
          const lines = before.slice(0, offset).split('\n');
          return new vscode.Position(lines.length - 1, lines.at(-1).length);
        };
        const edit = new vscode.WorkspaceEdit();
        edit.replace(editor.uri, new vscode.Range(position(start), position(start + length)), replacement);
        binding.expected = expected;
        const version = editor.version;
        const ok = await vscode.workspace.applyEdit(edit);
        if (!binding.editor || !binding.doc.active) return;
        if (binding.expected !== undefined && (ok || version === editor.version)) {
          throw new Error('Remote change could not be confirmed');
        }
        binding.expected = undefined;
      }
    } catch { warn(binding); }
    finally {
      binding.busy = false;
      cursors.schedule();
    }
  }

  function attach(editor) {
    const binding = find(editor.uri);
    if (!binding || binding.editor) return;
    binding.editor = editor;
    binding.visible = editor.getText();
    if (normalize(binding.visible) !== binding.initial) return warn(binding);
    void flush(binding);
  }

  function detach(uri) {
    const binding = find(uri);
    binding?.unsubscribe();
    bindings.delete(uri.toString());
    cursors.schedule();
  }

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(attach),
    vscode.workspace.onDidCloseTextDocument(editor => {
      if (find(editor.uri)?.editor === editor) detach(editor.uri);
    }),
    vscode.workspace.onDidChangeTextDocument(event => {
      const binding = find(event.document.uri);
      if (!binding || binding.failed || !event.contentChanges.length || !binding.doc.active) return;
      const before = binding.visible;
      binding.visible = event.document.getText();
      const next = normalize(binding.visible);
      if (next === binding.expected) {
        binding.expected = undefined;
        binding.incoming.shift();
        return;
      }
      try {
        let operation = localOperation(before, next, event.contentChanges);
        for (let i = 0; i < binding.incoming.length; i++) {
          [binding.incoming[i], operation] = transform(binding.incoming[i], operation);
        }
        binding.doc.change(operation);
      } catch { warn(binding); }
    }),
  );

  return {
    clear() {
      cursors.reset();
      for (const binding of bindings.values()) binding.unsubscribe();
      bindings.clear();
    },
    read(uri, doc) {
      if (doc.failed) throw vscode.FileSystemError.Unavailable(uri);
      // Explorer and language tools may prefetch a file before a text editor
      // opens. A subsequent read must start from the current revision, not
      // replay operations that are already in the returned bytes.
      const previous = find(uri);
      if (previous && !previous.editor) detach(uri);
      if (!find(uri)) {
        const binding = { doc, initial: doc.text, incoming: [] };
        const unwatch = doc.onPresence(cursors.schedule);
        const unsubscribe = doc.listen(operation => {
          if (!operation) return warn(binding);
          binding.incoming.push(operation);
          void flush(binding);
        });
        binding.unsubscribe = () => { unwatch(); unsubscribe(); };
        bindings.set(uri.toString(), binding);
      }
      return Buffer.from(doc.text);
    },
    // Ctrl+S / auto-save can acknowledge the virtual buffer only. No incoming
    // change or virtual file operation can authorize a write on the host.
    write(uri, bytes) {
      const binding = find(uri);
      if (!synced(binding) || normalize(Buffer.from(bytes).toString()) !== binding.doc.text) {
        throw vscode.FileSystemError.Unavailable('Wait for synchronization before saving the virtual buffer.');
      }
    },
    async save() {
      const editor = vscode.window.activeTextEditor?.document;
      const binding = find(editor?.uri);
      if (!synced(binding) || !binding.doc.path) {
        return vscode.window.showWarningMessage('Open a synchronized shared file as the host first.');
      }
      const { doc } = binding;
      const version = doc.version;
      const answer = await vscode.window.showWarningMessage('Save this shared revision to disk?', {
        modal: true, detail: doc.path + '\nReview guest changes before saving. Newer edits require another review.',
      }, 'Save to disk');
      if (answer !== 'Save to disk') return;
      try {
        const saved = await doc.save(version, () => synced(binding) && binding === find(editor.uri) &&
          normalize(editor.getText()) === doc.text && !vscode.workspace.textDocuments.some(item =>
            item.uri.scheme === 'file' && item.isDirty &&
            item.uri.fsPath.toLowerCase() === doc.path.toLowerCase()));
        vscode.window.showInformationMessage(saved ? 'Shared revision saved to disk.' : 'Already saved.');
      } catch {
        vscode.window.showErrorMessage('Save stopped. Check for new edits, unsaved local changes or a changed disk file.');
      }
    },
  };
}
