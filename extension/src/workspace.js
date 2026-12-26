import { randomUUID } from 'node:crypto';
import { CHUNK, validCatalog } from '../../shared/workspace.js';
import { snapshot } from './snapshot.js';
import { createEditing } from './editing.js';

export function workspaceSession(socket, state) {
  let published;
  const editing = createEditing(socket, state);
  const host = () => state().phase === 'active' && state().self === state().host;
  const guest = id => state().phase === 'active' && !host() && id && state().workspace === id;

  socket.on('workspace:fetch', (input, reply) => {
    if (typeof reply !== 'function') return;
    if (!published || !host() || input?.id !== published.id || state().workspace !== published.id ||
        input.guest === state().self || !state().members.some(m => m.id === input.guest)) return reply(null);
    reply(state().editable && input.index !== -1 ? null : published.read(input));
  });

  async function request(id, index, part) {
    if (!guest(id)) throw new Error('Sharing ended');
    const data = await socket.timeout(12_000).emitWithAck('workspace:read', { id, index, part });
    if (!guest(id) || data === null) throw new Error('Sharing ended');
    return data;
  }

  return {
    unsaved: editing.unsaved,
    drafts: editing.drafts,
    sync: editing.sync,
    dispose: editing.dispose,
    share(files, editable = false) {
      if (!host() || state().workspace !== null || published) return;
      if (editable && state().editable !== false) throw new Error('Editing unsupported');
      const id = randomUUID();
      const read = snapshot(files);
      if (editable) editing.prepare(id, files);
      published = { id, read };
      socket.emit('workspace:share', id, editable ? files.length : 0);
    },
    stop() {
      editing.reset();
      published = undefined;
      if (host()) socket.emit('workspace:share', null);
    },
    async browse() {
      const id = state().workspace;
      const editable = Boolean(state().editable);
      const files = host() && editable && published?.id === id
        ? published.read({ id, index: -1, part: 0 })
        : await request(id, -1, 0);
      if (!validCatalog(files)) throw new Error('Invalid file list');
      async function open(index) {
        if (!editable || !Number.isInteger(index) || !files[index] || state().workspace !== id) {
          throw new Error('File unavailable');
        }
        return editing.open(index);
      }
      return {
        id, files, editable, open,
        async read(index) {
          if (editable) return Buffer.from((await open(index)).text);
          if (!guest(id) || !Number.isInteger(index) || !files[index]) throw new Error('File unavailable');
          const { size } = files[index];
          const bytes = Buffer.alloc(size);
          for (let offset = 0; offset < size; offset += CHUNK) {
            const data = await request(id, index, offset / CHUNK);
            if (typeof data !== 'string' || data.length > CHUNK * 4 / 3) throw new Error('Invalid data');
            const chunk = Buffer.from(data, 'base64');
            if (chunk.length !== Math.min(CHUNK, size - offset)) throw new Error('Invalid chunk');
            chunk.copy(bytes, offset);
          }
          return bytes;
        },
      };
    },
  };
}
