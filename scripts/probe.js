// Prepended only to the disposable headless test page. The browser runs with
// synthetic inputs and silent playback. Never log signaling data or URLs.
const [fragment, ...others] = location.hash.split(',');
history.replaceState(null, '', '/' + fragment);
for (const encoded of others) window.open(decodeURIComponent(encoded), '_blank', 'noopener');
const connections = [];
const NativePeer = window.RTCPeerConnection;
window.RTCPeerConnection = class extends NativePeer {
  constructor(settings) {
    super(settings);
    connections.push(this);
  }
};
let input;
let lens;
let cameraOff;
let videoReleased = false;
let audioStopped = false;
let started = false;
let baseline;
let restarted = false;
const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
// Simulate a denied prompt on the first tab, followed by an explicit retry.
if (others.length) navigator.mediaDevices.getUserMedia = async () => {
  navigator.mediaDevices.getUserMedia = getMedia;
  throw new DOMException('Denied', 'NotAllowedError');
};
const credentials = pc => pc.localDescription?.sdp.match(/a=ice-ufrag:(\S+)/)?.[1];
const checkTimer = setInterval(async () => {
  if (!started && !element('mic').disabled && !ended) {
    started = true;
    console.log('VS_MEET_CHECK ready');
    element('mic').click();
    if (others.length) {
      await new Promise(resolve => setTimeout(resolve, 50));
      if (mic.track || !element('notice').textContent.includes('unavailable') || !socket.connected) return;
      console.log('VS_MEET_CHECK denied');
      element('mic').click();
    }
    element('camera').click();
  }
  if (mic.track) input = mic.track;
  if (camera.track) lens = camera.track;
  if (!audioStopped && input?.readyState === 'ended') {
    audioStopped = true;
    console.log('VS_MEET_CHECK stopped');
  }
  if (!videoReleased && lens?.readyState === 'ended') {
    videoReleased = true;
    console.log('VS_MEET_CHECK released');
  }
  if (ended) {
    clearInterval(checkTimer);
    return;
  }
  if (connections.length !== 3) return;
  const stats = await Promise.all(connections.map(pc => pc.getStats()));
  const frames = stats.map(report => [...report.values()].find(s => s.type === 'inbound-rtp' &&
    s.kind === 'video')?.framesDecoded);
  const energy = stats.map(report => [...report.values()].find(s => s.type === 'inbound-rtp' &&
    s.kind === 'audio' && s.packetsReceived > 5)?.totalAudioEnergy);
  if (restarted) {
    if (document.querySelectorAll('.show-video').length !== 3 || !input || input.readyState !== 'live') return;
    if (!cameraOff) cameraOff = energy;
    if (energy.every((e, i) => e > cameraOff[i])) {
      console.log('VS_MEET_CHECK continuous');
      cameraOff = [Infinity, Infinity, Infinity];
    }
    return;
  }
  const playing = [...document.querySelectorAll('.show-video video')].filter(v => v.videoWidth > 0);
  if (!baseline && playing.length === 4 && frames.every(n => n > 2) && energy.every(e => e > 0)) {
    baseline = { energy, frames, credentials: connections.map(credentials) };
    console.log('VS_MEET_CHECK heard');
    // Each answerer asks the corresponding offerer for a real ICE restart.
    setTimeout(() => {
      for (const { id } of roster.people) {
        if (id < roster.self) socket.emit('signal', { from: roster.self, to: id, data: { type: 'restart' } });
      }
    }, 2000);
  }
  if (baseline && connections.every((pc, i) => pc.connectionState === 'connected' &&
      credentials(pc) !== baseline.credentials[i] && energy[i] > baseline.energy[i] &&
      frames[i] > baseline.frames[i])) {
    restarted = true;
    console.log('VS_MEET_CHECK restarted');
  }
}, 300);
