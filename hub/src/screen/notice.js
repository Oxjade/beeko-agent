// Draws the notice that lies on the screen while it is used: "Beeko is using GIMP." and "Stop". Everything is drawn at twice the size and made smaller at the end, so it also fits a fine screen.
import brand from '../../../brand.json' with { type: 'json' };
import { HIGH, letters } from './letters.js';

const BACK = [0x24, 0x21, 0x2b], EDGE = [0x5d, 0x30, 0xa0], LIGHT = [0xf6, 0xf3, 0xfa], INK = [0, 0, 0]; // The colours of the notice on the phone.
const TALL = 96, SIDE = 40, GAP = 28, BUTTON = 64, INNER = 26, BASE = 28; // All in half dots.

const widthOf = (text) => [...text].reduce((sum, sign) => sum + letters().get(sign).width, 0);
/** How much of the dot at x, y lies in a bar with round ends, from 0 to 1. */
const cover = (x, y, wide, tall) => { const r = tall / 2, dx = Math.max(r - x - 0.5, x + 0.5 - (wide - r), 0), dy = y + 0.5 - r; return Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5)); };

/** @param {string} name of the program @param {1|2} scale @returns {{ width: number, height: number, pixels: Buffer, rows: [from: number, width: number][] }} pixels: blue, green, red, nothing. rows: what is seen of each row */
export function draw(name, scale = 1) {
  const known = [...name].every((sign) => letters().has(sign)), text = `${brand.name} is using ${known ? name : 'a program'}.`, stop = 'Stop';
  const first = widthOf(text), second = widthOf(stop), button = second + 2 * INNER, wide = (SIDE + first + GAP + button + (TALL - BUTTON) / 2 + 1) & ~1, dots = new Float32Array(wide * TALL * 3);
  const paint = (x, y, colour, much) => { const at = (y * wide + x) * 3; for (let i = 0; i < 3; i++) dots[at + i] += (colour[i] - dots[at + i]) * much; };
  const bar = (left, top, width, tall, colour) => { for (let y = 0; y < tall; y++) for (let x = 0; x < width; x++) { const much = cover(x, y, width, tall); if (much) paint(left + x, top + y, colour, much); } };
  const write = (words, left, colour) => { for (const sign of words) { const one = letters().get(sign); for (let y = 0; y < HIGH; y++) for (let x = 0; x < one.width + 4; x++) { const much = one.at(x, y) / 15; if (much) paint(left + x - 2, BASE + y, colour, much); } left += one.width; } };
  for (let y = 0; y < TALL; y++) for (let x = 0; x < wide; x++) paint(x, y, EDGE, 1);
  bar(2, 2, wide - 4, TALL - 4, BACK);
  const from = wide - button - (TALL - BUTTON) / 2;
  bar(from, (TALL - BUTTON) / 2, button, BUTTON, LIGHT);
  write(text, SIDE, LIGHT);
  write(stop, from + INNER, INK);

  const by = 2 / scale, width = wide / by, height = TALL / by, pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let i = 0; i < 3; i++) {
    let sum = 0;
    for (let row = 0; row < by; row++) for (let k = 0; k < by; k++) sum += dots[((y * by + row) * wide + x * by + k) * 3 + i];
    pixels[(y * width + x) * 4 + 2 - i] = Math.round(sum / (by * by));
  }
  const rows = Array.from({ length: height }, (_, y) => { const r = height / 2, cut = Math.round(r - Math.sqrt(Math.max(0, r * r - (y + 0.5 - r) ** 2))); return [cut, width - 2 * cut]; });
  return { width, height, pixels, rows };
}
