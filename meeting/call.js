import { createMesh } from './mesh.js';

const element = id => document.getElementById(id);
const token = location.hash.slice(1);
history.replaceState(null, '', '/');
const socket = io({ auth: { token }, transports: ['websocket'], reconnection: false });
const status = new Map();
let mesh;
let config;
let roster;
let track;
let ended = false;
let captureId = 0;

function draw() {
  const { self, people } = roster;
  element('count').textContent = people.length + ' / 4';
  element('summary').textContent = people.length === 1
    ? 'Waiting for others to join voice' : 'Voice room';
  const tiles = people.map(person => {
    const local = person.id === self;
    const live = local ? Boolean(track) : !person.muted;
    const tile = element('person').content.firstElementChild.cloneNode(true);
    tile.classList.toggle('live', live);
    tile.querySelector('.avatar').textContent = Array.from(person.name)[0]?.toUpperCase();
    tile.querySelector('bdi').textContent = person.name + (local ? ' (you)' : '');
    const state = local ? 'This device' : status.get(person.id) || 'Connecting';
    tile.querySelector('small').textContent = state + ' · ' + (live ? 'Mic on' : 'Muted');
    return tile;
  });
  element('people').replaceChildren(...tiles);
}

function mute() {
  captureId++;
  track?.stop();
  track = undefined;
  mesh?.setMicrophone(null).catch(() => {});
  if (socket.connected) socket.emit('muted', true);
  element('mic').disabled = ended;
  element('mic').textContent = 'Unmute';
  element('mic').classList.remove('live');
  if (roster && !ended) draw();
}

async function unmute() {
  const request = ++captureId;
  element('mic').disabled = true;
  element('notice').textContent = 'Allow microphone access to speak.';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    if (request !== captureId) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    track = stream.getAudioTracks()[0];
    track.onended = () => {
      if (request !== captureId) return;
      mute();
      element('notice').textContent = 'Microphone disconnected. Unmute to try again.';
    };
    await mesh.setMicrophone(track);
    if (request !== captureId) return;
    socket.emit('muted', false);
    element('notice').textContent = '';
    element('mic').disabled = false;
    element('mic').textContent = 'Mute';
    element('mic').classList.add('live');
    draw();
  } catch {
    if (request !== captureId) return;
    mute();
    element('notice').textContent = 'Microphone unavailable. Check permissions or open voice in your browser. You can still listen.';
  }
}

function end() {
  if (ended) return;
  ended = true;
  mute();
  mesh?.close();
  socket.disconnect();
  element('controls').hidden = true;
  element('people').replaceChildren();
  element('count').textContent = 'Offline';
  element('summary').textContent = 'Voice disconnected';
  element('notice').textContent = 'Return to the VS Meet sidebar to join voice again.';
}

socket.on('config', value => { config = value; });
socket.on('roster', next => {
  roster = next;
  if (!mesh) {
    mesh = createMesh(roster.self, config, data => socket.emit('signal', data),
      (id, message) => { status.set(id, message); draw(); },
      () => { element('listen').hidden = false; });
    element('mic').disabled = false;
  }
  for (const id of status.keys()) {
    if (!next.people.some(p => p.id === id)) status.delete(id);
  }
  mesh.update(next.people);
  draw();
});
socket.on('mute', mute);
socket.on('signal', data => mesh?.receive(data));
socket.on('disconnect', end);
socket.on('connect_error', end);
element('mic').onclick = () => track ? mute() : unmute();
element('leave').onclick = end;
element('listen').onclick = async () => {
  try {
    await mesh.play();
    element('listen').hidden = true;
  } catch {
    element('notice').textContent = 'Check audio playback permissions and try again.';
  }
};
window.addEventListener('pagehide', end);
