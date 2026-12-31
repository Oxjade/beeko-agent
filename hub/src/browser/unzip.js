// Unpacks a zip into a new folder. A small server has no unzip, and 60 lines are less than a package.
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflateRaw } from 'node:zlib';

const END = 0x06054b50, ENTRY = 0x02014b50, FILE = 0x04034b50, LINK = 0o120000, KIND = 0o170000;
const broken = (what) => new Error(`This zip cannot be unpacked: ${what}.`);

/** The list at the end of the file. */
async function entries(file, size) {
  const tail = Buffer.alloc(Math.min(size, 65_557)); // The end may carry a remark of up to 64 KB.
  await file.read(tail, 0, tail.length, size - tail.length);
  let at = tail.length - 22;
  while (at >= 0 && tail.readUInt32LE(at) !== END) at--;
  if (at < 0) throw broken('it has no end');
  const count = tail.readUInt16LE(at + 10), length = tail.readUInt32LE(at + 12), start = tail.readUInt32LE(at + 16);
  if (start + length > size) throw broken('its list is cut off');
  const list = Buffer.alloc(length), found = [];
  await file.read(list, 0, length, start);
  for (let here = 0, n = 0; n < count; n++) {
    if (here + 46 > length || list.readUInt32LE(here) !== ENTRY) throw broken('its list is damaged');
    const name = list.readUInt16LE(here + 28);
    found.push({
      secret: list.readUInt16LE(here + 8) & 1, how: list.readUInt16LE(here + 10), sum: list.readUInt32LE(here + 16), packed: list.readUInt32LE(here + 20), size: list.readUInt32LE(here + 24),
      mode: list.readUInt32LE(here + 38) >>> 16, start: list.readUInt32LE(here + 42), name: list.toString('utf8', here + 46, here + 46 + name),
    });
    here += 46 + name + list.readUInt16LE(here + 30) + list.readUInt16LE(here + 32);
  }
  return found;
}

/** @param {string} path the zip @param {string} to a folder that is not there yet @param {{ limit: number, signal?: AbortSignal, save?: typeof createWriteStream }} options limit: bytes of all files together */
export async function unzip(path, to, { limit, signal, save = createWriteStream }) {
  const file = await open(path);
  try {
    const { size: length } = await file.stat(), all = await entries(file, length);
    for (const { name, mode, secret, how } of all) {
      const parts = name.replace(/\/$/, '').split('/');
      if (!name || /[\\\0]/.test(name) || parts.some((part) => ['', '.', '..'].includes(part))) throw broken('a name in it leads out of its folder');
      if ((mode & KIND) === LINK) throw broken('it holds a link');
      if (secret || ![0, 8].includes(how)) throw broken('it is packed in a way that I do not know');
    }
    if (all.reduce((sum, { size }) => sum + size, 0) > limit) throw broken('it holds more than it should');
    await mkdir(to, { mode: 0o755 });
    // Every mode is set by hand: the service keeps new files to itself, but the browser is another user.
    const folder = async (name) => { let at = to; for (const part of name.split('/')) { at = join(at, part); await mkdir(at).then(() => chmod(at, 0o755), (error) => { if (error.code !== 'EEXIST') throw error; }); } };
    for (const { name, mode, how, sum, packed, size, start } of all) {
      if (name.endsWith('/')) { await folder(name.slice(0, -1)); continue; }
      if (name.includes('/')) await folder(dirname(name));
      const head = Buffer.alloc(30), place = join(to, name);
      await file.read(head, 0, 30, start);
      if (head.readUInt32LE(0) !== FILE) throw broken('a file in it is damaged');
      const from = start + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      let bytes = 0, now = 0;
      const count = new Transform({ transform(part, _, next) { bytes += part.length; now = crc32(part, now); next(bytes > size ? broken('a file in it is too long') : null, part); } });
      const read = packed ? [createReadStream(path, { start: from, end: from + packed - 1 })] : [(async function* () {})()];
      await pipeline([...read, ...(how ? [createInflateRaw()] : []), count, save(place, { flags: 'wx' })], { signal });
      if (bytes !== size || now !== sum) throw broken('a file in it is damaged');
      await chmod(place, mode & 0o111 ? 0o755 : 0o644);
    }
  } finally { await file.close(); }
}
