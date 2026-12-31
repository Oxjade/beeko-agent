// Sound in a quarter of the size, without a package: IMA ADPCM, 4 bits a sample. Every part stands alone, so a lost part harms nothing after it.
// A part: 2 bytes first sample, 1 byte step, 1 byte 0, then two samples in each byte.
const STEP = Int16Array.from([7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767]);
const MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];
const next = (at, code) => { const to = at + MOVE[code & 7]; return to < 0 ? 0 : to > 88 ? 88 : to; };
const step = (near, at, code) => { const s = STEP[at]; let d = s >> 3; if (code & 4) d += s; if (code & 2) d += s >> 1; if (code & 1) d += s >> 2; const v = code & 8 ? near - d : near + d; return v > 32767 ? 32767 : v < -32768 ? -32768 : v; };

/** @param {Int16Array} sound @param {{ at: number }} [state] keeps the step from part to part */
export function pack(sound, state = { at: 40 }) {
  const out = new Uint8Array(4 + (sound.length >> 1)), view = new DataView(out.buffer);
  let near = sound[0] ?? 0, { at } = state;
  view.setInt16(0, near, true); out[2] = at;
  for (let i = 0; i < sound.length - 1; i += 2) {
    let byte = 0;
    for (let k = 0; k < 2; k++) {
      let gap = sound[i + k] - near, code = 0, s = STEP[at];
      if (gap < 0) { code = 8; gap = -gap; }
      if (gap >= s) { code |= 4; gap -= s; }
      if (gap >= s >> 1) { code |= 2; gap -= s >> 1; }
      if (gap >= s >> 2) code |= 1;
      near = step(near, at, code); at = next(at, code); byte |= code << (4 * k);
    }
    out[4 + (i >> 1)] = byte;
  }
  state.at = at;
  return out;
}
/** @param {Uint8Array} part @returns {Int16Array} */
export function unpack(part) {
  const out = new Int16Array((part.length - 4) * 2);
  let near = new DataView(part.buffer, part.byteOffset).getInt16(0, true), at = Math.min(88, part[2]);
  for (let i = 0; i < out.length; i++) { const code = (part[4 + (i >> 1)] >> (4 * (i & 1))) & 15; near = step(near, at, code); at = next(at, code); out[i] = near; }
  return out;
}
