import { registerTerminal } from './terminal.js';
import { randomInt, randomUUID } from 'node:crypto';
import { DEFAULT_MEDIA, MAX_PARTICIPANTS, ROOM_CODE_LENGTH, SERVER_STOPPING } from '../shared/constants.js';
import { formatRoomCode, reviewSetup } from '../shared/setup.js';
import { registerVoice } from './voice.js';
import { registerWorkspace } from './workspace.js';
import { registerSocial, clearPresence } from './social.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const full = 'Room is full (4/4).';
const generate = () => formatRoomCode(Array.from({ length: ROOM_CODE_LENGTH },
  () => alphabet[randomInt(alphabet.length)]).join(''));

export function registerRooms(io, { requestTimeout = 60_000 } = {}) {
  const rooms = new Map();
  let stopping = false;

  function publish(room) {
    const describe = ({ id, name }) => ({ id, name });
    const members = Array.from(room.members.values(), person => ({
      ...describe(person), color: person.color, voice: person.voice ?? null,
    }));
    for (const member of room.members.values()) {
      member.socket.emit('room:state', {
        phase: 'active', code: room.code, self: member.id,
        host: room.host.id, members, workspace: room.workspace, terminal: room.terminal,
        editable: Boolean(room.editCount), social: true, canRemove: member === room.host,
        requests: member === room.host ? Array.from(room.pending.values(), describe) : [],
      });
    }
  }

  function close(person, reason) {
    clearTimeout(person.timer);
    person.room = null;
    if (person.socket.connected) {
      person.socket.emit('room:closed', reason);
      person.socket.disconnect(true);
    }
  }

  function remove(room, person, reason) {
    clearPresence(person);
    room.pending.delete(person.id);
    if (room.members.delete(person.id)) room.terminal = null;
    close(person, reason);
  }

  function depart(person) {
    const room = person.room;
    if (!room) return;
    if (room.host === person) {
      rooms.delete(room.code);
      for (const peer of [...room.members.values(), ...room.pending.values()]) {
        close(peer, 'The host ended the room.');
      }
    } else {
      remove(room, person, 'You left the room.');
      publish(room);
    }
  }

  io.on('connection', socket => {
    if (stopping) return socket.disconnect(true);
    // Membership and privileges belong to this connection, never to a supplied ID.
    const person = { socket, id: randomUUID(), room: null };
    registerVoice(person, publish);
    registerWorkspace(person, publish);
    registerSocial(person);
    registerTerminal(person, publish);
    person.timer = setTimeout(() => close(person, 'Setup timed out.'), 15_000);
    socket.on('disconnect', () => {
      clearTimeout(person.timer);
      depart(person);
    });

    socket.once('room:enter', input => {
      clearTimeout(person.timer);
      const { setup } = reviewSetup({ ...input, ...DEFAULT_MEDIA });
      if (!setup) return close(person, 'Invalid name or room code.');
      person.name = setup.name;
      if (setup.mode === 'create') {
        person.color = 0;
        let code;
        do { code = generate(); } while (rooms.has(code));
        const room = {
          code, host: person, members: new Map([[person.id, person]]), pending: new Map(), workspace: null, terminal: null,
        };
        rooms.set(code, room);
        person.room = room;
        return publish(room);
      }

      const room = rooms.get(setup.code);
      if (!room) return close(person, 'Room not found. Check the code and server.');
      if (room.members.size >= MAX_PARTICIPANTS) return close(person, full);
      if (room.pending.size >= 8) return close(person, 'Too many requests. Try again later.');
      person.room = room;
      room.pending.set(person.id, person);
      person.timer = setTimeout(() => {
        remove(room, person, 'The host did not respond in time.');
        publish(room);
      }, requestTimeout);
      socket.emit('room:state', { phase: 'waiting', code: room.code });
      publish(room);
    });

    socket.on('room:moderate', action => {
      const room = person.room;
      if (!room || room.host !== person) return;
      if (action?.decision === 'remove') {
        const member = room.members.get(action.id);
        if (!member || member === person) return;
        remove(room, member, 'The host removed you from this room.');
        return publish(room);
      }
      const target = room.pending.get(action?.id);
      if (!target) return;
      if (action.decision === 'deny') {
        remove(room, target, 'The host declined your request.');
      } else if (action.decision === 'approve') {
        // Check and consume the seat synchronously, with no asynchronous gap.
        if (room.members.size >= MAX_PARTICIPANTS) return remove(room, target, full);
        room.pending.delete(target.id);
        clearTimeout(target.timer);
        const used = new Set([...room.members.values()].map(member => member.color));
        target.color = 1;
        while (used.has(target.color)) target.color++;
        room.terminal = null;
        room.members.set(target.id, target);
        if (room.members.size === MAX_PARTICIPANTS) {
          for (const other of room.pending.values()) remove(room, other, full);
        }
      } else return;
      publish(room);
    });
  });

  // Revoke every session before closing the transport. A host going offline
  // during shutdown must not turn a restart into an ordinary host departure.
  return function shutdown() {
    stopping = true;
    for (const room of rooms.values()) {
      for (const person of [...room.members.values(), ...room.pending.values()]) {
        close(person, SERVER_STOPPING);
      }
    }
    rooms.clear();
  };
}
