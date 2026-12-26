import { LIVE_BYTES } from './edit.js';

export const CHAT_LIMIT = 1000;
export const CHAT_HISTORY = 100;

export function chatText(value) {
  if (typeof value !== 'string' || value.length > CHAT_LIMIT || !value.isWellFormed() ||
      /[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)) return '';
  return value.trim();
}

export function validSelection({ anchor, active, version }) {
  return Number.isSafeInteger(version) && version >= 0 &&
    [anchor, active].every(n => Number.isInteger(n) && n >= 0 && n <= LIVE_BYTES);
}

// Retains and deletes consume the previous revision. Inserts at a caret
// move it right. At a selection's far boundary they stay outside the range.
function move(offset, operation, right) {
  let from = 0;
  let to = 0;
  for (const part of operation) {
    if (typeof part === 'string') {
      if (from < offset || (from === offset && right)) to += part.length;
    } else {
      const length = Math.abs(part);
      if (part > 0) to += Math.min(length, Math.max(0, offset - from));
      from += length;
    }
  }
  return to;
}

export function moveSelection(selection, operation) {
  const { anchor, active } = selection;
  return {
    ...selection,
    anchor: move(anchor, operation, anchor <= active),
    active: move(active, operation, active <= anchor),
  };
}
