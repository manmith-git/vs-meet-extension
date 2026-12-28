import { Fetch, io, NodeWebSocket } from 'socket.io-client';
import { createRequire } from 'node:module';
import { createVoiceBridge } from './voice.js';
import { workspaceSession } from './workspace.js';
import { CHAT_HISTORY, chatText } from '../../shared/social.js';
import { SERVER_STOPPING } from '../../shared/constants.js';

export const HOSTED_SERVER = 'https://vs-meet-rooms.onrender.com';
export const LOCAL_SERVER = 'http://127.0.0.1:3737';

// Desktop VS Code can reach a server through Chromium even when the extension
// host's Node HTTP agent stalls before opening a socket.
export function desktopPolling(net) {
  return class DesktopPolling extends Fetch {
    doPoll() {
      this.reader = new AbortController();
      this.request(undefined, data => this.onData(data), this.reader.signal);
    }

    doWrite(body, done) {
      this.request(body, done);
    }

    doClose() {
      this.reader?.abort();
      super.doClose();
    }

    async request(body, done, signal) {
      try {
        const response = await net.fetch(this.uri(), {
          method: body === undefined ? 'GET' : 'POST',
          body, credentials: 'omit', redirect: 'error',
          signal: signal ?? AbortSignal.timeout(25_000),
        });
        const data = await response.text();
        if (signal?.aborted) return;
        if (!response.ok) return this.onError('Desktop HTTP error', response.status);
        done(data);
      } catch (error) {
        if (!signal?.aborted) this.onError('Desktop request failed', error);
      }
    }
  };
}

function transportsFor(origin) {
  if (origin === HOSTED_SERVER) {
    try {
      const { net } = createRequire(import.meta.url)('electron');
      if (net?.fetch) return [desktopPolling(net), NodeWebSocket];
    } catch { /* Node-only hosts use the standard Socket.IO transports. */ }
  }
  return ['polling', 'websocket'];
}

export function serverLabel(origin) {
  if (origin === HOSTED_SERVER) return 'VS Meet · Singapore';
  return origin === LOCAL_SERVER ? 'Local server' : 'Custom server';
}

export function sidebarState({ origin, retry, ...state }) {
  return { ...state, serverName: serverLabel(origin),
    retry: retry && { mode: retry.mode, name: retry.name, serverName: serverLabel(retry.origin) } };
}

// The webview can select only a named server, never supply its own URL.
export function roomServer(choice, configured) {
  if (choice === 'hosted') return HOSTED_SERVER;
  if (choice === 'local') return LOCAL_SERVER;
  return configured;
}

export function serverOrigin(value) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password ||
      !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error('Invalid VS Meet server origin');
  }
  return url.origin;
}

// Show known error categories without exposing proxy messages or credentials.
export function connectionProblem(error) {
  const detail = error?.description;
  const cause = detail?.error ?? detail?.cause ?? detail;
  const code = cause?.code ?? error?.code;
  const http = Number.isInteger(detail) ? detail :
    Number(cause?.message?.match(/Unexpected server response: (\d{3})/)?.[1]);
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'DNS could not resolve the server name.';
  if (code === 'ECONNREFUSED') return 'The server refused the connection.';
  if (code === 'ECONNRESET') return 'The connection was reset.';
  if (['ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code) ||
      error?.message === 'timeout') return 'The network request timed out.';
  if (/CERT|TLS|SSL|SELF_SIGNED/.test(code)) return 'TLS certificate verification failed.';
  if (http >= 400 && http < 600) return 'The server returned HTTP ' + http + '.';
  return 'The connection handshake failed.';
}

// The extension host owns the connection even when the sidebar is hidden.
export function createConnection(update, onMessage = () => {}) {
  const messages = [];
  const outputListeners = new Set();
  let socket;
  let state = { phase: 'idle' };
  let deadline;
  let bridge;
  let opening;
  let workspace;
  let drafts = [];

  function stopVoice() {
    opening = undefined;
    bridge?.close();
  }

  async function openVoice(config) {
    if (state.phase !== 'active' || opening) return;
    stopVoice();
    const current = socket;
    const pending = createVoiceBridge(current, () => {
      if (bridge === instance) bridge = undefined;
    }, config);
    opening = pending;
    let instance;
    try {
      instance = await pending;
      if (current !== socket || opening !== pending) return instance.close();
      bridge = instance;
      return instance.url;
    } finally {
      if (opening === pending) opening = undefined;
    }
  }

  function render(next) {
    state = next;
    workspace?.sync();
    update(state);
  }

  function leave(notice = '', retry) {
    messages.length = 0;
    stopVoice();
    workspace?.dispose();
    workspace = undefined;
    clearTimeout(deadline);
    const previous = socket;
    socket = undefined;
    previous?.removeAllListeners();
    previous?.disconnect();
    render({ phase: 'idle', notice, retry, draftCount: drafts.length });
  }

  function enter(server, setup) {
    if (socket || drafts.length) return;
    const { mode, code, name } = setup;
    const retrying = setup === state.retry ? state.retry : undefined;
    let origin;
    try {
      origin = serverOrigin(server);
    } catch {
      return leave('Set VS Meet Server URL to an HTTPS origin or local HTTP address.');
    }

    const remote = origin.startsWith('https:');
    let problem;
    let attempts = 0;
    render({ phase: 'connecting', remote, origin });
    const client = io(origin, {
      // Start over HTTP, upgrade in the background and keep polling if blocked.
      transports: transportsFor(origin), tryAllTransports: true,
      reconnection: remote, autoConnect: false,
      reconnectionDelay: 1500, reconnectionDelayMax: 5000,
      forceNew: true, timeout: remote ? 25_000 : 8000,
    });
    socket = client;
    workspace = workspaceSession(client, () => socket === client ? state : { phase: 'idle' });
    client.on('terminal:output', frame => {
      if (socket !== client || state.phase !== 'active' || !state.terminal ||
          state.terminal !== frame?.id || state.self === state.host) return;
      for (const listener of outputListeners) listener(frame);
    });
    client.on('chat:message', message => {
      if (socket !== client || !state.social || !chatText(message?.text) ||
          !state.members.some(member => member.id === message.sender)) return;
      messages.push(message);
      if (messages.length > CHAT_HISTORY) messages.shift();
      onMessage(message, state.self);
    });
    // Allow a sleeping free instance to start. Never replay a room creation.
    const failed = () => leave('Cannot reach ' + serverLabel(origin) + '. ' +
      (problem || 'No response from the room server.') +
      (remote ? ' Check your network or server selection.' : ' Start VS Meet + local server or select VS Meet · Singapore.'), retrying);
    deadline = setTimeout(failed, remote ? 90_000 : 12_000);
    client.once('connect', () => {
      if (socket !== client) return;
      clearTimeout(deadline);
      deadline = setTimeout(() => leave('Connected, but the room server did not answer.'), 12_000);
      client.io.reconnection(false);
      client.emit('room:enter', { mode, name, code });
    });
    client.on('connect_error', error => {
      if (socket !== client) return;
      problem = connectionProblem(error);
      if (!client.active || !remote) return failed();
      render({ phase: 'connecting', remote, origin, problem, attempts: ++attempts });
    });
    function interrupted(reason) {
      if (socket !== client) return;
      const started = state.phase === 'active' || state.phase === 'waiting';
      const host = started && mode === 'create';
      // Keep host work outside the webview and never replay a share, a chat
      // message, a media preference or a previous admission.
      if (host) drafts = workspace.drafts();
      const retry = started && (host || !reason) ? { origin, mode, name, code } :
        !started && !reason ? retrying : undefined;
      const lost = host ? 'Connection lost. Start a new room and share its new code.' :
        started ? 'Connection lost. Request access again if the host is still online.' :
          'Connection lost during setup. Try again.';
      leave(reason === SERVER_STOPPING && !host ? reason + ' Ask the host for a new code.' :
        reason || lost, retry);
    }
    client.once('disconnect', () => interrupted());
    client.once('room:closed', reason => interrupted(String(reason)));
    client.on('room:state', next => {
      if (socket !== client) return;
      clearTimeout(deadline);
      render({ ...next, origin, transport: client.io.engine.transport.name });
    });
    client.connect();
  }

  return {
    enter, leave, openVoice, stopVoice,
    retry() {
      if (state.phase === 'idle' && state.retry) enter(state.retry.origin, state.retry);
    },
    get drafts() { return drafts.slice(); },
    clearDrafts() {
      if (state.phase !== 'idle') return;
      drafts = [];
      render({ ...state, draftCount: 0 });
    },
    muteVoice() { bridge?.mute(); },
    stopCamera() { bridge?.stopCamera(); },
    get state() { return state; },
    get messages() { return messages.slice(); },
    onOutput(listener) {
      outputListeners.add(listener);
      return { dispose: () => outputListeners.delete(listener) };
    },
    async terminal(event, data) {
      if (!socket?.connected || state.phase !== 'active' || state.self !== state.host ||
          state.terminal === undefined || !['share', 'output'].includes(event)) return false;
      const client = socket;
      try {
        const ok = await client.timeout(5000).emitWithAck('terminal:' + event, data);
        return socket === client && ok === true;
      } catch { return false; }
    },
    async sendMessage(value) {
      if (!socket || !state.social || state.phase !== 'active') return 'denied';
      const text = chatText(value);
      if (!text) return 'invalid';
      try {
        return await socket.timeout(8000).emitWithAck('chat:send', text);
      } catch {
        return 'unconfirmed';
      }
    },
    get workspace() { return workspace; },
    moderate(id, decision) {
      if (state.phase !== 'active' || state.self !== state.host || id === state.self) return;
      const allowed = decision === 'remove'
        ? state.canRemove && state.members.some(member => member.id === id)
        : ['approve', 'deny'].includes(decision) && state.requests.some(r => r.id === id);
      if (allowed) socket.emit('room:moderate', { id, decision });
    },
  };
}
