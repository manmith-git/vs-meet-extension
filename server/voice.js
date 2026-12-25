import { randomUUID } from 'node:crypto';

// Limit signaling bursts per room socket. A peer can trickle many ICE candidates.
function budget(limit) {
  let start = Date.now();
  let count = 0;
  return () => {
    if (Date.now() - start >= 10_000) {
      start = Date.now();
      count = 0;
    }
    return ++count <= limit;
  };
}

function signalData(data) {
  if (data?.type === 'restart') return { type: 'restart' };
  if (['offer', 'answer'].includes(data?.type) &&
      typeof data.sdp === 'string' && data.sdp.length <= 24 * 1024) {
    return { type: data.type, sdp: data.sdp };
  }
  if (typeof data?.candidate === 'string' && data.candidate.length <= 1024 &&
      (data.sdpMid === null || typeof data.sdpMid === 'string') &&
      (data.sdpMLineIndex === null || Number.isInteger(data.sdpMLineIndex))) {
    const { candidate, sdpMid, sdpMLineIndex } = data;
    return { candidate, sdpMid, sdpMLineIndex };
  }
}

export function registerVoice(person, publish) {
  const { socket } = person;
  const admitted = () => person.room?.members.get(person.id) === person;
  const allowSignal = budget(240);
  const allowChange = budget(30);

  socket.on('voice:join', () => {
    if (!admitted() || person.voice) return;
    if (!allowChange()) return socket.emit('voice:busy');
    person.voice = { id: randomUUID(), muted: true, camera: false };
    publish(person.room);
  });
  socket.on('voice:leave', () => {
    if (!admitted() || !person.voice) return;
    person.voice = null;
    publish(person.room);
  });
  for (const [event, field] of [['voice:mute', 'muted'], ['voice:camera', 'camera']]) {
    socket.on(event, value => {
      if (!admitted() || !person.voice || typeof value !== 'boolean' ||
          value === person.voice[field]) return;
      if (!allowChange()) return socket.emit('voice:busy');
      person.voice[field] = value;
      publish(person.room);
    });
  }
  socket.on('voice:signal', message => {
    if (!admitted() || !person.voice || !allowSignal()) return;
    // IDs rotate on every voice join. Never relay stale offers into a new call.
    if (message?.from !== person.voice.id || typeof message.to !== 'string') return;
    const peer = [...person.room.members.values()].find(p => p.voice?.id === message.to);
    if (!peer || peer === person) return;
    const data = signalData(message.data);
    if (data) peer.socket.emit('voice:signal', { from: person.voice.id, to: peer.voice.id, data });
  });
}
