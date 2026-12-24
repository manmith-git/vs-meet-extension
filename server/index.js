import { createRoomServer } from './server.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3737);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be between 1 and 65535.');
}
const server = createRoomServer();
server.http.on('error', error => {
  console.error('Could not start the VS Meet room server.', error.message);
  process.exitCode = 1;
});
server.http.listen(port, host, () => console.log('VS Meet listening on %s:%d', host, port));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
