import { CHUNK, FILE_COUNT, validCatalog, validRead, validShare } from '../shared/workspace.js';
import { validPacket } from '../shared/edit.js';
import { clearPresence, refreshPresence } from './social.js';

export function registerWorkspace(person, publish) {
  const { socket } = person;
  let inFlight = 0;
  let start = Date.now();
  let count = 0;

  socket.on('workspace:share', (id, editCount = 0) => {
    const room = person.room;
    if (!room || room.host !== person || (id !== null && !validShare(id))) return;
    if (!Number.isInteger(editCount) || editCount < 0 || editCount > FILE_COUNT) return;
    if (room.workspace === id) return;
    room.workspace = id;
    room.editCount = id ? editCount : 0;
    for (const member of room.members.values()) {
      member.openFiles.clear();
      member.cursorFile = undefined;
    }
    publish(room);
  });

  // All edits are ordered by the host. Guests cannot impersonate a peer,
  // publish authoritative revisions or send a filesystem path.
  person.openFiles = new Set();
  let editStart = Date.now();
  let edits = 0;
  socket.on('edit:packet', packet => {
    const room = person.room;
    if (!room?.editCount || room.members.get(person.id) !== person ||
        !validPacket(packet, room.workspace, room.editCount)) return;
    const { id, index, type, version, body, peer } = packet;
    if (room.host === person) {
      if (type === 'sync' || type === 'reject') {
        const target = room.members.get(peer);
        if (!target || target === person) return;
        if (type === 'sync') target.openFiles.add(index);
        else {
          if (target.cursorFile === index) clearPresence(target);
          target.openFiles.delete(index);
        }
        target.socket.emit('edit:packet', { id, index, type, version, body });
        if (type === 'sync') refreshPresence(target, index);
      } else if (type === 'commit') {
        for (const member of room.members.values()) {
          if (member !== person && member.openFiles.has(index)) {
            member.socket.emit('edit:packet', { id, index, type, version, body, peer });
          }
        }
      }
      return;
    }
    if (type !== 'open' && type !== 'change') return;
    if (Date.now() - editStart >= 10_000) {
      edits = 0;
      editStart = Date.now();
    }
    if (++edits > 600 || (type === 'change' && !person.openFiles.has(index))) {
      return socket.emit('edit:packet', { id, index, type: 'reject' });
    }
    room.host.socket.emit('edit:packet', { id, index, type, version, body, peer: person.id });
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
