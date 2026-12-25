import { createMesh } from './mesh.js';

const element = id => document.getElementById(id);
const token = location.hash.slice(1);
history.replaceState(null, '', '/');
const socket = io({ auth: { token }, transports: ['websocket'], reconnection: false });
const status = new Map();
const videos = new Map();
const tiles = new Map();
let mesh;
let config;
let roster;
let ended = false;

// Keep the video elements mounted while other participants change state.
function draw() {
  if (!roster || ended) return;
  const { self, people } = roster;
  element('count').textContent = people.length + ' / 4';
  element('summary').textContent = people.length === 1 ? 'Waiting for others to join' : 'In call';
  for (const [id, tile] of tiles) {
    if (people.some(p => p.id === id)) continue;
    tile.querySelector('video').srcObject = null;
    tile.remove();
    tiles.delete(id);
    status.delete(id);
    videos.delete(id);
  }
  for (const person of people) {
    const { id, name } = person;
    const local = id === self;
    const live = local ? Boolean(mic.track) : !person.muted;
    let tile = tiles.get(id);
    if (!tile) {
      tile = element('person').content.firstElementChild.cloneNode(true);
      tile.classList.toggle('local', local);
      tile.querySelector('.avatar').textContent = Array.from(name)[0]?.toUpperCase();
      tile.querySelector('bdi').textContent = name + (local ? ' (you)' : '');
      tiles.set(id, tile);
      element('people').append(tile);
    }
    const video = tile.querySelector('video');
    const source = local ? camera.track : person.camera && videos.get(id);
    if (source && source !== video.srcObject?.getVideoTracks()[0]) {
      video.srcObject = new MediaStream([source]);
    } else if (!source && video.srcObject) {
      video.srcObject = null;
    }
    tile.classList.toggle('show-video', Boolean(source));
    tile.classList.toggle('live', live);
    const state = local ? 'This device' : status.get(id) || 'Connecting';
    tile.querySelector('small').textContent = state + ' · ' + (live ? 'Mic on' : 'Muted');
  }
}

function device(buttonId, constraints, startLabel, stopLabel, label, sendTrack, announce) {
  const button = element(buttonId);
  let track = null;
  let generation = 0;

  function stop() {
    generation++;
    track?.stop();
    track = null;
    if (mesh) sendTrack(null).catch(() => {});
    if (socket.connected) announce(false);
    button.disabled = ended;
    button.querySelector('span').textContent = startLabel;
    button.classList.remove('live');
    draw();
  }

  async function start() {
    const request = ++generation;
    button.disabled = true;
    element('notice').textContent = 'Allow access to your ' + label.toLowerCase() + '.';
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      // The user may have left while the browser was asking for permission.
      if (request !== generation) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      track = stream.getTracks()[0];
      track.onended = () => {
        if (request !== generation) return;
        stop();
        element('notice').textContent = label + ' disconnected. Try again when ready.';
      };
      await sendTrack(track);
      if (request !== generation) return;
      announce(true);
      element('notice').textContent = '';
      button.disabled = false;
      button.querySelector('span').textContent = stopLabel;
      button.classList.add('live');
      draw();
    } catch {
      if (request !== generation) return;
      stop();
      element('notice').textContent = label + ' unavailable. Check permissions or move the call to your browser.';
    }
  }

  button.onclick = () => track ? stop() : start();
  return { stop, get track() { return track; } };
}

const mic = device('mic', {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: false,
}, 'Unmute', 'Mute', 'Microphone', track => mesh.setMicrophone(track),
  enabled => socket.emit('muted', !enabled));
const camera = device('camera', {
  video: { width: { ideal: 640, max: 960 }, height: { ideal: 360, max: 540 },
    frameRate: { ideal: 20, max: 24 }, facingMode: 'user' },
  audio: false,
}, 'Start video', 'Stop video', 'Camera', track => mesh.setCamera(track),
  enabled => socket.emit('camera', enabled));

function end() {
  if (ended) return;
  ended = true;
  mic.stop();
  camera.stop();
  mesh?.close();
  socket.disconnect();
  for (const tile of tiles.values()) tile.querySelector('video').srcObject = null;
  tiles.clear();
  videos.clear();
  element('controls').hidden = true;
  element('people').replaceChildren();
  element('count').textContent = 'Offline';
  element('summary').textContent = 'Call ended';
  element('notice').textContent = 'Return to the VS Meet sidebar to join again.';
}

socket.on('config', value => { config = value; });
socket.on('roster', next => {
  roster = next;
  if (!mesh) {
    mesh = createMesh(roster.self, config, data => socket.emit('signal', data),
      (id, message) => { status.set(id, message); draw(); },
      () => { element('listen').hidden = false; },
      (id, track) => {
        if (track) videos.set(id, track);
        else videos.delete(id);
        draw();
      });
    element('mic').disabled = element('camera').disabled = false;
  }
  mesh.update(next.people);
  draw();
});
socket.on('mute', mic.stop);
socket.on('stopCamera', camera.stop);
socket.on('signal', data => mesh?.receive(data));
socket.on('disconnect', end);
socket.on('connect_error', end);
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
