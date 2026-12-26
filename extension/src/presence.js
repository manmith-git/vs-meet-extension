import { moveSelection, validSelection } from '../../shared/social.js';

function fits(text, selection) {
  return validSelection(selection) && [selection.anchor, selection.active].every(offset =>
    offset <= text.length && !/[\uDC00-\uDFFF]/.test(text[offset] || ''));
}

// Keep remote positions in confirmed document coordinates. Only project them
// through the optimistic queue when displaying the local copy.
export function createPresence(socket, state, documents) {
  let local;
  const current = packet => state().social && state().editable && state().workspace === packet?.id;
  const emit = doc => {
    for (const listener of doc.positionListeners) listener();
  };

  function broadcast() {
    const { doc, anchor, active } = local;
    socket.emit('presence:set', {
      id: state().workspace, index: doc.index, selection: { anchor, active, version: doc.version },
    });
  }

  function clear(doc) {
    if (!local || local.doc !== doc) return;
    if (doc.active) socket.emit('presence:set', { id: state().workspace, selection: null });
    local = undefined;
  }

  socket.on('presence:refresh', packet => {
    if (current(packet) && local?.doc.active && local.doc.index === packet.index) broadcast();
  });

  socket.on('presence:update', packet => {
    if (!current(packet)) return;
    const { index, peer, selection } = packet;
    const doc = documents.get(index);
    if (!doc?.active || doc.failed || peer === state().self ||
        !state().members.some(member => member.id === peer)) return;
    if (selection === null) {
      if (doc.positions.delete(peer)) emit(doc);
      return;
    }
    if (!selection || !validSelection(selection)) return;
    const start = doc.history.length - (doc.version - selection.version);
    if (start < 0 || start > doc.history.length || !fits(doc.history[start]?.base ?? doc.base, selection)) return;
    let range = { anchor: selection.anchor, active: selection.active };
    for (let i = start; i < doc.history.length; i++) {
      range = moveSelection(range, doc.history[i].operation);
    }
    doc.positions.set(peer, range);
    emit(doc);
  });

  return {
    bind(doc) {
      doc.positions = new Map();
      doc.positionListeners = new Set();
      doc.onPresence = listener => {
        doc.positionListeners.add(listener);
        return () => doc.positionListeners.delete(listener);
      };
      doc.cursors = () => {
        if (!doc.active || doc.failed) return [];
        return state().members.flatMap(({ id, name, color }) => {
          const range = doc.positions.get(id);
          return range ? [{ id, name, color, ...doc.queue.reduce(moveSelection, range) }] : [];
        });
      };
      doc.select = (anchor, active) => {
        if (!state().social || !doc.active || doc.failed || doc.pending ||
            !fits(doc.base, { anchor, active, version: doc.version })) return false;
        if (local?.doc === doc && local.anchor === anchor && local.active === active) return true;
        local = { doc, anchor, active };
        broadcast();
        return true;
      };
      doc.clearSelection = () => clear(doc);
    },
    commit(doc, operation) {
      for (const [peer, range] of doc.positions) doc.positions.set(peer, moveSelection(range, operation));
      if (local?.doc === doc) local = moveSelection(local, operation);
    },
    emit,
    sync() {
      const members = new Set(state().members?.map(member => member.id));
      for (const doc of documents.values()) {
        for (const peer of doc.positions.keys()) {
          if (!members.has(peer)) {
            doc.positions.delete(peer);
            emit(doc);
          }
        }
      }
    },
    reset() {
      local = undefined;
      for (const doc of documents.values()) {
        doc.positions.clear();
        doc.positionListeners.clear();
      }
    },
  };
}
