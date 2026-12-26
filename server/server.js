import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { registerRooms } from './rooms.js';
import { MAX_SIGNAL_BYTES } from '../shared/constants.js';

export function createRoomServer(options) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  const http = createServer(app);
  // Bound the public preview's in-memory workload, including pre-admission sockets.
  let windowStart = Date.now();
  let attempts = 0;
  const io = new Server(http, {
    serveClient: false,
    transports: ['polling', 'websocket'],
    maxHttpBufferSize: MAX_SIGNAL_BYTES,
    // The client runs in the Node extension host. Browser origins are not needed.
    allowRequest: (request, done) => {
      if (request.headers.origin || io.engine.clientsCount >= 200) return done(null, false);
      if (Date.now() - windowStart >= 60_000) {
        windowStart = Date.now();
        attempts = 0;
      }
      done(null, ++attempts <= (options?.connectionLimit ?? 240));
    },
  });
  const shutdown = registerRooms(io, options);
  let closing;
  return {
    http, io,
    close() {
      if (!closing) {
        shutdown();
        closing = io.close();
      }
      return closing;
    },
  };
}
