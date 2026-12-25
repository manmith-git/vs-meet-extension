import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { MAX_PARTICIPANTS, DEFAULT_MEDIA } from '../../shared/constants.js';
import { reviewSetup, formatRoomCode } from '../../shared/setup.js';
import { installExplorer } from './explorer.js';
import { createConnection, roomServer, LOCAL_SERVER, HOSTED_SERVER } from './connection.js';

const viewId = 'vsMeet.setup';

export function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'extension', 'media');
  let sidebar;
  const sendState = state => sidebar?.webview.postMessage({ type: 'state', state });
  let openOnAdmission = false;
  const connection = createConnection(state => {
    explorer.sync(state);
    sendState(state);
    if (state.phase === 'active' && openOnAdmission) {
      openOnAdmission = false;
      void launchVoice(false);
    }
    if (state.phase === 'idle') openOnAdmission = false;
  });

  const explorer = installExplorer(vscode, context, connection);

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
    return sendState(connection.state);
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
          case 'enter': {
            const { setup, errors } = reviewSetup(message);
            if (errors) return webview.postMessage({ type: 'errors', errors });
            if (connection.state.phase !== 'idle') return;
            openOnAdmission = setup.microphone;
            return connection.enter(roomServer(message.server, configured()), setup);
          }
          case 'voice': return launchVoice(false);
          case 'share': return explorer.share();
          case 'stopShare': return connection.workspace?.stop();
          case 'browse': return explorer.browse();
          case 'external': return launchVoice(true);
          case 'mute': return connection.muteVoice();
          case 'stopCamera': return connection.stopCamera();
          case 'hangup': return connection.stopVoice();
          case 'settings':
            return vscode.commands.executeCommand('workbench.action.openSettings', 'vsMeet.serverUrl');
          case 'moderate': return connection.moderate(message.id, message.decision);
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
              const answer = await vscode.window.showWarningMessage(
                'End this room for everyone?', { modal: true }, 'End room');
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
        microphone: DEFAULT_MEDIA.microphone,
      };
      const template = await readFile(vscode.Uri.joinPath(media, 'sidebar.html').fsPath, 'utf8');
      webview.html = template.replace(/{{(\w+)}}/g, (_, key) => String(values[key]));
    },
  };

  context.subscriptions.push(
    { dispose() { sidebar = undefined; connection.leave(); } },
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
