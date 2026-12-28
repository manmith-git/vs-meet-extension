import { randomUUID } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import { FRAME, validOutput } from '../../shared/terminal.js';

export function plainOutput(chunk) {
  return stripVTControlCharacters(chunk).replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu, '').toWellFormed();
}

// One bounded queue for the chosen shell. Never let a slow relay accumulate
// unlimited output or continue sending a previous command after revocation.
export function installTerminal(vscode, context, connection) {
  const { window, workspace } = vscode;
  let source, viewer, choosing = false;
  const warn = message => window.showWarningMessage(message);

  function stop() {
    const id = source?.id || connection.state.terminal;
    if (source) clearTimeout(source.timer);
    source = undefined;
    if (id && connection.state.self === connection.state.host) {
      void connection.terminal('share', { stop: id });
    }
  }

  function closeViewer() {
    const old = viewer;
    viewer = undefined;
    old?.terminal.dispose();
    old?.write.dispose();
  }

  function sync(state) {
    if (viewer && viewer.id !== state.terminal) closeViewer();
    if (source && (source.self !== state.self || state.terminal !== source.id ||
        state.members.length !== source.members.length || !state.members.every(m => source.members.includes(m.id)))) {
      clearTimeout(source.timer);
      source = undefined;
      if (state.phase === 'active') window.showInformationMessage('Terminal sharing stopped. Check the room before sharing again.');
    }
  }

  async function flush(stream) {
    if (stream !== source) return;
    const text = stream.queue.slice(0, FRAME);
    const piece = text.isWellFormed() ? text : text.slice(0, -1);
    stream.queue = stream.queue.slice(piece.length);
    const ok = await connection.terminal('output', { id: stream.id, text: piece });
    if (source !== stream) return;
    if (!ok) {
      stop();
      return warn('Terminal sharing stopped because delivery could not be confirmed.');
    }
    stream.timer = stream.queue ? setTimeout(() => flush(stream), 60) : undefined;
  }

  async function capture({ terminal, execution }) {
    const stream = source;
    if (!stream || stream.terminal !== terminal || connection.state.terminal !== stream.id) return;
    try {
      for await (const chunk of execution.read()) {
        if (source !== stream) break;
        if (chunk.length > 65536) throw new Error('Overflow');
        stream.queue += plainOutput(chunk);
        if (stream.queue.length > 65536) throw new Error('Overflow');
        if (stream.queue && !stream.timer) stream.timer = setTimeout(() => flush(stream), 60);
      }
    } catch {
      if (source !== stream) return;
      stop();
      warn('Terminal sharing stopped. Output was too fast or the shell became unavailable.');
    }
  }

  async function share() {
    const state = connection.state;
    if (choosing || source || state.phase !== 'active' || state.host !== state.self ||
        state.terminal !== null || state.members.length < 2) return;
    if (!workspace.isTrusted) return warn('Terminal sharing requires a trusted workspace.');
    choosing = true;
    try {
      const choices = window.terminals.flatMap((terminal, i) => terminal.shellIntegration ?
        [{ label: (i + 1) + ' · ' + terminal.name.replaceAll('$(', '\\$('), terminal }] : []);
      if (!choices.length) {
        const action = await window.showWarningMessage('No terminal with shell integration is ready. ' +
          'Open a supported profile such as Git Bash or PowerShell, wait for its prompt, then try again.', 'Choose profile');
        if (action === 'Choose profile') await vscode.commands.executeCommand('workbench.action.terminal.newWithProfile');
        return;
      }
      const choice = await window.showQuickPick(choices, { title: 'Choose the terminal to share read-only' });
      if (!choice) return;
      const audience = state.members.filter(m => m.id !== state.self).map(m => m.name);
      const answer = await warnWithDetails(choice, audience);
      if (answer !== 'Share output' || state.self !== connection.state.self ||
          !window.terminals.includes(choice.terminal) || !choice.terminal.shellIntegration) return;
      const id = randomUUID();
      const ok = await connection.terminal('share', { id, members: state.members.map(m => m.id) });
      if (!ok || connection.state.terminal !== id || !window.terminals.includes(choice.terminal)) {
        if (connection.state.self === state.self) void connection.terminal('share', { stop: id });
        return warn('Terminal sharing did not start. Check the terminal and participants.');
      }
      source = { id, self: state.self, members: state.members.map(m => m.id), terminal: choice.terminal, queue: '' };
      choice.terminal.show();
    } finally { choosing = false; }
  }

  function warnWithDetails(choice, audience) {
    return window.showWarningMessage('Share future output from ' + choice.label + '?', {
      modal: true, detail: 'Viewers: ' + audience.join(', ') +
        '. The server and guests can read and copy output, including printed secrets, paths and echoed commands. ' +
        'Guests cannot type. Sharing stops when membership changes.',
    }, 'Share output');
  }

  function watch() {
    const { phase, self, host, terminal: id } = connection.state;
    if (phase !== 'active' || !id || self === host) return;
    if (viewer?.id === id) return viewer.terminal.show();
    closeViewer();
    const write = new vscode.EventEmitter();
    const pty = {
      onDidWrite: write.event,
      open() { write.fire('VS Meet · Read only. Waiting for new command output.\r\n'); },
      close() {
        if (viewer?.write === write) viewer = undefined;
        write.dispose();
      },
    };
    const terminal = window.createTerminal({ name: 'VS Meet · Read only', pty, isTransient: true });
    viewer = { id, write, terminal };
    terminal.show();
  }

  context.subscriptions.push(
    window.onDidStartTerminalShellExecution(capture),
    window.onDidCloseTerminal(terminal => { if (source?.terminal === terminal) stop(); }),
    connection.onOutput(({ id, text }) => {
      if (viewer?.id === id && validOutput(text)) viewer.write.fire(text.replaceAll('\n', '\r\n'));
    }),
    { dispose() { stop(); closeViewer(); } },
  );
  return { sync, share, stop, watch };
}
