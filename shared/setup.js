import { ROOM_CODE_LENGTH } from './constants.js';

const compact = new RegExp('^[A-Za-z0-9]{' + ROOM_CODE_LENGTH + '}$');
const grouped = /^[A-Za-z0-9]{3}([- ])[A-Za-z0-9]{3}\1[A-Za-z0-9]{3}$/;

export function formatRoomCode(input) {
  if (typeof input !== 'string') return null;
  const code = input.trim();
  if (!compact.test(code) && !grouped.test(code)) return null;
  return code.replace(/[- ]/g, '').toUpperCase().match(/.{3}/g).join('-');
}

// Both endpoints validate the shape. Only the server can grant admission.
export function reviewSetup(input) {
  if (!['create', 'join'].includes(input?.mode) ||
      typeof input.microphone !== 'boolean' || typeof input.camera !== 'boolean') {
    return { errors: { form: 'Check your setup and try again.' } };
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const code = input.mode === 'join' ? formatRoomCode(input.code) : null;
  const errors = {};
  if (!name) errors.name = 'Enter your display name.';
  else if (name.length > 40 || !name.isWellFormed() ||
      /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(name)) {
    errors.name = 'Use up to 40 characters on one line.';
  }
  if (input.mode === 'join' && !code) {
    errors.code = 'Use nine letters or digits, such as K7M-4XP-9QL.';
  }
  if (Object.keys(errors).length) return { errors };
  return { setup: { mode: input.mode, name, code,
    microphone: input.microphone, camera: input.camera } };
}
