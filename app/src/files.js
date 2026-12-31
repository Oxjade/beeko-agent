// Files from the computer: how one is received, and its card in the chat.
import { calm, onDraw, onMove, Spring } from '../../look/motion.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { openFile, shareFile } from './device.js';
import { BROKEN } from './hub.js';

const ROOM = 48e6;       // Bytes of received files that are kept until the app is closed.
const MOST = 64e6;       // More than the computer ever sends, which is 50 MB.
const got = new Map();   // file id -> bytes, the one used last at the end

export const sizeOf = (bytes) => (bytes < 1000 ? `${bytes} bytes` : bytes < 999_500 ? `${Math.round(bytes / 1000)} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

const KINDS = [[/^image\//, 'Picture'], [/^video\//, 'Video'], [/^audio\//, 'Sound'], [/pdf/, 'PDF'], [/zip|compressed|tar|x-7z/, 'Archive'], [/sheet|excel|csv/, 'Table'], [/presentation|powerpoint/, 'Slides'], [/word|opendocument\.text|rtf/, 'Document'], [/^text\//, 'Text']];
export function kindOf({ name, type = '' }) {
  const end = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1];
  return KINDS.find(([fits]) => fits.test(type))?.[1] ?? (end ? `${end.toUpperCase()} file` : 'File');
}

function keep(id, bytes) {
  got.delete(id); got.set(id, bytes);
  let all = 0;
  for (const other of got.values()) all += other.length;
  for (const [old, { length }] of got) { if (all <= ROOM || old === id) break; got.delete(old); all -= length; }
}

/** Gets the whole file, part by part. onpart(from 0 to 1). @returns {Promise<Uint8Array>} rejects with a sentence for the person */
export async function receive(app, file, onpart = () => {}) {
  const old = got.get(file.id);
  if (old) { keep(file.id, old); onpart(1); return old; }
  if (!Number.isInteger(file.size) || file.size < 0 || file.size > MOST) throw new Error(BROKEN);
  const all = new Uint8Array(file.size);
  let have = 0;
  for (;;) {
    const part = await app.hub.part(file.id, have);
    if (!part.ok) throw new Error(part.error);
    all.set(part.bytes.subarray(0, file.size - have), have);
    have += part.bytes.length;
    onpart(Math.min(1, have / Math.max(1, file.size)));
    if (part.last) break;
    if (!part.bytes.length || have > file.size) throw new Error(BROKEN); // It would go on for ever.
  }
  const whole = have < file.size ? all.slice(0, have) : all;
  keep(file.id, whole);
  return whole;
}

const RING = 'M24 1.5h9.5a13 13 0 0 1 13 13v19a13 13 0 0 1-13 13h-19a13 13 0 0 1-13-13v-19a13 13 0 0 1 13-13z';
const SHOWN = /^image\/(png|jpeg|gif|webp|avif|bmp)$/; // SVG is left out: it can do more than show a picture.

/** The card of a file. Tap: it comes to the phone, a ring fills round its tile, and then it can be opened or shared.
 *  change(fn) wraps everything that makes the card taller. ask() asks Beeko to send it again. first() runs before the file is fetched, and may put its id into file. */
export function fileCard(app, file, { change = (fn) => fn(), ask = () => app.hub.say(`Please send me ${file.name} again.`), first } = {}) {
  const facts = `${kindOf(file)}, ${sizeOf(file.size)}`;
  const line = el('small', {}, facts), tile = el('i.tile', { 'aria-hidden': 'true' }, icon(/^image\//.test(file.type) ? 'photo' : 'file', 24));
  tile.insertAdjacentHTML('beforeend', `<svg class="ring" viewBox="0 0 48 48"><path pathLength="1" d="${RING}"/></svg>`);
  const ring = tile.querySelector('.ring path'), sign = el('i.sign', { 'aria-hidden': 'true' }, icon('save', 22));
  const main = el('button.main', { type: 'button', onclick: press }, tile, el('span.name', {}, el('b', { dir: 'auto' }, file.name), line), sign);
  const card = el('div.file-card', { role: 'group', 'aria-label': `File ${file.name}` }, main);
  let state = 'there', picture = '', offs = [], full = null;

  function say(words) { if (words) line.textContent = words; main.setAttribute('aria-label', { there: `Get ${file.name}, ${facts}`, coming: `${file.name} is coming`, here: `Open ${file.name}`, lost: `${file.name}. ${words}` }[state]); }
  function set(next, words) { state = card.dataset.state = next; say(words); main.disabled = next === 'coming' || next === 'lost'; }

  async function press() {
    if (state === 'here') return open();
    set('coming', 'Coming to your phone');
    full = new Spring(0.02, { time: 0.4 });
    offs.push(onMove((dt) => full.move(dt)), onDraw(() => { ring.style.strokeDashoffset = (1 - (calm ? full.to : full.value)).toFixed(4); }));
    try {
      await first?.();
      const bytes = await receive(app, file, (v) => { full.to = Math.max(0.02, v); line.textContent = v < 1 ? `${sizeOf(file.size * v)} of ${sizeOf(file.size)}` : facts; });
      change(() => arrived(bytes));
      app.device.buzz('light');
    } catch (error) { change(() => lost(error.message)); }
    offs.forEach((off) => off()); offs = [];
  }
  function arrived(bytes) {
    ring.style.strokeDashoffset = 0;
    set('here', `${kindOf(file)}, on this phone`);
    if (SHOWN.test(file.type) && !picture) {
      picture = URL.createObjectURL(new Blob([bytes], { type: file.type }));
      const image = el('img', { src: picture, alt: file.name, onload: () => change(() => { card.prepend(el('button.picture', { type: 'button', 'aria-label': `Open ${file.name}`, onclick: open }, image)); }) });
    }
    if (!card.querySelector('.acts')) card.append(el('div.acts', {}, el('button', { type: 'button', onclick: open }, icon('open', 20), 'Open'), el('button', { type: 'button', onclick: share }, icon('share', 20), 'Share')));
  }
  function lost(words) {
    set('lost', words);
    if (!card.querySelector('.acts')) card.append(el('div.acts', {}, el('button', { type: 'button', onclick: () => { ask(); } }, icon('again', 20), 'Ask again')));
  }
  const using = (what) => async () => {
    try {
      const how = await what(file.name, file.type, await receive(app, file));
      if (how === 'saved') app.toast('Saved with your downloads.');
      else if (!how && what === openFile) app.toast('No app on this phone opens this kind of file. Try Share.', { bad: true });
    } catch (error) { app.toast(error.message, { bad: true }); }
  };
  function open() { return using(openFile)(); }
  function share() { return using(shareFile)(); }

  if (got.has(file.id)) arrived(got.get(file.id)); else if (file.until && file.until < Date.now()) lost('This file has run out.'); else set('there');
  card.end = () => { offs.forEach((off) => off()); if (picture) URL.revokeObjectURL(picture); };
  return card;
}
