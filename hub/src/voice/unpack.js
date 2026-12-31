// Unpacks .tar.bz2 and .tgz in plain JavaScript, a block at a time, so that no program has to be there and little memory is used.
import { closeSync, mkdirSync, openSync, readSync, writeSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, sep } from 'node:path';
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';

/** Gives the unpacked bytes of a .bz2 file, block after block. */
export function* bunzip(file) {
  const fd = openSync(file, 'r'), chunk = Buffer.allocUnsafe(1 << 20);
  let have = 0, at = 0, bits = 0, count = 0;
  const byte = () => { if (at === have) { have = readSync(fd, chunk, 0, chunk.length, null); at = 0; if (!have) throw new Error('The file ends too early.'); } return chunk[at++]; };
  const read = (n) => { let v = 0; while (n > 0) { if (!count) { bits = byte(); count = 8; } const k = Math.min(n, count); v = v * (1 << k) + ((bits >> (count - k)) & ((1 << k) - 1)); count -= k; n -= k; } return v; };
  try {
    if (read(24) !== 0x425a68) throw new Error('Not a bzip2 file.');
    const size = (read(8) - 48) * 100_000, tt = new Uint32Array(size);
    for (;;) {
      const mark = read(24) * 0x1000000 + read(24);
      if (mark === 0x177245385090) return; // The end. The checksum of the whole file was compared before.
      if (mark !== 0x314159265359) throw new Error('The file is damaged.');
      const wantCrc = read(32); read(1);
      const start = read(24), used = [], groups = read(16);
      for (let i = 0; i < 16; i++) if (groups & (0x8000 >> i)) { const some = read(16); for (let j = 0; j < 16; j++) if (some & (0x8000 >> j)) used.push(i * 16 + j); }
      const tables = read(3), choices = read(15), order = [...Array(tables).keys()], selector = new Uint8Array(choices);
      for (let i = 0; i < choices; i++) { let j = 0; while (read(1)) j++; const [t] = order.splice(j, 1); order.unshift(t); selector[i] = t; }
      const symbols = used.length + 2, codes = [];
      for (let t = 0; t < tables; t++) {
        const lengths = new Uint8Array(symbols); let len = read(5);
        for (let i = 0; i < symbols; i++) { while (read(1)) len += read(1) ? -1 : 1; lengths[i] = len; }
        const limit = new Int32Array(22).fill(-1), base = new Int32Array(22), perm = []; let code = 0, max = 0;
        for (let l = 1; l <= 20; l++) { base[l] = perm.length - code; for (let i = 0; i < symbols; i++) if (lengths[i] === l) { perm.push(i); code++; max = l; } limit[l] = code - 1; code <<= 1; }
        // Codes up to 10 bits long are looked up at once: length in the upper part, symbol in the lower one.
        const fast = new Uint16Array(1024);
        for (let l = 1, c = 0, p = 0; l <= 10; l++, c <<= 1) for (let i = 0; i < symbols; i++) if (lengths[i] === l) { const from = c++ << (10 - l); fast.fill((l << 9) | perm[p++], from, from + (1 << (10 - l))); }
        codes.push({ limit, base, perm, max, fast });
      }
      const mtf = Uint8Array.from(used), end = symbols - 1, counts = new Int32Array(257);
      let n = 0, run = 0, weight = 1, group = 0, left = 0, code = null, hold = bits & ((1 << count) - 1), room = count;
      for (;;) {
        if (!left) { if (group >= choices) throw new Error('The file is damaged.'); code = codes[selector[group++]]; left = 50; }
        left--;
        while (room < 20) { hold = ((hold & 0x7fffff) << 8) | byteOr(); room += 8; }
        let symbol; const entry = code.fast[(hold >>> (room - 10)) & 1023];
        if (entry) { symbol = entry & 511; room -= entry >> 9; } else {
          let l = 11, v = (hold >>> (room - 11)) & 2047;
          while (l <= code.max && v > code.limit[l]) { l++; v = (hold >>> (room - l)) & ((1 << l) - 1); }
          if (l > code.max) throw new Error('The file is damaged.');
          symbol = code.perm[v + code.base[l]]; room -= l;
        }
        if (symbol < 2) { run += weight << symbol; weight <<= 1; continue; }
        if (run) { const b = mtf[0]; if (n + run > size) throw new Error('The file is damaged.'); counts[b + 1] += run; tt.fill(b, n, n + run); n += run; run = 0; weight = 1; }
        if (symbol === end) break;
        const b = mtf[symbol - 1]; mtf.copyWithin(1, 0, symbol - 1); mtf[0] = b;
        if (n >= size) throw new Error('The file is damaged.');
        counts[b + 1]++; tt[n++] = b;
      }
      // Give back what was read too much: whole bytes to the chunk, the rest to the small reader.
      while (room >= 8) { at--; room -= 8; hold >>>= 8; }
      bits = hold & 255; count = room;
      for (let i = 1; i < 257; i++) counts[i] += counts[i - 1];
      for (let i = 0; i < n; i++) tt[counts[tt[i] & 255]++] |= i << 8;
      const pieces = []; let pos = tt[start] >>> 8, same = 0, before = -1, o = 0, out = Buffer.allocUnsafe(1 << 20), crc = -1;
      for (let i = 0; i < n; i++) {
        const e = tt[pos], b = e & 255; pos = e >>> 8;
        // After four equal bytes comes a number: so many times more.
        let times = 1;
        if (same === 4) { times = b; same = 0; } else { same = b === before && same ? same + 1 : 1; before = b; }
        while (times--) { if (o === out.length) { pieces.push(out); out = Buffer.allocUnsafe(1 << 20); o = 0; } out[o++] = before; crc = (crc << 8) ^ CRC[((crc >>> 24) ^ before) & 255]; }
      }
      if ((~crc >>> 0) !== wantCrc) throw new Error('The file is damaged.');
      yield* pieces; yield out.subarray(0, o);
    }
  } finally { closeSync(fd); }
  function byteOr() { try { return byte(); } catch { have = at = 0; return 0; } }
}
const CRC = Int32Array.from({ length: 256 }, (_, i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; return c; });

/** Writes the files of a tar into a folder. pick(name) says under which name a file is kept, or null. A link, a device or a name that leads outside is refused, whatever pick says. */
export async function untar(source, folder, pick = (name) => name) {
  let rest = Buffer.alloc(0), left = 0, pad = 0, fd = null; const names = [];
  for await (let data of source) {
    while (data.length || rest.length) {
      if (left) { const part = data.subarray(0, left); if (fd !== null) writeSync(fd, part); left -= part.length; data = data.subarray(part.length); if (!left && fd !== null) { closeSync(fd); fd = null; } if (left || !data.length) break; }
      if (pad) { const skip = Math.min(pad, data.length); pad -= skip; data = data.subarray(skip); if (pad) break; }
      if (rest.length + data.length < 512) { rest = Buffer.concat([rest, data]); break; }
      const head = rest.length ? Buffer.concat([rest, data.subarray(0, 512 - rest.length)]) : data.subarray(0, 512);
      data = data.subarray(512 - rest.length); rest = Buffer.alloc(0);
      if (!head[0]) continue;
      const text = (a, b) => head.toString('utf8', a, b).replace(/\0.*$/s, ''), type = text(156, 157) || '0';
      left = parseInt(text(124, 136).trim() || '0', 8); pad = (512 - (left % 512)) % 512;
      const name = normalize(join(text(345, 500), text(0, 100))); if (/[1-46]/.test(type)) throw new Error('There is a link or a device in it.');
      if (isAbsolute(name) || name.split(sep)[0] === '..') throw new Error('A file wants to go outside the folder.');
      const keep = type === '0' ? pick(name) : null;
      if (keep) {
        const path = normalize(join(folder, keep));
        if (!path.startsWith(normalize(folder) + sep)) throw new Error('A file wants to go outside the folder.');
        mkdirSync(dirname(path), { recursive: true }); fd = openSync(path, 'w', 0o644); names.push(keep);
        if (!left) { closeSync(fd); fd = null; }
      }
    }
  }
  if (left || fd !== null) throw new Error('The file ends too early.');
  return names;
}
export const opened = (file) => (/\.tgz$|\.gz$/.test(file) ? createReadStream(file).pipe(createGunzip()) : bunzip(file));
