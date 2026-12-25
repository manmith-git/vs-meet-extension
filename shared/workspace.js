export const FILE_LIMIT = 128 * 1024;
export const SNAPSHOT_LIMIT = 2 * 1024 * 1024;
export const FILE_COUNT = 120;
export const CHUNK = 12 * 1024;
export const validShare = id => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);

export function safePath(path) {
  if (typeof path !== 'string' || !path || Buffer.byteLength(path) > 144) return false;
  const parts = path.split('/');
  return parts.length <= 16 && parts.every(name =>
    name && !name.startsWith('.') && !/[. ]$/.test(name) &&
    !/[\x00-\x1f\x7f\\:*?"<>|\u202a-\u202e\u2066-\u2069]/u.test(name) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name));
}

// The wire protocol addresses the approved snapshot by number, never by disk path.
export function validRead(input) {
  if (!validShare(input?.id)) return false;
  const { index, part } = input;
  return (index === -1 && part === 0) ||
    (Number.isInteger(index) && index >= 0 && index < FILE_COUNT &&
     Number.isInteger(part) && part >= 0 && part * CHUNK < FILE_LIMIT);
}

export function validCatalog(files) {
  if (!Array.isArray(files) || !files.length || files.length > FILE_COUNT) return false;
  let total = 0;
  const paths = new Set();
  for (const file of files) {
    if (!safePath(file?.path) || !Number.isInteger(file.size) ||
        file.size < 0 || file.size > FILE_LIMIT) return false;
    total += file.size;
    const path = file.path.toLowerCase();
    if (paths.has(path)) return false;
    paths.add(path);
  }
  return total <= SNAPSHOT_LIMIT && [...paths].every(path => {
    const parts = path.split('/');
    while (parts.length > 1) {
      parts.pop();
      if (paths.has(parts.join('/'))) return false;
    }
    return true;
  });
}
