import { validOutput } from '../shared/terminal.js';
import { validShare } from '../shared/workspace.js';
import { budget } from './social.js';

export function registerTerminal(person, publish) {
  const { socket } = person;
  const control = budget(6, 10000);
  const output = budget(24, 1000);
  socket.on('terminal:share', (input, reply) => {
    if (typeof reply !== 'function') return;
    const room = person.room;
    if (room?.host !== person) return reply(false);
    if (input?.stop && input.stop === room.terminal) {
      room.terminal = null;
    } else {
      // A new admission between the confirmation and this packet invalidates consent.
      const audience = input?.members;
      if (!control() || room.terminal || !validShare(input?.id) || !Array.isArray(audience) ||
          room.members.size < 2 || audience.length !== room.members.size ||
          ![...room.members.keys()].every(id => audience.includes(id))) return reply(false);
      room.terminal = input.id;
    }
    publish(room);
    reply(true);
  });
  socket.on('terminal:output', (frame, reply) => {
    if (typeof reply !== 'function') return;
    const room = person.room;
    if (room?.host !== person || !room.terminal || room.terminal !== frame?.id ||
        !output() || !validOutput(frame.text)) return reply(false);
    for (const member of room.members.values()) {
      if (member !== person) member.socket.emit('terminal:output', { id: room.terminal, text: frame.text });
    }
    reply(true);
  });
}
