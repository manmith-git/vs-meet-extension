// Reserve both media channels even when both participants are listening only.
// The lower voice ID always offers, including after an ICE failure.
export function createMesh(self, config, send, onStatus, onBlocked, onVideo) {
  const peers = new Map();
  const tracks = { audio: null, video: null };

  async function setTrack(kind, track) {
    tracks[kind] = track;
    await Promise.all(Array.from(peers.values(), peer => peer.senders[kind]?.replaceTrack(track)));
  }

  function connect(id) {
    const pc = new RTCPeerConnection(config);
    const audio = new Audio();
    const initiator = self < id;
    const peer = { pc, audio, senders: {}, queue: Promise.resolve(), pending: [], attempts: 0 };
    peers.set(id, peer);
    const active = () => peers.get(id) === peer;
    const emit = data => { if (active()) send({ from: self, to: id, data }); };

    function enqueue(task) {
      peer.queue = peer.queue.then(() => active() && task()).catch(() => {
        if (active()) onStatus(id, 'Connection error');
      });
    }

    async function offer(restart) {
      if (pc.signalingState !== 'stable') return;
      for (const kind of Object.keys(tracks)) {
        if (peer.senders[kind]) continue;
        peer.senders[kind] = pc.addTransceiver(kind, { direction: 'sendrecv' }).sender;
        await peer.senders[kind].replaceTrack(tracks[kind]);
      }
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }));
      emit(pc.localDescription.toJSON());
    }

    function retry() {
      if (!active() || peer.timer) return;
      if (peer.attempts >= 3) return onStatus(id, 'Rejoin call to retry');
      onStatus(id, 'Reconnecting');
      peer.timer = setTimeout(() => {
        peer.timer = null;
        if (!active() || pc.connectionState === 'connected') return;
        peer.attempts++;
        if (initiator) enqueue(() => offer(true));
        else emit({ type: 'restart' });
        retry();
      }, peer.attempts === 0 ? 2500 : 9000);
    }

    peer.receive = data => enqueue(async () => {
      if (data.type === 'restart') {
        if (initiator && pc.signalingState === 'stable') await offer(true);
        return;
      }
      if (data.type === 'offer' || data.type === 'answer') {
        if (initiator !== (data.type === 'answer')) return;
        await pc.setRemoteDescription(data);
        if (!initiator) {
          for (const channel of pc.getTransceivers()) {
            const kind = channel.receiver.track.kind;
            if (!Object.hasOwn(tracks, kind) || peer.senders[kind]) continue;
            channel.direction = 'sendrecv';
            peer.senders[kind] = channel.sender;
            await channel.sender.replaceTrack(tracks[kind]);
          }
          await pc.setLocalDescription(await pc.createAnswer());
          emit(pc.localDescription.toJSON());
        }
        for (const candidate of peer.pending.splice(0)) await pc.addIceCandidate(candidate);
      } else if (pc.remoteDescription) {
        await pc.addIceCandidate(data);
      } else if (peer.pending.length < 64) {
        peer.pending.push(data);
      }
    });

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) emit(candidate.toJSON());
    };
    pc.ontrack = ({ track }) => {
      if (!active()) return;
      if (track.kind === 'video') {
        const show = () => { if (active()) onVideo(id, track.muted || track.readyState === 'ended' ? null : track); };
        track.onunmute = track.onmute = track.onended = show;
        show();
        return;
      }
      audio.srcObject = new MediaStream([track]);
      audio.play().catch(() => { if (active()) onBlocked(); });
    };
    pc.onconnectionstatechange = () => {
      if (!active()) return;
      if (pc.connectionState === 'connected') {
        clearTimeout(peer.timer);
        peer.timer = null;
        peer.attempts = 0;
        onStatus(id, 'Connected');
      } else if (['failed', 'disconnected'].includes(pc.connectionState)) {
        retry();
      }
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') retry();
    };
    if (initiator) enqueue(() => offer(false));
  }

  function update(people) {
    const ids = new Set(people.map(p => p.id));
    for (const [id, peer] of peers) {
      if (ids.has(id)) continue;
      peers.delete(id);
      clearTimeout(peer.timer);
      peer.pc.close();
      peer.audio.pause();
      peer.audio.srcObject = null;
    }
    for (const id of ids) {
      if (id !== self && !peers.has(id)) connect(id);
    }
  }

  return {
    update,
    receive({ from, to, data }) {
      if (to === self) peers.get(from)?.receive(data);
    },
    setMicrophone: track => setTrack('audio', track),
    setCamera: track => setTrack('video', track),
    play() {
      return Promise.all(Array.from(peers.values(), p => p.audio.srcObject && p.audio.play()));
    },
    close() { update([]); tracks.audio = tracks.video = null; },
  };
}
