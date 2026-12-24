import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { MAX_PARTICIPANTS, DEFAULT_MEDIA } from '../../shared/constants.js';
import { reviewSetup } from './setup.js';

const viewId = 'vsMeet.setup';

export function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'extension', 'media');
  const template = readFile(vscode.Uri.joinPath(media, 'sidebar.html').fsPath, 'utf8');

  const provider = {
    async resolveWebviewView(view) {
      const { webview } = view;
      webview.options = { enableScripts: true, localResourceRoots: [media] };

      const listener = webview.onDidReceiveMessage(message => {
        if (message?.type !== 'review') return;
        return webview.postMessage({ type: 'result', ...reviewSetup(message) });
      });
      view.onDidDispose(() => listener.dispose());

      const asset = name => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
      const values = {
        style: asset('sidebar.css'),
        script: asset('sidebar.js'),
        nonce: randomBytes(18).toString('base64'),
        source: webview.cspSource,
        capacity: MAX_PARTICIPANTS,
        microphone: DEFAULT_MEDIA.microphone,
        camera: DEFAULT_MEDIA.camera,
      };
      webview.html = (await template).replace(/{{(\w+)}}/g, (_, key) => String(values[key]));
    },
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(viewId, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('vsMeet.open', () =>
      vscode.commands.executeCommand(viewId + '.focus')),
  );
}
