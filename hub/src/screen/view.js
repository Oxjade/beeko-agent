// What the phone sees of a program while Beeko uses it: the window, where Beeko goes in it, and what it did there. The AI gets nothing of this.
import { jpegOf } from './jpeg.js';

/** @typedef {{ x: number, y: number, width: number, height: number }} Place on the screen */
/** @typedef {Place & { pixels: Buffer }} Seen */

const PACE_MS = 700;              // Between two looks at the window while somebody watches.
const LOST_MS = 4000;             // So long a phone may take to say that it has a picture, before the next one goes anyway.
const FEW = 100, FEW_MS = 5000;   // Changed dots that can wait so long, such as a cursor that blinks. Else the phone would load a new picture every second.
const LONGEST = 1200;             // Dots of the longer side. More does not fit on a phone.
const MOST = 145_000;             // Letters of one picture. The line of another machine takes no more, see arm.js.
const CARD = { width: 640, height: 420, longest: 800, most: 78_000 };
const RING = [0x8b, 0x45, 0xf0], AIR = 7, THICK = 4; // The rose of the app, with a white line around it, so it is seen on every window.
export const NO_PICTURE = 'This desktop gives no picture of a window.';

/** Whether this is a JPEG as base64 and no longer than one may be. */
export const isPicture = (data) => typeof data === 'string' && data.length <= MOST && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data);
/** What another machine sent, with only the fields that a phone knows. It may have been taken over. @returns {object|null} */
export function viewFrom(sent) {
  const { n, width, height, data, says, did, at, none } = Object(sent), size = (value) => Number.isInteger(value) && value > 0 && value <= 4000, words = (text) => text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').trim().slice(0, 400);
  if (data !== undefined && !(isPicture(data) && Number.isInteger(n) && size(width) && size(height))) return null;
  return {
    ...(data !== undefined && { n, width, height, data }), ...(typeof says === 'string' && says && { says: words(says) }), ...(did === true && { did }),
    ...(Array.isArray(at) && at.length === 4 && at.every((part) => Number.isFinite(part) && Math.abs(part) <= 100) && { at }), ...(typeof none === 'string' && none && { none: words(none) }),
  };
}

/** Smaller by taking the middle of the dots that become one. @param {{ width: number, height: number, pixels: Buffer }} picture */
export function shrink({ width, height, pixels }, by) {
  if (by <= 1) return { width, height, pixels };
  const wide = Math.max(1, Math.round(width / by)), high = Math.max(1, Math.round(height / by)), out = Buffer.alloc(wide * high * 4);
  for (let y = 0; y < high; y++) {
    const top = Math.floor((y * height) / high), end = Math.max(top + 1, Math.ceil(((y + 1) * height) / high));
    for (let x = 0; x < wide; x++) {
      const left = Math.floor((x * width) / wide), right = Math.max(left + 1, Math.ceil(((x + 1) * width) / wide)), count = (end - top) * (right - left);
      let b = 0, g = 0, r = 0;
      for (let row = top; row < end; row++) for (let at = (row * width + left) * 4, last = (row * width + right) * 4; at < last; at += 4) { b += pixels[at]; g += pixels[at + 1]; r += pixels[at + 2]; }
      const to = (y * wide + x) * 4;
      out[to] = b / count; out[to + 1] = g / count; out[to + 2] = r / count;
    }
  }
  return { width: wide, height: high, pixels: out };
}
/** As a JPEG that fits. @returns {Promise<{ width: number, height: number, data: string }|null>} */
export async function packed(picture, { longest = LONGEST, most = MOST } = {}) {
  let small = shrink(picture, Math.max(picture.width, picture.height) / longest);
  for (const coarse of [2, 4, 7, 7, 7]) {
    const data = (await jpegOf(small, coarse)).toString('base64');
    if (data.length <= most) return { width: small.width, height: small.height, data };
    if (coarse === 7) small = shrink(small, 1.5);
  }
  return null;
}
/** The four sides of the ring, whole also where the button reaches the edge of the picture. Pure. @param {Place} at in the picture */
export const ringIn = (at, width, height) => [Math.max(0, at.x - AIR), Math.max(0, at.y - AIR), Math.min(width, at.x + at.width + AIR), Math.min(height, at.y + at.height + AIR)];
/** The part that would be pressed, with a ring around it and what stands beside it, for a card. @param {Seen|null} seen @param {Place|null} place @returns {Promise<string|undefined>} a JPEG as base64 */
export async function around(seen, place) {
  if (!seen) return undefined;
  const wider = place ? Math.max(1, (place.width + 80) / CARD.width, (place.height + 80) / CARD.height) : 1, width = Math.min(Math.round(CARD.width * wider), seen.width), height = Math.min(Math.round(CARD.height * wider), seen.height), middle = (from, size, start, whole, most) => Math.round(Math.max(0, Math.min(from + size / 2 - start - most / 2, whole - most)));
  const [left, top] = place ? [middle(place.x, place.width, seen.x, seen.width, width), middle(place.y, place.height, seen.y, seen.height, height)] : [0, 0], pixels = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row++) seen.pixels.copy(pixels, row * width * 4, ((top + row) * seen.width + left) * 4, ((top + row) * seen.width + left + width) * 4);
  if (place) {
    const thick = Math.round(THICK * wider), [x1, y1, x2, y2] = ringIn({ x: place.x - seen.x - left, y: place.y - seen.y - top, width: place.width, height: place.height }, width, height);
    for (let y = Math.max(0, y1); y < Math.min(height, y2); y++) for (let x = Math.max(0, x1); x < Math.min(width, x2); x++) {
      if (x >= x1 + thick && x < x2 - thick && y >= y1 + thick && y < y2 - thick) continue;
      const isEdge = x === x1 || x === x2 - 1 || y === y1 || y === y2 - 1;
      for (let i = 0; i < 3; i++) pixels[(y * width + x) * 4 + i] = isEdge ? 255 : RING[i];
    }
  }
  return (await packed({ width, height, pixels }, { longest: CARD.longest, most: CARD.most }))?.data;
}

/** How many dots are not the same, counted up to FEW. @param {Buffer} one @param {Buffer} other of the same size */
function different(one, other) {
  if (one.equals(other)) return 0;
  const [a, b] = [one, other].map((all) => new Uint32Array(all.buffer, all.byteOffset, all.length / 4));
  let count = 0;
  for (let i = 0; i < a.length && count < FEW; i++) if (a[i] !== b[i]) count++;
  return count;
}

/** Shows a window to whoever watches: a new picture only when the last one has arrived and something looks different. */
export class View {
  #from = null; #timer = null; #area = null; #before = null; #n = 0; #waits = 0; #looking = false; #mark = null; #said = ''; #sent = 0; #rest = 0;
  watched = false;

  /** @param {(message: object) => void} send */
  constructor(send) { this.send = send; }
  /** Beeko uses a program now. @param {() => Promise<Seen|null>} from */
  begin(from) { this.end(); this.#from = from; this.#go(); }
  end() { clearInterval(this.#timer); this.#from = this.#before = this.#area = this.#mark = null; this.#waits = 0; this.#said = ''; }
  /** Somebody watches, or nobody any more. Whoever comes gets everything at once. @param {boolean} on */
  watch(on) { this.watched = on; clearInterval(this.#timer); this.#before = null; this.#waits = 0; this.#said = ''; if (on) this.#go(); }
  #go() { if (!this.watched || !this.#from) return; clearInterval(this.#timer); this.#timer = setInterval(() => this.look(), PACE_MS); this.#timer.unref?.(); this.look(); }
  /** A phone has this picture now. */
  seen(n) { if (n === this.#n) this.#waits = 0; }

  /** Beeko goes there now, or did it. @param {{ says: string, place?: Place|null, did?: boolean }} mark */
  mark(mark) {
    this.#mark = mark;
    if (this.watched && this.#from) { if (this.#area) this.send(this.#marked()); else if (this.#said) this.send({ none: this.#said, ...this.#marked() }); if (mark.did) { this.#sent = 0; this.look(); } }
  }
  #marked() {
    const { says, place, did } = this.#mark ?? {}, area = this.#area, part = (value) => Number(value.toFixed(4));
    const isIn = place && area && place.x < area.x + area.width && place.y < area.y + area.height && place.x + place.width > area.x && place.y + place.height > area.y;
    return { ...(says && { says }), ...(did && { did: true }), ...(isIn && { at: [part((place.x - area.x) / area.width), part((place.y - area.y) / area.height), part(place.width / area.width), part(place.height / area.height)] }) };
  }
  /** Looks whether the window is different now. */
  async look() {
    if (this.#looking || !this.watched || !this.#from || Date.now() - this.#waits < LOST_MS || Date.now() < this.#rest) return;
    this.#looking = true;
    const from = this.#from;
    try {
      const now = await from().catch(() => null), isStill = () => this.watched && this.#from === from;
      if (!isStill()) return;
      if (!now) { if (this.#said !== NO_PICTURE) this.send({ none: this.#said = NO_PICTURE, ...this.#marked() }); return; }
      const { x, y, width, height, pixels } = now, area = this.#area;
      if (area && this.#before && area.x === x && area.y === y && area.width === width && area.height === height) { const other = different(this.#before, pixels); if (!other || (other < FEW && Date.now() - this.#sent < FEW_MS)) return; }
      const start = Date.now(), picture = await packed(now);
      this.#rest = Date.now() + 2 * (Date.now() - start); // A film in a window must not keep the machine busy.
      if (!isStill()) return;
      this.#before = pixels;
      if (!picture) return;
      this.#area = { x, y, width, height }; this.#said = ''; this.#waits = this.#sent = Date.now();
      this.send({ n: ++this.#n, ...picture, ...this.#marked() });
    } finally { this.#looking = false; }
  }
}
