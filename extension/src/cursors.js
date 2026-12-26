const palette = [
  ['#59c3ff', '#006eac'], ['#ffaf56', '#a04b00'],
  ['#c7a1ff', '#7143b8'], ['#50d6aa', '#00775b'],
];

function styles(vscode, context, [dark, light]) {
  const create = options => {
    const decoration = vscode.window.createTextEditorDecorationType(options);
    context.subscriptions.push(decoration);
    return decoration;
  };
  const caret = color => ({ before: {
    contentText: '\u200b', width: '2px', backgroundColor: color,
    margin: '0 -2px 0 0',
  } });
  return {
    caret: create({ dark: caret(dark), light: caret(light) }),
    selection: create({ dark: { backgroundColor: dark + '38' }, light: { backgroundColor: light + '30' } }),
    label: create({ dark: { after: { color: dark } }, light: { after: { color: light } } }),
  };
}

// Live offsets use LF and UTF-16, even when a VS Code buffer displays CRLF.
function position(vscode, text, offset) {
  const lines = text.slice(0, offset).split('\n');
  return new vscode.Position(lines.length - 1, lines.at(-1).length);
}

export function bindCursors(vscode, context, find) {
  const { window } = vscode;
  const colors = palette.map(pair => styles(vscode, context, pair));
  const drawn = new Map();
  let timer;
  let publishing;

  function clear(editor, color) {
    for (const style of Object.values(colors[color])) editor.setDecorations(style, []);
  }

  function render(editor, binding) {
    const previous = drawn.get(editor) || new Set();
    const next = new Set();
    if (binding?.doc.active && !binding.failed && !binding.incoming.length &&
        binding.editor === editor.document) {
      const text = binding.doc.text;
      for (const { color, name, anchor, active } of binding.doc.cursors()) {
        const style = colors[color];
        if (!style) continue;
        const head = position(vscode, text, active);
        const tail = position(vscode, text, anchor);
        const end = editor.document.lineAt(head.line).range.end;
        editor.setDecorations(style.caret, [new vscode.Range(head, head)]);
        editor.setDecorations(style.selection, active === anchor ? [] : [new vscode.Range(head, tail)]);
        editor.setDecorations(style.label, [{
          range: new vscode.Range(end, end),
          renderOptions: { after: { contentText: '  ● ' + name, fontStyle: 'italic' } },
        }]);
        next.add(color);
      }
    }
    for (const color of previous) if (!next.has(color)) clear(editor, color);
    if (next.size) drawn.set(editor, next);
    else drawn.delete(editor);
  }

  function update() {
    timer = undefined;
    const editor = window.activeTextEditor;
    const binding = editor && find(editor.document.uri);
    const doc = binding?.doc;
    if (publishing && (publishing !== doc || binding.failed || !doc.active)) {
      publishing.clearSelection();
      publishing = undefined;
    }
    if (doc?.active && !binding.failed && !binding.incoming.length && !doc.pending &&
        binding.editor === editor.document) {
      const offset = point => editor.document.offsetAt(point) -
        (editor.document.eol === vscode.EndOfLine.CRLF ? point.line : 0);
      const { anchor, active } = editor.selection;
      if (doc.select(offset(anchor), offset(active))) publishing = doc;
    }
    for (const visible of window.visibleTextEditors) render(visible, find(visible.document.uri));
    for (const old of drawn.keys()) if (!window.visibleTextEditors.includes(old)) drawn.delete(old);
  }

  // Coalesce cursor motion and document change events, preserving the last position.
  function schedule() {
    timer ??= setTimeout(update, 55);
  }

  function reset() {
    clearTimeout(timer);
    timer = undefined;
    publishing?.clearSelection();
    publishing = undefined;
    for (const editor of window.visibleTextEditors) if (drawn.has(editor)) render(editor);
    drawn.clear();
  }

  context.subscriptions.push(
    window.onDidChangeActiveTextEditor(schedule),
    window.onDidChangeVisibleTextEditors(schedule),
    window.onDidChangeTextEditorSelection(event => {
      if (find(event.textEditor.document.uri)) schedule();
    }),
    { dispose: reset },
  );
  return { schedule, reset };
}
