// Makes a JPEG out of the dots of a window, so that the phone can show it. Plain and small: one size for all blocks, and the usual tables of the standard for the letters of the code.
const ZIGZAG = Uint8Array.from([0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]);
const PLAIN = { sizes: '00010501010101010100000000000000', signs: '000102030405060708090a0b' };
const REST = { sizes: '0002010303020403050504040000017d', signs: '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa' };
const BREATH = 12; // Rows of blocks between two moments for everything else that this program has to do.

/** The code of each sign: [code, length]. */
function codesOf({ sizes, signs }) {
  const all = Buffer.from(signs, 'hex'), codes = new Uint16Array(256), lengths = new Uint8Array(256);
  let code = 0, at = 0;
  Buffer.from(sizes, 'hex').forEach((count, index) => { for (let i = 0; i < count; i++) { codes[all[at]] = code++; lengths[all[at++]] = index + 1; } code <<= 1; });
  return { codes, lengths };
}
const [FIRST, OTHER] = [codesOf(PLAIN), codesOf(REST)];
const WAVES = Float32Array.from({ length: 64 }, (_, at) => { const [u, x] = [at >> 3, at & 7]; return (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16); });

/** How much of red, green and blue is in the light and in the two colours of a block. */
const MIX = [[0.299, 0.587, 0.114], [-0.168736, -0.331264, 0.5], [0.5, -0.418688, -0.081312]];

const mark = (kind, ...parts) => { const body = Buffer.concat(parts.map((part) => Buffer.from(part))), head = Buffer.from([0xff, kind, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]); };

/** @param {{ width: number, height: number, pixels: Uint8Array }} picture pixels: blue, green, red and one byte that does not count, for each dot @param {number} coarse 1 is fine, 8 is coarse @returns {Promise<Buffer>} */
export async function jpegOf({ width, height, pixels }, coarse = 3) {
  const steps = [2 / 3, 1].map((colour) => Uint8Array.from({ length: 64 }, (_, at) => Math.min(255, Math.max(1, Math.round((2 + (at >> 3) + (at & 7)) * coarse * colour + colour * coarse * 2)))));
  const [across, down] = [width + 7 >> 3, height + 7 >> 3], block = new Float32Array(64), half = new Float32Array(64), before = [0, 0, 0];
  let out = Buffer.allocUnsafe(width * height / 4 + 4096 | 0), size = 0, bits = 0, held = 0;
  const put = (code, length) => {
    bits = (bits << length) | code; held += length;
    while (held >= 8) { const byte = (bits >> (held -= 8)) & 255; out[size++] = byte; if (byte === 255) out[size++] = 0; }
    bits &= (1 << held) - 1;
  };
  const number = (value, table, zeros = 0) => { // How many digits it has stands before it.
    const much = Math.abs(value), long = much ? 32 - Math.clz32(much) : 0, sign = (zeros << 4) | long;
    put(table.codes[sign], table.lengths[sign]);
    if (long) put(value < 0 ? value + (1 << long) - 1 : value, long);
  };
  for (let row = 0; row < down; row++) {
    if (row % BREATH === BREATH - 1) await new Promise(setImmediate);
    if (out.length - size < across * 3 * 64 * 6) out = Buffer.concat([out.subarray(0, size)], out.length * 2 + across * 3 * 64 * 6);
    for (let column = 0; column < across; column++) for (let part = 0; part < 3; part++) {
      const [red, green, blue] = MIX[part];
      let same = true;
      for (let y = 0; y < 8; y++) {
        const line = Math.min(height - 1, row * 8 + y) * width;
        for (let x = 0; x < 8; x++) {
          const at = (line + Math.min(width - 1, column * 8 + x)) * 4, value = red * pixels[at + 2] + green * pixels[at + 1] + blue * pixels[at] - (part ? 0 : 128);
          block[y * 8 + x] = value;
          if (block[y * 8 + x] !== block[0]) same = false;
        }
      }
      const table = steps[part ? 1 : 0];
      if (same) { const value = Math.round(block[0] * 8 / table[0]); number(value - before[part], FIRST); before[part] = value; put(OTHER.codes[0], OTHER.lengths[0]); continue; } // Most of a window is empty.
      for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let sum = 0; for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * WAVES[u * 8 + x]; half[y * 8 + u] = sum; }
      let zeros = 0;
      for (let at = 0; at < 64; at++) {
        const place = ZIGZAG[at], v = place >> 3, u = place & 7;
        let sum = 0;
        for (let y = 0; y < 8; y++) sum += half[y * 8 + u] * WAVES[v * 8 + y];
        const value = Math.round(sum / table[place]);
        if (!at) { number(value - before[part], FIRST); before[part] = value; continue; }
        if (!value) { zeros++; continue; }
        for (; zeros > 15; zeros -= 16) put(OTHER.codes[0xf0], OTHER.lengths[0xf0]);
        number(value, OTHER, zeros);
        zeros = 0;
      }
      if (zeros) put(OTHER.codes[0], OTHER.lengths[0]);
    }
  }
  if (held) put((1 << (8 - held)) - 1, 8 - held);
  const shape = Buffer.from([8, 0, 0, 0, 0, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  shape.writeUInt16BE(height, 1); shape.writeUInt16BE(width, 3);
  const letters = ({ sizes, signs }, kind) => [[kind], Buffer.from(sizes, 'hex'), Buffer.from(signs, 'hex')];
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), mark(0xe0, Buffer.from('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0]), mark(0xdb, ...steps.flatMap((table, index) => [[index], Array.from(ZIGZAG, (place) => table[place])])),
    mark(0xc0, shape), mark(0xc4, ...letters(PLAIN, 0x00), ...letters(REST, 0x10)), mark(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0]), out.subarray(0, size), Buffer.from([0xff, 0xd9]),
  ]);
}
