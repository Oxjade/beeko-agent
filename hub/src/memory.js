// Reads and edits the Markdown memory, finds facts by trigger words, and searches everything that was said.
import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import brand from '../../brand.json' with { type: 'json' };
import { MAX, randomId } from '../../shared/protocol.js';
import { holdsSecret } from './checks.js';
import { JOINED } from './lists.js';
import { ownEdit } from './prompt.js';

/** @typedef {import('../../shared/protocol.js').Fact} Fact */
/** @typedef {{ id: string, at: number, date: string, text: string, when: string[] }} Line   at is the line number in the file. */
/** @typedef {{ ok: boolean, text: string, id?: string, undo?: string, full?: boolean }} Saved
 *  text is the answer for the model, or for the person when `by` is 'person'. id is the new line. undo works with undo(). full: there was no room. */

const LINE = /^[-*] (?:(\d{4}-\d{2}-\d{2}) )?(.+?)(?: \{([^{}]+)\})?\s*$/;
export const lineId = (text) => createHash('sha256').update(text.trim().toLowerCase()).digest('hex').slice(0, 5);
export function parseLines(markdown) {
  return markdown.split(/\r?\n/).flatMap((line, at) => {
    const match = LINE.exec(line);
    return match ? [{ id: lineId(match[2]), at, date: match[1] ?? '', text: match[2], when: (match[3] ?? '').split(',').map((word) => word.trim()).filter(Boolean) }] : [];
  });
}
export const fold = (text) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '').normalize('NFKC'); // café is cafe
export const words = (text) => fold(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** "table" also fits "tables". */
export const fits = (word, said) => said.has(word) || (word.length >= 4 && [...said].some((other) => other.startsWith(word) && other.length - word.length <= 2));
/** How well one phrase fits a message, from 0 to 1. One word of one is 0.85; two of two is 1; one of two is 0.5. */
export function phraseScore(phrase, said) {
  const wanted = [...new Set(words(phrase))];
  if (!wanted.length) return 0;
  const found = wanted.filter((word) => fits(word, said)).length;
  if (!found) return 0;
  return wanted.length === 1 ? 0.85 : (found / wanted.length) * 0.8 + Math.min(1, found / 2) * 0.2;
}
export function triggered(lines, message) {
  const said = new Set(words(message));
  const score = (phrase) => (JOINED.test(phrase) ? Number(fold(message).includes(fold(phrase))) : phraseScore(phrase, said));
  return lines.map((line) => ({ line, score: Math.max(0, ...line.when.map(score)) }))
    .filter((item) => item.score >= 0.8).sort((a, b) => b.score - a.score).slice(0, 3).map((item) => item.line);
}
/** Two searches to try in order: every word, then any word. */
export function ftsQueries(text) {
  const list = [...new Set(words(text))].slice(0, 12).map((word) => (word.length >= 4 ? `"${word}"*` : `"${word}"`));
  return list.length ? [list.join(' AND '), list.join(' OR ')] : [];
}
/** How alike two texts are: shared words, divided by the words of the shorter one. Used wherever this document says "overlap". */
export function overlap(a, b) {
  const [left, right] = [new Set(words(a)), new Set(words(b))];
  const small = Math.min(left.size, right.size);
  return small ? [...left].filter((word) => right.has(word)).length / small : 0;
}

const FILES = { memory: { name: 'memory.md', max: 6000 }, you: { name: 'about-you.md', max: 3000 } };
const START = {
  'about-beeko.md': `# About ${brand.name}

Edit this file to change how ${brand.name} behaves. Keep it short.

- Be warm and direct. No filler, no flattery.
- Do not contact anyone or share private details unless I asked for that.
`,
  'about-you.md': `# About you

One line each. Start with Always, Never or Prefer. ${brand.name} adds lines here when you tell it how you like things.
`,
  'memory.md': `# Things to remember

One fact per line. Words in {curly brackets} bring the fact back when you mention them.
`,
};
const FORGOTTEN = 'notes/forgotten.md';
const MARK = '(used outside text)';
const DAY_MS = 86_400_000;
const NEAR = 0.6; // From here on two texts say the same thing.
const WEIGHT = { memory: 1.5, person: 1.2, note: 1, beeko: 0.8 };
const WHO = { memory: 'saved fact', person: 'the person', note: 'daily note', beeko: 'you' };

/** The date on the person's calendar, such as "2026-12-24". */
export const day = (at, zone) => new Date(at).toLocaleDateString('sv-SE', { timeZone: zone });
const oneLine = (text) => text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
const clean = (text) => oneLine(text.replace(/[{}]/g, ' '));
const part = (text, from, to) => text.slice(from, to).toWellFormed(); // A cut through an emoji would make the request invalid.

/** Puts `fresh` in the place of the line `old`. Without `old` it goes to the end; without `fresh` the line goes away. Null when `old` is not there. */
function swap(markdown, old, fresh) {
  const lines = markdown.split('\n');
  if (old === null) {
    const end = markdown.includes('\r\n') ? '\r\n' : '\n';
    const start = markdown && !markdown.endsWith('\n') ? markdown + end : markdown;
    const afterText = !/^([-*] .*)?$/.test(start.trimEnd().split('\n').at(-1)) && !start.endsWith(end + end);
    return start + (afterText ? end : '') + fresh + end;
  }
  const at = lines.findIndex((line) => line.replace(/\r$/, '') === old);
  if (at < 0) return null;
  if (fresh === null) lines.splice(at, 1);
  else lines[at] = fresh + (lines[at].endsWith('\r') ? '\r' : '');
  return lines.join('\n');
}

/** What the search index holds for a file: one entry per fact, or per line of a note. */
function entriesOf(ref, markdown, changed) {
  if (!ref.startsWith('notes/')) {
    return parseLines(markdown).map(({ text, when, date }) => ({ kind: 'memory', at: Date.parse(date) || changed, text: when.length ? `${text} {${when.join(', ')}}` : text }));
  }
  let outside = false;
  return markdown.split(/\r?\n/).flatMap((line) => {
    if (line.startsWith('## ')) outside = line.trimEnd().endsWith(MARK);
    const text = line.replace(/^[-*] /, '').trim();
    return !text || line.startsWith('#') || /^\(?none\)?\.?$/i.test(text) ? [] : [{ kind: 'note', at: Date.parse(ref.slice(6, 16)) || changed, text, outside }];
  });
}

export class Memory {
  /** The last 20 changes: undo id to the swaps that take it back. @type {Map<string, { name: string, old: string|null, fresh: string|null }[]>} */
  #undo = new Map();

  /** @param {import('./server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }

  /** Writes the starting files that do not exist yet (1.2) and brings the search index up to date. Called once by the hub. */
  start() {
    const { store } = this.parts;
    for (const [name, text] of Object.entries(START)) if (store.text(name) === null) store.setText(name, text);
    this.#index();
  }

  /** Every line of memory.md and about-you.md. @returns {Fact[]} */
  facts() { return this.#lines().map(({ id, file, date, text, when }) => ({ id, file, date, text, when })); }

  /** How full the fuller of the two files is, from 0 to 1. */
  fill() { return Math.max(...Object.values(FILES).map(({ name, max }) => this.#read(name).length / max)); }

  /**
   * Adds a line, or replaces the one with this id (4.2). Sends "memory" to the phones when it worked.
   * @param {{ file?: 'memory'|'you', id?: string, text: string, when?: string[], by: 'beeko'|'person', again?: boolean }} fact
   *   With id, file may be missing: the line stays where it is, and `when` stays as it was unless it is given.
   *   again: the model sent the same call a second time in this run, so a near copy is saved. A person's own line is never held back as a copy.
   * @returns {Saved}
   */
  save({ file = 'memory', id, text: given, when, by, again = false }) {
    const { store, clock } = this.parts;
    const byBeeko = by === 'beeko';
    const refuse = (text, more) => ({ ok: false, text, ...more });
    const text = clean(given).replace(/^[-*] /, '');
    if (!text) return refuse('There was no text to save.');
    if (text.length > MAX.fact) return refuse(`That is too long to save. Use at most ${MAX.fact} characters.`);
    const triggers = when?.map((word) => part(clean(word.replaceAll(',', ' ')), 0, MAX.trigger)).filter(Boolean).slice(0, MAX.triggers);
    if (holdsSecret([text, ...triggers ?? []].join('\n'), store.secrets())) return refuse('That looks like a password or key, so it was not saved.');

    const lines = this.#lines();
    const { line: old, problem } = id ? find(lines, id) : {};
    if (problem) return refuse(problem);
    const same = lines.find((line) => line !== old && line.id === lineId(text));
    if (same) return refuse(byBeeko ? `Nothing changed. You already have exactly this, as [${same.id}].` : 'That is already saved.', { known: true });
    const near = byBeeko && !old && !again && lines.map((line) => ({ line, score: overlap(line.text, text) })).sort((a, b) => b.score - a.score)[0];
    if (near && near.score >= NEAR) {
      const { id: other, text: known } = near.line;
      return refuse(`Not saved. You already have [${other}] "${known}" To replace it, call remember again with id ${other}. If both are true, send the same call again.`, { known: true });
    }

    const { name, max } = FILES[old?.file ?? file];
    const bringBack = triggers ?? old?.when ?? [];
    const fresh = `- ${day(clock.now(), store.options().zone)} ${text}${bringBack.length ? ` {${bringBack.join(', ')}}` : ''}`;
    const before = this.#read(name);
    const after = swap(before, old?.raw ?? null, fresh);
    if (after.length > max && after.length > before.length) return refuse(byBeeko ? `Memory is full. Forget or replace something first. Oldest lines: ${oldest(lines, old?.file ?? file)}` : 'Memory is full. Remove something first.', { full: true });
    store.setText(name, after);
    if (byBeeko) ownEdit(this.parts, name, before, after);
    const undo = this.#changed({ id: lineId(text), how: old ? 'changed' : 'saved', text }, [{ name, old: fresh, fresh: old?.raw ?? null }]);
    return { ok: true, text: 'Saved.', id: lineId(text), undo };
  }

  /** Saves lines that the person read together on one card, with one way back for all of them. says: what the phones show in place of the lines. @param {'memory'|'you'} file @param {string[]} texts @param {string} says @returns {Saved} */
  saveAll(file, texts, says) {
    const { store, clock } = this.parts, { name, max } = FILES[file], known = new Set(this.#lines().map(({ id }) => id));
    const fresh = [...new Set(texts.map(clean))].filter((text) => text && !known.has(lineId(text))), swaps = fresh.map((text) => ({ name, old: `- ${day(clock.now(), store.options().zone)} ${text}`, fresh: null }));
    if (!swaps.length) return { ok: false, text: 'That is already saved.', known: true };
    const after = swaps.reduce((all, { old }) => swap(all, null, old), this.#read(name));
    if (after.length > max) return { ok: false, text: 'Memory is full. Remove something first.', full: true };
    store.setText(name, after);
    return { ok: true, text: 'Saved.', id: lineId(fresh[0]), undo: this.#changed({ id: lineId(fresh[0]), how: 'saved', text: fresh.length === 1 ? fresh[0] : says }, swaps) };
  }

  /** Moves a line to notes/forgotten.md and sends "memory". @param {string} id @returns {Saved} */
  forget(id) {
    const lines = this.#lines();
    const { line, problem } = find(lines, id);
    if (problem) return { ok: false, text: problem };
    return { ok: true, text: `Forgotten: "${line.text}"`, id: line.id, undo: this.#takeOut(lines.filter((other) => other.id === line.id), { id: line.id, how: 'forgotten', text: line.text }) };
  }

  /** Moves several lines to notes/forgotten.md at once, for the daily tidy-up, and tells the phones once. @param {string[]} ids */
  drop(ids) {
    const lines = this.#lines().filter((line) => ids.includes(line.id));
    if (lines.length) this.#takeOut(lines, { id: lines[0].id, how: 'tidied', text: `I tidied up ${lines.length} old ${lines.length === 1 ? 'note' : 'notes'} about you.` });
  }

  /** Undoes a save, forget or tidy-up, one of the last 20. @param {string} id the `undo` value @returns {boolean} false when it does not know this id, or the line changed since */
  undo(id) {
    const texts = {};
    for (const { name, old, fresh } of this.#undo.get(id) ?? []) if (texts[name] !== null) texts[name] = swap(texts[name] ?? this.#read(name), old, fresh); // One line that changed since, and none of them comes back.
    if (!Object.keys(texts).length || Object.values(texts).includes(null)) return false;
    for (const [name, text] of Object.entries(texts)) this.parts.store.setText(name, text);
    this.#undo.delete(id);
    this.#index();
    this.#send();
    return true;
  }

  /** Facts of memory.md whose trigger words fit a message, at most 3 (4.3). @param {string} message @param {Set<string>} skip ids already shown in this context @returns {Fact[]} */
  factsFor(message, skip) { return triggered(this.facts().filter((fact) => fact.file === 'memory' && !skip.has(fact.id)), message); }

  /** The recall tool (4.3). text is without a fence; outside is true when one of the hits carries the mark.
   *  @param {{ words?: string, around?: string, asked?: string }} args  asked: the message being answered. It holds the words too, but not the answer.
   *  @returns {{ text: string, outside: boolean, facts?: { id: string, text: string }[] }} facts: the saved ones among the hits */
  recall({ words: wanted = '', around, asked }) {
    this.#index();
    if (around) return this.#around(around.replace(/^\[|\]$/g, ''));
    if (!words(wanted).length) return { text: 'Give 2 to 5 words to search for.', outside: false };
    const now = this.parts.clock.now();
    const weigh = ({ kind, at, score }) => (score || 1) * WEIGHT[kind] * (kind === 'memory' ? 1 : Math.max(0.2, 0.5 ** (Math.max(0, now - at) / DAY_MS / 30)));
    const hits = this.#hits(wanted, asked).map((hit) => ({ ...hit, score: weigh(hit), text: hit.kind === 'memory' ? hit.text.replace(/ \{[^{}]+\}$/, '') : hit.text })).sort((a, b) => b.score - a.score);
    const picked = [];
    for (const hit of hits) {
      // One word such as "plumber?" is part of every longer text about plumbers, and must not hide those.
      if (picked.length < 6 && !picked.some((other) => hit.text.length < other.text.length * 2 && overlap(other.text, hit.text) > NEAR)) picked.push(hit);
    }
    if (!picked.length) return { text: `Nothing found for "${oneLine(wanted)}". That does not prove it was never said. Try other words, or ask the person.`, outside: false };
    const lines = picked.map((hit) => `[${hitId(hit)}] ${this.#date(hit.at)}, ${WHO[hit.kind]}: "${passage(hit.text, wanted)}"`);
    const ids = picked.filter((hit) => hit.kind === 'memory').map(hitId);
    return {
      text: `${picked.length === 1 ? '1 result.' : `${picked.length} results, best first.`}\n${lines.join('\n')}`, outside: picked.some((hit) => hit.outside),
      ...(ids.length && { facts: this.facts().filter((fact) => ids.includes(fact.id)).map(({ id, text }) => ({ id, text })) }),
    };
  }

  /** Adds a part to notes/<date>.md (4.5). @param {{ heading: string, text: string, outside: boolean, at?: number }} note  at: a moment on the day it belongs to */
  addNote({ heading, text, outside, at = this.parts.clock.now() }) {
    const { store } = this.parts;
    const date = day(at, store.options().zone);
    const name = `notes/${date}.md`;
    // Only the hub writes "## ". The search index reads the mark from that line, so no text may end the part early.
    const body = text.trim().replace(/^#{1,2} /gm, '### ');
    store.setText(name, `${store.text(name) ?? `# ${date}\n`}\n## ${oneLine(heading)}${outside ? ` ${MARK}` : ''}\n\n${body}\n`);
    this.#index();
  }

  // ---- Files ----

  #read(name) { return this.parts.store.text(name) ?? START[name]; }
  /** Every fact with its file and the whole line as it is written. */
  #lines() {
    return Object.entries(FILES).flatMap(([file, { name }]) => {
      const text = this.#read(name);
      const raw = text.split(/\r?\n/);
      return parseLines(text).map((line) => ({ ...line, file, raw: raw[line.at] }));
    });
  }
  /** Moves lines to notes/forgotten.md. That file is not searched. @returns {string} undo */
  #takeOut(lines, change) {
    const { store } = this.parts;
    const swaps = lines.map(({ file, raw }) => ({ name: FILES[file].name, old: null, fresh: raw }));
    store.setText(FORGOTTEN, lines.reduce((text, { raw }) => swap(text, null, raw), store.text(FORGOTTEN) ?? '# Forgotten\n'));
    for (const name of new Set(swaps.map((item) => item.name))) {
      store.setText(name, swaps.filter((item) => item.name === name).reduce((text, { fresh }) => swap(text, fresh, null), this.#read(name)));
    }
    return this.#changed(change, swaps);
  }
  /** After each change: keeps the way back, and tells the index and the phones. */
  #changed(change, swaps) {
    const undo = randomId();
    this.#undo.set(undo, swaps);
    if (this.#undo.size > 20) this.#undo.delete(this.#undo.keys().next().value);
    this.#index();
    this.#send({ ...change, undo });
    return undo;
  }
  #send(changed) {
    const full = this.fill() > 0.96; // No room for one more line.
    this.parts.sendAll({ type: 'memory', facts: this.facts(), ...(full && { full }), ...(changed && { changed }) });
  }

  // ---- Search ----

  /** Puts files in the search index that are new or changed since the last look, and takes out those that are gone. */
  #index() {
    const { store, log } = this.parts;
    const seen = log.state('indexed', {});
    const now = {};
    let notes = [];
    try { notes = readdirSync(store.path('notes')).filter((name) => /^\d{4}-\d\d-\d\d\.md$/.test(name)); } catch {} // Not made yet.
    for (const ref of [...Object.values(FILES).map((file) => file.name), ...notes.map((name) => `notes/${name}`)]) {
      const info = statSync(store.path(ref), { throwIfNoEntry: false });
      if (info) now[ref] = [info.size, info.mtimeMs];
    }
    const changed = Object.keys({ ...seen, ...now }).filter((ref) => String(seen[ref]) !== String(now[ref]));
    if (!changed.length) return;
    log.together(() => {
      for (const ref of changed) log.index(ref, now[ref] ? entriesOf(ref, store.text(ref) ?? '', Math.round(now[ref][1])) : []);
      log.setState('indexed', now);
    });
  }
  #hits(wanted, asked) {
    const { log } = this.parts;
    const useful = (hits) => hits.filter((hit) => hit.kind !== 'person' || hit.text !== asked);
    for (const query of ftsQueries(wanted)) {
      const hits = useful(log.search(query));
      if (hits.length) return hits;
    }
    // The index cannot split some languages into words, and it may be missing altogether.
    const pieces = (wanted.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((piece) => !log.searchable || JOINED.test(piece));
    return [...new Map(pieces.flatMap((piece) => useful(log.searchPlain(piece))).map((hit) => [hit.ref + hit.text, hit])).values()];
  }
  #around(id) {
    const { store, log } = this.parts;
    const date = /^n:(\d{4}-\d\d-\d\d)$/.exec(id)?.[1];
    const note = date && store.text(`notes/${date}.md`);
    if (note) return { text: note, outside: entriesOf(`notes/${date}.md`, note).some((entry) => entry.outside) };
    const messages = log.around(id.replace(/^c:/, ''), 5).filter((message) => message.text);
    if (!messages.length) return { text: `There is no message with the id ${id}. Use an id that starts with c: or n: from an earlier result.`, outside: false };
    const lines = messages.map(({ role, at, text }) => `${this.#date(at)}, ${role === 'user' ? WHO.person : WHO.beeko}: ${part(text, 0, 1500)}${text.length > 1500 ? ' [...]' : ''}`);
    return { text: lines.join('\n\n'), outside: messages.some((message) => message.role !== 'user' && message.outside) };
  }
  #date(at) { return new Date(at).toLocaleDateString('en-GB', { timeZone: this.parts.store.options().zone, day: 'numeric', month: 'short', year: 'numeric' }); }
}

/** The line with this id, or why there is not exactly one. */
function find(lines, id) {
  const [line, ...others] = lines.filter((item) => item.id === id);
  if (!line) return { problem: `There is no saved fact with the id ${id}. Nothing was changed.` };
  const other = others.find((item) => item.text.toLowerCase() !== line.text.toLowerCase());
  return other ? { problem: `Nothing was changed. The id ${id} fits two facts: "${line.text}" and "${other.text}". One of them must be changed by hand.` } : { line };
}
const oldest = (lines, file) => lines.filter((line) => line.file === file).sort((a, b) => (a.date || '9').localeCompare(b.date || '9')).slice(0, 5)
  .map(({ id, text }) => `[${id}] "${text}"`).join(', ');
const hitId = ({ kind, ref, text }) => (kind === 'memory' ? lineId(text) : kind === 'note' ? `n:${ref.slice(6, 16)}` : `c:${ref}`);
/** Up to 300 characters around the first word that was found. */
function passage(text, wanted) {
  const flat = oneLine(text);
  if (flat.length <= 300) return flat;
  const said = fold(flat);
  const from = Math.max(0, Math.min(...words(wanted).map((word) => said.indexOf(word)).filter((at) => at >= 0), Infinity) - 100);
  const start = Number.isFinite(from) ? Math.min(from, flat.length - 300) : 0;
  return `${start ? '...' : ''}${part(flat, start, start + 300)}${start + 300 < flat.length ? '...' : ''}`;
}
