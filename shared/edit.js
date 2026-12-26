import { validShare } from './workspace.js';

// Leave enough space for base64, Socket.IO framing and room metadata.
export const LIVE_BYTES = 16 * 1024;
export const MAX_PARTS = 1024;
export function validPacket(packet, id, count) {
  if (!validShare(id) || packet?.id !== id || !Number.isInteger(packet.index) ||
      packet.index < 0 || packet.index >= count) return false;
  const { type, body, version, peer } = packet;
  if (type === 'open' || type === 'reject') return body === undefined;
  return ['change', 'commit', 'sync'].includes(type) && Number.isSafeInteger(version) &&
    version >= 0 && typeof body === 'string' && body.length <= 28000 &&
    /^[a-zA-Z0-9+/]*={0,2}$/.test(body) && (peer === undefined || validShare(peer));
}

export function validText(text) {
  return typeof text === 'string' && text.isWellFormed() && !/[\r\0]/.test(text) &&
    Buffer.byteLength(text) <= LIVE_BYTES;
}

// Positive counts retain UTF-16 units, negative counts delete them and
// strings insert text. Each operation consumes exactly one base revision.
function append(parts, part) {
  if (!part) return;
  const last = parts.at(-1);
  if (typeof last === typeof part && (typeof part === 'string' || (last > 0) === (part > 0))) {
    parts[parts.length - 1] += part;
  } else parts.push(part);
}

export function difference(before, after) {
  let start = 0;
  let end = 0;
  while (start < before.length && before[start] === after[start]) start++;
  if (start && /[\uD800-\uDBFF]/.test(before[start - 1])) start--;
  while (end < Math.min(before.length, after.length) - start &&
         before.at(-end - 1) === after.at(-end - 1)) end++;
  if (end && /[\uDC00-\uDFFF]/.test(before.at(-end))) end--;
  return [start, start + end - before.length, after.slice(start, after.length - end), end].filter(Boolean);
}

export function apply(text, operation) {
  if (!Array.isArray(operation) || operation.length > MAX_PARTS) throw new Error('Invalid operation');
  let offset = 0;
  let output = '';
  for (const part of operation) {
    if (typeof part === 'string' && part && validText(part)) output += part;
    else if (Number.isInteger(part) && part && offset + Math.abs(part) <= text.length) {
      if (part > 0) output += text.slice(offset, offset + part);
      offset += Math.abs(part);
      if (/[\uDC00-\uDFFF]/.test(text[offset] || '')) throw new Error('Invalid offset');
    } else throw new Error('Invalid operation');
  }
  if (offset !== text.length || !validText(output)) throw new Error('Unsupported revision');
  return output;
}

// Rebase concurrent operations in both directions. The host's already
// accepted operation wins insertion ties. Overlapping deletes run just once.
export function transform(first, second) {
  const a = first.slice(), b = second.slice();
  const left = [], right = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    const x = a[i], y = b[j];
    if (typeof x === 'string') {
      append(left, x);
      append(right, x.length);
      i++;
    } else if (typeof y === 'string') {
      append(left, y.length);
      append(right, y);
      j++;
    } else {
      if (!x || !y) throw new Error('Mismatched revisions');
      const n = Math.min(Math.abs(x), Math.abs(y));
      if (y > 0) append(left, Math.sign(x) * n);
      if (x > 0) append(right, Math.sign(y) * n);
      a[i] -= Math.sign(x) * n;
      b[j] -= Math.sign(y) * n;
      if (!a[i]) i++;
      if (!b[j]) j++;
    }
  }
  return [left, right];
}
