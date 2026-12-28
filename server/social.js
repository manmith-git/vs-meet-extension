import { randomUUID } from 'node:crypto';
import { chatText, validSelection } from '../shared/social.js';

export function budget(limit, period) {
  let count = 0;
  let start = Date.now();
  return () => {
    if (Date.now() - start >= period) {
      count = 0;
      start = Date.now();
    }
    return ++count <= limit;
  };
}

function relay(person, index, selection) {
  const room = person.room;
  for (const other of room.members.values()) {
    if (other !== person && (other === room.host || other.openFiles.has(index))) {
      other.socket.emit('presence:update', {
        id: room.workspace, peer: person.id, index, selection,
      });
    }
  }
}

export function clearPresence(person) {
  if (person.cursorFile === undefined) return;
  relay(person, person.cursorFile, null);
  person.cursorFile = undefined;
}

// Re-announce stationary cursors to a newly synchronized editor. The server
// needs no stored positions, document text or chat transcript.
export function refreshPresence(target, index) {
  const room = target.room;
  for (const member of room.members.values()) {
    if (member !== target && member.cursorFile === index) {
      member.socket.emit('presence:refresh', { id: room.workspace, index });
    }
  }
}

export function registerSocial(person) {
  const { socket } = person;
  const admitted = () => person.room?.members.get(person.id) === person;
  const allowMessage = budget(8, 10_000);
  const allowCursor = budget(40, 1000);

  socket.on('chat:send', (input, reply) => {
    if (typeof reply !== 'function') return;
    if (!admitted()) return reply('denied');
    const text = chatText(input);
    if (!text) return reply('invalid');
    if (!allowMessage()) return reply('slow');
    const message = {
      id: randomUUID(), sender: person.id, name: person.name,
      color: person.color, sentAt: Date.now(), text,
    };
    for (const member of person.room.members.values()) member.socket.emit('chat:message', message);
    reply('sent');
  });

  socket.on('presence:set', packet => {
    const room = person.room;
    if (!admitted() || !room.editCount || packet?.id !== room.workspace) return;
    const { index, selection } = packet;
    if (selection === null) return clearPresence(person);
    if (!allowCursor() || !Number.isInteger(index) || index < 0 || index >= room.editCount ||
        (person !== room.host && !person.openFiles.has(index)) ||
        !selection || !validSelection(selection)) return;
    if (person.cursorFile !== index) clearPresence(person);
    person.cursorFile = index;
    const { anchor, active, version } = selection;
    relay(person, index, { anchor, active, version });
  });
}
