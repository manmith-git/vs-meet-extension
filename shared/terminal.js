// Only plain text may cross the room boundary or reach a pseudoterminal.
export const FRAME = 4096;
export function validOutput(text) {
  return typeof text === 'string' && text.length > 0 && text.length <= FRAME &&
    text.isWellFormed() && !/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(text);
}
