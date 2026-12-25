import { randomUUID } from 'node:crypto';
import { CHUNK, validCatalog } from '../../shared/workspace.js';
import { snapshot } from './snapshot.js';

export function workspaceSession(socket, state) {
  let published;
  const host = () => state().phase === 'active' && state().self === state().host;
  const guest = id => state().phase === 'active' && !host() && id && state().workspace === id;

  socket.on('workspace:fetch', (input, reply) => {
    if (typeof reply !== 'function') return;
    if (!published || !host() || input?.id !== published.id || state().workspace !== published.id ||
        input.guest === state().self || !state().members.some(m => m.id === input.guest)) return reply(null);
    reply(published.read(input));
  });

  async function request(id, index, part) {
    if (!guest(id)) throw new Error('Sharing ended');
    const data = await socket.timeout(12_000).emitWithAck('workspace:read', { id, index, part });
    if (!guest(id) || data === null) throw new Error('Sharing ended');
    return data;
  }

  return {
    share(files) {
      if (!host() || state().workspace !== null || published) return;
      published = { id: randomUUID(), read: snapshot(files) };
      socket.emit('workspace:share', published.id);
    },
    stop() {
      published = undefined;
      if (host()) socket.emit('workspace:share', null);
    },
    async browse() {
      const id = state().workspace;
      const files = await request(id, -1, 0);
      if (!validCatalog(files)) throw new Error('Invalid file list');
      return {
        id, files,
        async read(index) {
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
