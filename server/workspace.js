import { CHUNK, validCatalog, validRead, validShare } from '../shared/workspace.js';

export function registerWorkspace(person, publish) {
  const { socket } = person;
  let inFlight = 0;
  let start = Date.now();
  let count = 0;

  socket.on('workspace:share', id => {
    const room = person.room;
    if (!room || room.host !== person || (id !== null && !validShare(id))) return;
    if (room.workspace === id) return;
    room.workspace = id;
    publish(room);
  });

  socket.on('workspace:read', (request, reply) => {
    if (typeof reply !== 'function') return;
    const room = person.room;
    const allowed = () => room && person.room === room && person !== room.host &&
      room.members.get(person.id) === person && room.workspace === request.id &&
      room.host.room === room;
    if (Date.now() - start >= 10_000) {
      start = Date.now();
      count = 0;
    }
    if (!validRead(request) || !allowed() || inFlight >= 6 || ++count > 240) return reply(null);
    const { id, index, part } = request;
    inFlight++;
    room.host.socket.timeout(10_000).emit('workspace:fetch',
      { id, index, part, guest: person.id }, (error, data) => {
        inFlight--;
        // A guest may leave or a host may revoke a share during a read.
        if (error || !allowed()) return reply(null);
        if (index === -1) {
          return reply(validCatalog(data) ? data.map(({ path, size }) => ({ path, size })) : null);
        }
        reply(typeof data === 'string' && data.length <= CHUNK * 4 / 3 ? data : null);
      });
  });
}
