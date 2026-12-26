import { apply, difference, transform, validPacket, validText } from '../../shared/edit.js';
import { FILE_COUNT } from '../../shared/workspace.js';
import { originalPath, saveOriginal } from './snapshot.js';
import { createPresence } from './presence.js';

const encode = value => Buffer.from(value).toString('base64');
const decode = value => Buffer.from(value, 'base64').toString();
const operationBody = op => encode(JSON.stringify(op));
const normalized = file => file.data.toString().replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

export function createEditing(socket, state) {
  const documents = new Map();
  const presence = createPresence(socket, state, documents);
  const loading = new Map();
  let id;
  let originals;
  let disposed = false;

  const active = () => !disposed && id && state().phase === 'active' &&
    state().workspace === id && state().editable;
  const host = () => active() && state().self === state().host;

  function send(type, index, body, version, peer) {
    const packet = { id, type, index, version, peer, body };
    if (!active() || !validPacket(packet, id, FILE_COUNT)) throw new Error('Edit unavailable');
    socket.emit('edit:packet', packet);
  }

  function reset() {
    presence.reset();
    for (const entry of loading.values()) entry.fail();
    loading.clear();
    for (const doc of documents.values()) {
      clearTimeout(doc.timer);
      doc.listeners.clear();
    }
    documents.clear();
    originals = undefined;
    id = undefined;
  }

  function create(index, text, version) {
    if (!validText(text)) throw new Error('Unsupported live file');
    const doc = {
      index, version, text, base: text, savedText: text, history: [], queue: [], listeners: new Set(),
      get active() { return active() && documents.get(index) === doc; },
      get path() { return host() && doc.active ? originalPath(originals[index]) : undefined; },
      get pending() { return doc.queue.length > 0; },
      listen(callback) {
        doc.listeners.add(callback);
        return () => doc.listeners.delete(callback);
      },
      change(operation) {
        if (!doc.active || doc.failed) throw new Error('Editing stopped');
        const next = apply(doc.text, operation);
        if (next === doc.text) return;
        if (operationBody(operation).length > 28000) throw new Error('Edit too large');
        if (host()) return accept(doc, operation, doc.version, state().self);
        if (doc.queue.length >= 256) throw new Error('Too many unconfirmed changes');
        doc.queue.push(operation);
        doc.text = next;
        if (doc.queue.length === 1) transmit(doc);
        presence.emit(doc);
      },
      replace(value) { doc.change(difference(doc.text, value)); },
      async save(reviewedVersion, clean = () => true) {
        if (!host() || !doc.active || doc.failed || reviewedVersion !== doc.version) {
          throw new Error('Only the host can save the reviewed revision');
        }
        const reviewed = doc.text;
        const saved = await saveOriginal(originals[index], reviewed,
          () => doc.active && host() && reviewedVersion === doc.version && clean());
        doc.savedText = reviewed;
        return saved;
      },
    };
    presence.bind(doc);
    documents.set(index, doc);
    return doc;
  }

  function notify(doc, operation) {
    for (const callback of doc.listeners) callback(operation);
  }

  function fail(doc) {
    clearTimeout(doc.timer);
    doc.clearSelection();
    doc.failed = true;
    notify(doc, null);
  }

  function transmit(doc) {
    send('change', doc.index, operationBody(doc.queue[0]), doc.version);
    doc.timer = setTimeout(() => fail(doc), 15_000);
  }

  // The host serializes local and guest changes. Only an accepted revision
  // is forwarded, including to the sender as its acknowledgement.
  function accept(doc, operation, version, peer) {
    const start = version - (doc.version - doc.history.length);
    if (start < 0 || version > doc.version) throw new Error('Revision expired');
    apply(doc.history[start]?.base ?? doc.text, operation);
    for (let i = start; i < doc.history.length; i++) {
      operation = transform(doc.history[i].operation, operation)[1];
    }
    const next = apply(doc.text, operation);
    send('commit', doc.index, operationBody(operation), doc.version + 1, peer);
    record(doc, operation, next);
    doc.text = next;
    if (peer !== state().self) notify(doc, operation);
    presence.emit(doc);
  }

  function record(doc, operation, next) {
    doc.history.push({ base: doc.base, operation });
    if (doc.history.length > 96) doc.history.shift();
    presence.commit(doc, operation);
    doc.version++;
    doc.base = next;
  }

  function receive(doc, packet) {
    if (packet.version !== doc.version + 1) throw new Error('Missing revision');
    let operation = JSON.parse(decode(packet.body));
    record(doc, operation, apply(doc.base, operation));
    if (packet.peer === state().self) {
      clearTimeout(doc.timer);
      if (!doc.queue.length) throw new Error('Unknown change');
      doc.queue.shift();
      if (doc.queue.reduce(apply, doc.base) !== doc.text) throw new Error('Revision mismatch');
      if (doc.queue.length) transmit(doc);
    } else {
      // Include edits typed after the outstanding change in the rebase.
      for (let i = 0; i < doc.queue.length; i++) {
        [operation, doc.queue[i]] = transform(operation, doc.queue[i]);
      }
      doc.text = apply(doc.text, operation);
      notify(doc, operation);
    }
    presence.emit(doc);
  }

  socket.on('edit:packet', packet => {
    if (!active() || !validPacket(packet, id, FILE_COUNT)) return;
    const { type, index, body, version, peer } = packet;
    const doc = documents.get(index);
    if (host()) {
      if (!state().members.some(member => member.id === peer && peer !== state().self)) return;
      try {
        if (!doc) throw new Error('Unknown file');
        if (type === 'open') send('sync', index, encode(doc.text), doc.version, peer);
        if (type === 'change') accept(doc, JSON.parse(decode(body)), version, peer);
      } catch {
        send('reject', index, undefined, undefined, peer);
      }
      return;
    }
    try {
      if (type === 'reject') throw new Error('Edit refused');
      if (type === 'sync' && loading.has(index)) {
        loading.get(index).finish(create(index, decode(body), version));
      } else if (type === 'commit' && doc && !doc.failed) receive(doc, packet);
    } catch {
      loading.get(index)?.fail();
      if (doc) fail(doc);
    }
  });

  return {
    drafts() {
      if (!host()) return [];
      return [...documents.values()].filter(doc => doc.text !== doc.savedText)
        .map(doc => ({ path: originals[doc.index].path, text: doc.text }));
    },
    unsaved() {
      return Boolean(host() && [...documents.values()].some(doc => doc.text !== doc.savedText));
    },
    prepare(shareId, files) {
      const values = files.map(normalized);
      if (!values.every(validText)) throw new Error('Unsupported live file');
      reset();
      id = shareId;
      originals = files;
      values.forEach((text, index) => create(index, text, 0));
    },
    sync() {
      presence.sync();
      if (id && !active() && !originals) reset();
      if (!disposed && state().editable && state().self !== state().host) id = state().workspace;
    },
    async open(index) {
      if (!active() || !Number.isInteger(index) || index < 0 || index >= FILE_COUNT) {
        throw new Error('Editing unavailable');
      }
      if (documents.has(index)) return documents.get(index);
      if (host()) throw new Error('Unknown file');
      if (!loading.has(index)) {
        const { promise, resolve, reject } = Promise.withResolvers();
        const timer = setTimeout(() => finish(), 12_000);
        function finish(value) {
          clearTimeout(timer);
          loading.delete(index);
          if (value) resolve(value);
          else reject(new Error('Live file unavailable'));
        }
        loading.set(index, { promise, finish, fail: () => finish() });
        send('open', index);
      }
      return loading.get(index).promise;
    },
    reset,
    dispose() { disposed = true; reset(); },
  };
}
