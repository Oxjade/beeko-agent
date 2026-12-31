// The code of a phone: a short form of its two open keys, which a person compares on two screens. Whoever wants another phone with the same
// code has to try 2 to the power of 80 keys. In the app, on the server and on every other machine it is the same.
import nacl from 'tweetnacl';

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Without I, L, O and U, which are taken for something else.

/** "K7QF 2MXP 9RTD 4WZH". @param {{ tap: string, finger?: string }} keys   tap: the open half of the quiet key. finger: the hash of the finger key, when there is one */
export function codeOf({ tap, finger = '' }) {
  const hash = nacl.hash(new TextEncoder().encode(`beeko-phone-1\n${tap}\n${finger}`));
  let code = '', bits = 0, room = 0;
  for (const byte of hash.subarray(0, 10)) {
    room = (room << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; code += LETTERS[(room >> bits) & 31]; }
    room &= (1 << bits) - 1;
  }
  return code.match(/.{4}/g).join(' ');
}
