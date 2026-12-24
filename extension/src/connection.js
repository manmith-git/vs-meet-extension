import { io } from 'socket.io-client';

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

  function render(next) {
    state = next;
    update(state);
  }

  function leave(notice = '') {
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

    render({ phase: 'connecting' });
    const client = io(origin, {
      transports: ['websocket'], reconnection: false, autoConnect: false,
      forceNew: true, timeout: 8000,
    });
    socket = client;
    deadline = setTimeout(() => leave('No response from the room server.'), 12_000);
    client.once('connect', () => client.emit('room:enter', { mode, name, code }));
    client.once('connect_error', () => leave('Cannot reach ' + origin + '. Check the server and try again.'));
    client.once('disconnect', () => leave('Connection lost. Start or join a room again.'));
    client.once('room:closed', reason => leave(String(reason)));
    client.on('room:state', next => {
      clearTimeout(deadline);
      render(next);
    });
    client.connect();
  }

  return {
    enter, leave,
    get state() { return state; },
    moderate(id, decision) {
      if (state.phase === 'active' && state.self === state.host &&
          ['approve', 'deny'].includes(decision) && state.requests.some(r => r.id === id)) {
        socket.emit('room:moderate', { id, decision });
      }
    },
  };
}
