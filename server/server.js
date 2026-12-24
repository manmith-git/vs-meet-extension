import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { registerRooms } from './rooms.js';

export function createRoomServer(options) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  const http = createServer(app);
  const io = new Server(http, {
    serveClient: false,
    transports: ['websocket'],
    maxHttpBufferSize: 8192,
    // The client runs in the Node extension host. Browser origins are not needed.
    allowRequest: (request, done) => done(null, !request.headers.origin),
  });
  registerRooms(io, options);
  return { http, close: () => io.close() };
}
