import assert from 'node:assert/strict';
import test from 'node:test';
import { bindCursors } from '../extension/src/cursors.js';
import { until } from './fixture.js';

test('native cursor decorations map CRLF and UTF-16 offsets and clear on revocation', async t => {
  class Position {
    constructor(line, character) { Object.assign(this, { line, character }); }
  }
  class Range {
    constructor(start, end) { Object.assign(this, { start, end }); }
  }
  const decorations = new Map();
  const end = new Position(1, 3);
  const editor = {
    document: {
      uri: 'shared', eol: 2,
      offsetAt: p => (p.line ? 3 : 0) + p.character,
      lineAt: line => {
        assert.equal(line, 1);
        return { range: { end } };
      },
    },
    selection: { anchor: end, active: new Position(1, 2) },
    setDecorations: (style, values) => decorations.set(style, values),
  };
  const window = {
    activeTextEditor: editor, visibleTextEditors: [editor],
    createTextEditorDecorationType: style => style,
    onDidChangeActiveTextEditor() {},
    onDidChangeVisibleTextEditors() {},
    onDidChangeTextEditorSelection() {},
  };
  let sent;
  let cleared = false;
  const doc = {
    active: true, text: 'a\n😀b',
    cursors: () => [{ name: 'Guest', color: 2, anchor: 2, active: 4 }],
    select(anchor, active) { sent = [anchor, active]; return true; },
    clearSelection() { cleared = true; },
  };
  const binding = { doc, incoming: [], editor: editor.document };
  const api = { window, EndOfLine: { CRLF: 2 }, Position, Range };
  const cursors = bindCursors(api, { subscriptions: [] }, uri => uri === 'shared' && binding);
  t.after(cursors.reset);
  cursors.schedule();
  await until(() => decorations.size === 3);
  assert.deepEqual(sent, [5, 4]);
  const [[caret, [marker]], [, [highlight]], [, [label]]] = [...decorations];
  assert.equal(caret.light.before.width, '2px');
  assert.ok(caret.dark.before.backgroundColor);
  assert.deepEqual(marker, new Range(editor.selection.active, editor.selection.active));
  assert.deepEqual(highlight.end, new Position(1, 0));
  assert.deepEqual(label.range, new Range(end, end));
  assert.match(label.renderOptions.after.contentText, /Guest$/);
  doc.active = false;
  cursors.schedule();
  await until(() => cleared);
  assert.ok([...decorations.values()].every(values => values.length === 0));
});
