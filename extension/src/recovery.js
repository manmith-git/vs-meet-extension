export async function reviewDrafts(vscode, connection) {
  const drafts = connection.drafts;
  if (!drafts.length || connection.state.phase !== 'idle') return;
  const chosen = await vscode.window.showQuickPick(drafts.map(draft => ({
    label: draft.path.replaceAll('$(', '\\$('), draft,
  })), {
    title: 'Recover unsaved shared files', canPickMany: true,
    placeHolder: 'Open selected drafts as untitled copies. Use Save As to keep them.',
  });
  for (const { draft } of chosen || []) {
    if (!connection.drafts.includes(draft)) return;
    try {
      const document = await vscode.workspace.openTextDocument({ language: 'plaintext', content: draft.text });
      await vscode.window.showTextDocument(document, { preview: false });
    } catch {
      return vscode.window.showErrorMessage('Could not open the draft. Your recovery copies are still available.');
    }
  }
}

export async function readyToEnter(vscode, connection) {
  const current = connection.state;
  if (current.phase !== 'idle') return false;
  if (!current.draftCount) return true;
  const answer = await vscode.window.showWarningMessage('Clear the recovery copies and continue?', {
    modal: true,
    detail: 'Cancel to review unsaved drafts first. Any untitled copies you opened will stay open.',
  }, 'Clear and continue');
  if (answer !== 'Clear and continue' || connection.state !== current) return false;
  connection.clearDrafts();
  return true;
}
