// The host occupies one seat. Admission checks belong on the server.
export const MAX_PARTICIPANTS = 4;
// Audio + video SDP can exceed 8 KiB when browsers advertise multiple codecs.
export const MAX_SIGNAL_BYTES = 32 * 1024;
export const ROOM_CODE_LENGTH = 9;

export const DEFAULT_MEDIA = Object.freeze({
  microphone: false,
  camera: false,
});
