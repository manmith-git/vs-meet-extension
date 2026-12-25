import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { MAX_SIGNAL_BYTES } from '../../shared/constants.js';

const assets = fileURLToPath(new URL('../../meeting/', import.meta.url));

export function iceConfig(env = process.env) {
  const iceServers = env.VS_MEET_ICE_SERVERS
    ? JSON.parse(env.VS_MEET_ICE_SERVERS)
    : [{ urls: 'stun:stun.cloudflare.com:3478' }];
  if (!Array.isArray(iceServers)) throw new Error('Invalid ICE servers');
  return { iceServers, iceTransportPolicy: env.VS_MEET_RELAY_ONLY === '1' ? 'relay' : 'all' };
}

// The extension serves its own packaged UI on an ephemeral loopback port.
// Only the tab holding the one-use fragment can attach to the room socket.
export async function createVoiceBridge(room, onClose, config = iceConfig()) {
  const app = express();
  const http = createServer(app);
  let token = randomBytes(32).toString('hex');
  let origin;
  let tab;
  let closed = false;
  let timer;
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if ('http://' + req.headers.host !== origin) return res.sendStatus(403);
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(self), microphone=(self)',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; " +
        "media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; connect-src 'self' " +
        origin.replace('http:', 'ws:'),
    });
    next();
  });
  for (const file of ['index.html', 'call.js', 'mesh.js', 'call.css']) {
    app.get(file === 'index.html' ? '/' : '/' + file, (_req, res) =>
      res.sendFile(file, { root: assets }));
  }

  const local = new Server(http, {
    transports: ['websocket'], maxHttpBufferSize: MAX_SIGNAL_BYTES, connectTimeout: 5000,
    pingInterval: 5000, pingTimeout: 7000,
    allowRequest: (req, done) => done(null, req.headers.origin === origin &&
      'http://' + req.headers.host === origin),
  });
  local.use((socket, next) => {
    if (!token || socket.handshake.auth.token !== token) return next(new Error('Invalid voice link'));
    token = null;
    next();
  });

  function state({ members, self }) {
    const voice = members?.find(p => p.id === self)?.voice;
    if (!tab || !voice) return;
    tab.emit('roster', {
      self: voice.id,
      people: members.filter(p => p.voice).map(p => ({ name: p.name, ...p.voice })),
    });
  }
  const signal = message => tab?.emit('signal', message);

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    room.off('room:state', state);
    room.off('voice:signal', signal);
    room.off('voice:busy', close);
    if (tab && room.connected) room.emit('voice:leave');
    local.close();
    onClose();
  }
  local.on('connection', socket => {
    clearTimeout(timer);
    tab = socket;
    tab.once('disconnect', close);
    tab.on('signal', data => { if (!closed) room.emit('voice:signal', data); });
    tab.on('muted', muted => { if (!closed) room.emit('voice:mute', muted); });
    tab.on('camera', enabled => { if (!closed) room.emit('voice:camera', enabled); });
    tab.emit('config', config);
    room.on('room:state', state);
    room.on('voice:signal', signal);
    room.on('voice:busy', close);
    room.emit('voice:join');
  });

  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  origin = 'http://127.0.0.1:' + http.address().port;
  timer = setTimeout(close, 60_000);
  return {
    url: origin + '/#' + token, close,
    mute: () => tab?.emit('mute'),
    stopCamera: () => tab?.emit('stopCamera'),
  };
}
