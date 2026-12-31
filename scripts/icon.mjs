// Draws the app's icon as a PNG of any size, so no picture has to be kept by hand.
// node scripts/icon.mjs <size> <file.png> [round|flat]   round: a circle on nothing, flat: fills the whole square (for the phones' stores)
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { glowAt } from '../look/theme.js';

/** @param {number} size @param {{ round?: boolean, face?: number, badge?: boolean }} [options] face: how large the face is, 1 fills the icon. badge: white, with holes for the eyes, for the top line of a phone. @returns {Buffer} */
export function drawIcon(size, { badge = false, round = badge, face = 1 } = {}) {
  const line = 1 + size * 4, raw = Buffer.alloc(line * size), soft = (distance) => Math.min(1, Math.max(0, 0.5 - distance));
  const pill = (x, y, cx, cy, w, h) => Math.hypot(Math.max(0, Math.abs(x - cx) - w / 2 + w / 2), Math.max(0, Math.abs(y - cy) - h / 2 + w / 2)) - w / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size - 0.5, v = (y + 0.5) / size - 0.5, light = glowAt(0.5 + (u * 0.42 + v * 0.9) * 0.98), at = y * line + 1 + x * 4;
    const eyes = Math.max(...[-1, 1].map((sign) => soft(pill(x + 0.5, y + 0.5, size / 2 + sign * size * 0.133 * face, size * (0.5 - 0.008), size * 0.14 * face, size * 0.3 * face))));
    const cover = round ? soft(Math.hypot(u, v) * size - size / 2 + 0.5) : 1;
    for (let k = 0; k < 3; k++) raw[at + k] = badge ? 255 : Math.round((light[k] + ([0.965, 0.953, 0.98][k] - light[k]) * eyes) * 255);
    raw[at + 3] = Math.round(cover * (badge ? 1 - eyes : 1) * 255);
  }
  const part = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw, { level: 9 })), part('IEND', Buffer.alloc(0))]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [size, file, kind] = process.argv.slice(2);
  writeFileSync(file, drawIcon(Number(size), { round: kind === 'round' }));
}
