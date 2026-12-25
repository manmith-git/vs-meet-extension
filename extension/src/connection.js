import { io } from 'socket.io-client';
import { createVoiceBridge } from './voice.js';

export const HOSTED_SERVER = 'https://vs-meet-rooms.onrender.com';
export const LOCAL_SERVER = 'http://127.0.0.1:3737';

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

// The extension host owns the connection even when the sidebar is hidden.
export function createConnection(update) {
  let socket;
  let state = { phase: 'idle' };
  let deadline;
  let bridge;
  let opening;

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
    update(state);
  }

  function leave(notice = '') {
    stopVoice();
    clearTimeout(deadline);
    const previous = socket;
    socket = undefined;
    previous?.removeAllListeners();
    previous?.disconnect();
    render({ phase: 'idle', notice });
  }

  function enter(server, { mode, code, name }) {
    if (socket) return;
    let origin;
    try {
      origin = serverOrigin(server);
    } catch {
      return leave('Set VS Meet Server URL to an HTTPS origin or local HTTP address.');
    }

    const remote = origin.startsWith('https:');
    render({ phase: 'connecting', remote });
    const client = io(origin, {
      transports: ['websocket'], reconnection: remote, autoConnect: false,
      reconnectionDelay: 1500, reconnectionDelayMax: 5000,
      forceNew: true, timeout: 8000,
    });
    socket = client;
    // Allow a sleeping free instance to start. Never replay a room creation.
    deadline = setTimeout(() => leave('No response from the room server.'), remote ? 90_000 : 12_000);
    client.once('connect', () => {
      client.io.reconnection(false);
      client.emit('room:enter', { mode, name, code });
    });
    client.on('connect_error', () => {
      if (!client.active || !remote) leave('Cannot reach ' + origin + '. Check the server and try again.');
    });
    client.once('disconnect', () => leave('Connection lost. Start or join a room again.'));
    client.once('room:closed', reason => leave(String(reason)));
    client.on('room:state', next => {
      clearTimeout(deadline);
      render({ ...next, origin });
    });
    client.connect();
  }

  return {
    enter, leave, openVoice, stopVoice,
    muteVoice() { bridge?.mute(); },
    stopCamera() { bridge?.stopCamera(); },
    get state() { return state; },
    moderate(id, decision) {
      if (state.phase === 'active' && state.self === state.host &&
          ['approve', 'deny'].includes(decision) && state.requests.some(r => r.id === id)) {
        socket.emit('room:moderate', { id, decision });
      }
    },
  };
}
