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
      if (track || !element('notice').textContent.includes('unavailable') || !socket.connected) return;
      console.log('VS_MEET_CHECK denied');
      element('mic').click();
    }
  }
  if (track) input = track;
  if (input?.readyState === 'ended') {
    clearInterval(checkTimer);
    console.log('VS_MEET_CHECK stopped');
    return;
  }
  if (restarted || connections.length !== 3) return;
  const stats = await Promise.all(connections.map(pc => pc.getStats()));
  const energy = stats.map(report => [...report.values()].find(s => s.type === 'inbound-rtp' &&
    s.kind === 'audio' && s.packetsReceived > 5)?.totalAudioEnergy);
  if (!baseline && energy.every(e => e > 0)) {
    baseline = { energy, credentials: connections.map(credentials) };
    console.log('VS_MEET_CHECK heard');
    // Each answerer asks the corresponding offerer for a real ICE restart.
    setTimeout(() => {
      for (const { id } of roster.people) {
        if (id < roster.self) socket.emit('signal', { from: roster.self, to: id, data: { type: 'restart' } });
      }
    }, 2000);
  }
  if (baseline && connections.every((pc, i) => pc.connectionState === 'connected' &&
      credentials(pc) !== baseline.credentials[i] && energy[i] > baseline.energy[i])) {
    restarted = true;
    console.log('VS_MEET_CHECK restarted');
  }
}, 300);
