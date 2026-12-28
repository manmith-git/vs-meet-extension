import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { MAX_PARTICIPANTS, DEFAULT_MEDIA } from '../../shared/constants.js';
import { reviewSetup, formatRoomCode } from '../../shared/setup.js';
import { workspaceMode } from './folders.js';
import { installTerminal } from './terminal.js';
import { installExplorer } from './explorer.js';
import { reviewDrafts, readyToEnter } from './recovery.js';
import { CHAT_HISTORY, CHAT_LIMIT } from '../../shared/social.js';
import { createConnection, sidebarState, roomServer, LOCAL_SERVER, HOSTED_SERVER } from './connection.js';

const viewId = 'vsMeet.setup';

export function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'extension', 'media');
  let sidebar;
  const sendState = state => sidebar?.webview.postMessage({
    type: 'state', state: { ...sidebarState(state), workspaceMode: workspaceMode(vscode.workspace) },
  });
  let openOnAdmission = false;
  const connection = createConnection(state => {
    explorer.sync(state);
    terminal.sync(state);
    if (state.terminal && state.self === state.host) {
      indicator.text = '$(debug-stop) Stop sharing terminal output';
      indicator.show();
    } else indicator.hide();
    sendState(state);
    if (state.draftCount && !sidebar?.visible) {
      void vscode.window.showWarningMessage(
        'VS Meet disconnected. Unsaved shared drafts are available until you close this window.',
        'Review drafts',
      ).then(action => {
        if (action && connection.state === state) return reviewDrafts(vscode, connection);
      });
    }
    if (state.phase === 'active' && openOnAdmission) {
      openOnAdmission = false;
      void launchVoice(false);
    }
    if (state.phase === 'idle') openOnAdmission = false;
  }, (message, self) => sidebar?.webview.postMessage({ type: 'chat', self, messages: [message] }));

  const explorer = installExplorer(vscode, context, connection);
  const terminal = installTerminal(vscode, context, connection);
  const indicator = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  indicator.command = 'vsMeet.stopOutput';
  indicator.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  indicator.tooltip = 'Stop sharing terminal output with this room';
  context.subscriptions.push(indicator, vscode.commands.registerCommand('vsMeet.stopOutput', terminal.stop));

  async function launchVoice(external) {
    try {
      const url = await connection.openVoice();
      if (!url) return;
      if (!external) {
        try {
          await vscode.commands.executeCommand('workbench.action.browser.open', url);
          return;
        } catch { /* Older versions can use the system browser. */ }
      }
      if (!await vscode.env.openExternal(vscode.Uri.parse(url))) throw new Error('Browser unavailable');
    } catch {
      connection.stopVoice();
      vscode.window.showErrorMessage('Could not open the call. Check your ICE settings or try the external browser.');
    }
  }
  const configured = () => vscode.workspace.getConfiguration('vsMeet').get('serverUrl');
  const sync = () => {
    const url = configured();
    const preferred = url === LOCAL_SERVER ? 'local' : url === HOSTED_SERVER ? 'hosted' : 'custom';
    sidebar?.webview.postMessage({ type: 'server', preferred });
    sendState(connection.state);
    if (connection.state.social) {
      return sidebar?.webview.postMessage({
        type: 'chat', self: connection.state.self, messages: connection.messages,
      });
    }
  };

  const provider = {
    async resolveWebviewView(view) {
      sidebar = view;
      const { webview } = view;
      webview.options = { enableScripts: true, localResourceRoots: [media] };

      const listener = webview.onDidReceiveMessage(async message => {
        if (view !== sidebar) return;
        switch (message?.type) {
          case 'ready': return sync();
          case 'chat': {
            if (message.self !== connection.state.self || !connection.state.social) return;
            const result = await connection.sendMessage(message.text);
            if (message.self === connection.state.self) {
              return webview.postMessage({ type: 'chatResult', self: message.self, result });
            }
            return;
          }
          case 'enter': {
            const { setup, errors } = reviewSetup(message);
            if (errors) return webview.postMessage({ type: 'errors', errors });
            if (!await readyToEnter(vscode, connection) || connection.state.phase !== 'idle') return;
            openOnAdmission = setup.microphone;
            return connection.enter(roomServer(message.server, configured()), setup);
          }
          case 'reviewDrafts': return reviewDrafts(vscode, connection);
          case 'retry': {
            if (!connection.state.retry || !await readyToEnter(vscode, connection)) return;
            openOnAdmission = false;
            return connection.retry();
          }
          case 'voice': return launchVoice(false);
          case 'share': return explorer.share();
          case 'editShare': return explorer.share(true);
          case 'stopShare': {
            const session = connection.workspace;
            const current = connection.state;
            if (!session || current.phase !== 'active' || current.self !== current.host) return;
            if (session.unsaved()) {
              const answer = await vscode.window.showWarningMessage(
                'Stop sharing and discard unsaved shared changes?', {
                  modal: true, detail: 'To keep changes, cancel and run VS Meet: Save Shared File to Disk for each file.',
                }, 'Discard and stop');
              if (answer !== 'Discard and stop' || connection.workspace !== session ||
                  current.workspace !== connection.state.workspace) return;
            }
            return session.stop();
          }
          case 'prepareWorkspace':
            if (connection.state.phase !== 'idle' || connection.state.draftCount) return;
            if (workspaceMode(vscode.workspace) === 'empty') {
              return vscode.commands.executeCommand('workbench.action.addRootFolder');
            }
            if (workspaceMode(vscode.workspace) === 'single') {
              return vscode.commands.executeCommand('workbench.action.saveWorkspaceAs');
            }
            return;
          case 'browse': return explorer.browse();
          case 'pickFile': return explorer.browse(true);
          case 'shareOutput': return terminal.share();
          case 'stopOutput': return terminal.stop();
          case 'watchOutput': return terminal.watch();
          case 'external': return launchVoice(true);
          case 'mute': return connection.muteVoice();
          case 'stopCamera': return connection.stopCamera();
          case 'hangup': return connection.stopVoice();
          case 'settings':
            return vscode.commands.executeCommand('workbench.action.openSettings', 'vsMeet.serverUrl');
          case 'moderate': {
            if (message.decision === 'remove') {
              const { self, host, members, canRemove } = connection.state;
              if (!canRemove || self !== host || self === message.id) return;
              const guest = members.find(member => member.id === message.id);
              if (!guest) return;
              const answer = await vscode.window.showWarningMessage('Remove ' + guest.name + ' from this room?', {
                modal: true,
                detail: 'This ends their call, chat and file access. They can request admission again.',
              }, 'Remove');
              if (answer !== 'Remove' || self !== connection.state.self) return;
            }
            return connection.moderate(message.id, message.decision);
          }
          case 'copy': {
            const { phase, code } = connection.state;
            const invite = formatRoomCode(code);
            if (phase === 'active' && invite) {
              await vscode.env.clipboard.writeText(invite);
              return webview.postMessage({ type: 'copied' });
            }
            return;
          }
          case 'leave': {
            const current = connection.state;
            if (current.phase === 'active' && current.self === current.host) {
              const warning = connection.workspace?.unsaved()
                ? 'End this room for everyone and discard unsaved shared changes?'
                : 'End this room for everyone?';
              const answer = await vscode.window.showWarningMessage(warning, { modal: true }, 'End room');
              if (answer !== 'End room' || connection.state.self !== current.self) return;
            }
            connection.leave();
          }
        }
      });
      const visibility = view.onDidChangeVisibility(() => { if (view.visible) sync(); });
      view.onDidDispose(() => {
        listener.dispose();
        visibility.dispose();
        if (sidebar === view) sidebar = undefined;
      });

      const asset = name => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
      const values = {
        style: asset('sidebar.css'),
        script: asset('sidebar.js'),
        nonce: randomBytes(18).toString('base64'),
        source: webview.cspSource,
        capacity: MAX_PARTICIPANTS,
        chatLimit: CHAT_LIMIT,
        chatHistory: CHAT_HISTORY,
        microphone: DEFAULT_MEDIA.microphone,
      };
      const template = await readFile(vscode.Uri.joinPath(media, 'sidebar.html').fsPath, 'utf8');
      webview.html = template.replace(/{{(\w+)}}/g, (_, key) => String(values[key]));
    },
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('vsMeet.saveShared', () => explorer.save()),
    { dispose() { sidebar = undefined; connection.leave(); } },
    vscode.workspace.onDidChangeWorkspaceFolders(() => sendState(connection.state)),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('vsMeet.serverUrl')) sync();
    }),
    vscode.window.registerWebviewViewProvider(viewId, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('vsMeet.open', () =>
      vscode.commands.executeCommand(viewId + '.focus')),
  );
}
