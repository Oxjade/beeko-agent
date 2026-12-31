// Shows text letter for letter: a command, a path, an address, the lines of a file. What cannot be seen, turns text around
// or only looks like an ordinary letter is marked, so that one thing can never pass as another. Nothing is ever left out.
import { alike } from './alike.js';
import { el } from './dom.js';
import { inClockOf } from './parts.js';

const UNSEEN = /[^\P{C}\n\t]|[^\P{Z} \n]|\p{Default_Ignorable_Code_Point}|[\u2800\u0334-\u0338\u0488\u0489\u20D0-\u20FF\uFFFC\u{1D159}]/u;
const TURNS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const FROM_RIGHT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const TALK = ['mail', 'message', 'calendar', 'call', 'order', 'skill', 'memory']; // Words for people. They stand in the letters of the app, and only what a machine reads has numbered lines.
const MOST_MARKS = 3; // Accents on one letter. Piles of them can run over the lines above and below.

const code = (char) => `\\u{${char.codePointAt(0).toString(16)}}`;
export const many = (count, one, more = `${one}s`) => `${count.toLocaleString('en')} ${count === 1 ? one : more}`;

/** The signs that stand out at the start of rest: [kind, source, shown, note], or null for an ordinary letter.
 *  begun: something stands before it in the line. marks: how many accents the last letter has already. */
function special(rest, { begun, marks, before }) {
  const char = String.fromCodePoint(rest.codePointAt(0));
  const times = (one, max = Infinity) => { let count = 1; while (count < max && rest.startsWith(one, count * one.length)) count++; return count; };
  if (char === ' ') { const count = times(' '); return count === rest.length || count >= (begun ? 8 : 24) ? ['gap', rest.slice(0, count), many(count, 'space'), 'gap'] : null; }
  if (char === '\t') { const count = times('\t'); return begun ? ['gap', rest.slice(0, count), many(count, 'tab'), 'gap'] : null; }
  if (/^\u200D\p{Extended_Pictographic}/u.test(rest) && /[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F]$/u.test(before)) return null; // One picture made of several.
  const coded = /^\\u\{([0-9a-f]{2,6})\}/.exec(rest); // The computer has marked it already.
  if (coded || (UNSEEN.test(char) && !(char === '\uFE0F' && /\p{Extended_Pictographic}$/u.test(before)))) {
    const sign = coded ? coded[0] : char, count = times(sign), shown = coded ? sign : code(char), found = coded ? parseInt(coded[1], 16) : char.codePointAt(0);
    const all = count > 3 ? count : 1;
    return ['mark', sign.repeat(all), all > 1 ? `${shown} ${all.toLocaleString('en')} times` : shown, found < 0x110000 && TURNS.test(String.fromCodePoint(found)) ? 'turns' : 'unseen'];
  }
  if (marks >= MOST_MARKS && /\p{M}/u.test(char)) { const [pile] = /^\p{M}+/u.exec(rest); return ['mark', pile, many([...pile].length, 'more accent'), 'unseen']; }
  return null;
}
/** One line as pieces { kind, source, shown }. kind: 'text' | 'turned' (from right to left) | 'mark' | 'gap' | 'odd'. All sources together are the line. */
function readLine(line, notes, prose) {
  const odd = alike(line, { prose }), pieces = [];
  let marks = 0, begun = false;
  for (let at = 0; at < line.length;) {
    const char = String.fromCodePoint(line.codePointAt(at)), found = special(line.slice(at), { begun, marks, before: line.slice(Math.max(0, at - 2), at) });
    const like = !found && odd.has(at);
    const [kind, source, shown, note] = found ?? [like ? 'odd' : FROM_RIGHT.test(char) ? 'turned' : 'text', char, char, like && 'odd'], last = pieces.at(-1);
    if (note) notes.add(note);
    if (last?.kind === kind && (kind === 'text' || kind === 'turned')) { last.source += source; last.shown += shown; } else pieces.push({ kind, source, shown });
    marks = !found && /\p{M}/u.test(char) ? marks + 1 : 0;
    if (char !== ' ' && char !== '\t') begun = true;
    at += source.length;
  }
  return pieces;
}

/**
 * Reads a text into { lines, notes }. A line is { number, pieces }, or { number, blank } for many empty lines after each other.
 * notes says what stands out: 'turns', 'unseen', 'odd', 'gap'. prose: words for people, see alike.js.
 */
export function read(text, { prose = false } = {}) {
  const lines = [], notes = new Set(), all = String(text).split('\n');
  for (let i = 0; i < all.length; i++) {
    let blank = 0;
    while (i + blank < all.length && all[i + blank] === '') blank++;
    if (blank > 3) { notes.add('gap'); lines.push({ number: i + 1, blank }); i += blank - 1; } else lines.push({ number: i + 1, pieces: readLine(all[i], notes, prose) });
  }
  return { lines, notes };
}
/** The text again, from what read() gave. For the test that nothing gets lost. */
export const whole = ({ lines }) => lines.map((line) => (line.blank ? '\n'.repeat(line.blank - 1) : line.pieces.map((piece) => piece.source).join(''))).join('\n');

/** What to say about it, in plain words. */
export function remarks(notes) {
  const found = [notes.has('turns') && 'signs that turn text around', notes.has('unseen') && 'signs that cannot be seen', notes.has('odd') && 'letters or signs that may not be what they look like'].filter(Boolean);
  return found.length ? `Look closely. This holds ${found.join(', ').replace(/, ([^,]*)$/, ' and $1')}. They are marked.` : '';
}

/** A line never breaks behind a dash: "-rf" stays in one piece. */
const plain = (text) => text.split(/(-{1,2}\w)/).map((part, i) => (i % 2 ? el('span.exact-keep', {}, part) : part));
const draw = ({ kind, shown }) => (kind === 'text' ? plain(shown) : kind === 'turned' ? el('bdi', { dir: 'rtl' }, shown) : el(`b.${{ mark: 'exact-mark', gap: 'exact-mark.exact-gap', odd: 'exact-odd' }[kind]}`, {}, shown));
/** A text inside a sentence, such as a title with a file name in it. prose: false marks the signs in it as in a command, for a line with a path. */
export const inline = (text, { prose = true } = {}) => read(text, { prose }).lines.flatMap((line, i) => [i ? ' ' : null, ...(line.pieces ?? []).map((piece) => (piece.kind === 'text' ? piece.shown : draw(piece)))]);

/** Splits the pieces of one line at a place in its text. */
function cut(pieces, place) {
  const before = [], behind = [];
  let at = 0;
  for (const piece of pieces) {
    const { source, kind } = piece, end = at + source.length;
    if (end <= place) before.push(piece); else if (at >= place) behind.push(piece); else if (kind !== 'text') before.push(piece); else {
      before.push({ kind, source: source.slice(0, place - at), shown: source.slice(0, place - at) });
      behind.push({ kind, source: source.slice(place - at), shown: source.slice(place - at) });
    }
    at = end;
  }
  return [before, behind];
}
/** Where the part begins and ends that matters most: the name of a file, or the place an address leads to. */
export function heart(text, about) {
  if (text.includes('\n')) return null;
  if (about === 'web') { const found = /^([a-z][\w+.-]*:\/\/)([^/?#]+)/i.exec(text); return found && [found[1].length, found[0].length]; }
  if (about !== 'file') return null;
  const start = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1;
  return start && start < text.length ? [start, text.length] : null;
}
function fill(pieces, text, about) {
  const main = heart(text, about);
  if (!main) return pieces.flatMap(draw);
  const [front, rest] = cut(pieces, main[0]), [middle, end] = cut(rest, main[1] - main[0]), question = about === 'web' ? text.indexOf('?', main[1]) : -1;
  const [path, asked] = question < 0 ? [end, []] : cut(end, question - main[1]);
  return [el('span.exact-dim', {}, front.flatMap(draw)), ...middle.flatMap(draw), el('span.exact-dim', {}, path.flatMap(draw)), asked.length > 0 && el('span.exact-asked', {}, asked.flatMap(draw))];
}

const FIRST = 720, LINES = 18; // So much of a long text is shown before "Show all".
/** The first lines, and how many letters are still to come. A line that is much too long is cut, so nothing is too long to be cut. */
function start(lines, size) {
  const some = [];
  let shown = 0;
  for (const line of lines) {
    const long = line.blank ?? line.pieces.reduce((sum, { source }) => sum + source.length, 0) + 1, room = FIRST - shown;
    if (some.length === LINES || room < 60) break;
    if (long > room + 200) { some.push({ ...line, pieces: cut(line.pieces, room)[0] }); shown += room; break; }
    some.push(line); shown += long;
  }
  const left = size - Math.min(size, shown);
  return left > 80 ? { lines: some, left } : { lines, left: 0 };
}

/** The question for a program on another machine: only words that code writes. Anything to press or to type keeps its numbered lines. */
const LOOK = /^Look at its window\n\n[^\n]+$/;
/** The box with the exact text. With more than one line they are numbered, so a long line that wraps does not look like two.
 *  all: false shows only the beginning of a long text. left: how many letters are not shown then. What stands out is looked for in all of it. */
export function exactBox(text, { about, label = 'Exactly this', all = true } = {}) {
  const found = read(text, { prose: !['command', 'web'].includes(about) }), last = found.lines.at(-1), count = last.number + (last.blank ?? 1) - 1, long = text.length > 420 || count > 9;
  const { lines, left } = all ? { lines: found.lines, left: 0 } : start(found.lines, text.length), talk = TALK.includes(about) || (about === 'screen' && LOOK.test(text)), numbers = count > 1 && !talk;
  const box = el(`pre.exact${numbers ? '.exact-many' : ''}${talk ? '.exact-talk' : ''}`, { dir: 'ltr', translate: 'no', tabindex: '0', role: 'group', 'aria-label': label }, lines.map(({ number, pieces, blank }) => el('span.exact-line', {},
    numbers && el('span.exact-number', { 'aria-hidden': 'true' }, String(number)),
    el('span.exact-code', {}, blank ? el('b.exact-mark.exact-gap', {}, `${blank} empty lines`) : pieces.length ? fill(pieces, text, about) : '\u200b'))));
  return { box, notes: found.notes, left, broad: count > 1 || text.length > 130, size: long && !left ? `${many(text.length, 'character')}${count > 1 ? ` on ${count} lines` : ''}` : '' };
}

const FACT = /^(\p{Lu}[\p{L}\p{N} ()'/-]{1,38}): (.+)$/u, ORDER = /^sudo \S/;
/** A time never breaks inside: "7:00 PM", and "to 9:00 PM" goes to the next line as one. The space stays an ordinary one. */
const unbroken = (words) => words.split(/((?:\bto )?\b\d{1,2}:\d\d(?: [ap]\.?m\b\.?)?)/i).flatMap((part, i, all) => {
  if (i % 2) return el('span.exact-whole', {}, part);
  const start = i > 0 && part.startsWith(' ') ? ' ' : '', rest = part.slice(start.length), end = i < all.length - 1 && rest.endsWith(' ') ? ' ' : '', middle = rest.slice(0, rest.length - end.length); // The space beside a time is no odd space at the edge of the value.
  return [start, middle && inline(middle), end].flat(9).filter(Boolean);
});
/** An exact text that code wrote as "Label: words", line by line, as rows with the label above. null when a line is written in another way.
 *  timed: code wrote the time beside "When", so it stands in the clock of this phone like every other. What goes to a website is never touched.
 *  row(name, value): what a line that has to be typed on the server gets, so that it can be taken along. */
export function factsBox(text, { row, timed = false }) {
  const lines = text.split('\n'), rows = [], notes = new Set();
  for (const line of lines) {
    // The further lines of what stands above, moved in by code. They stay with it, whatever they look like.
    if (rows.length && line.startsWith('    ')) { read(line.slice(4), { prose: true }).notes.forEach((note) => notes.add(note)); rows.at(-1).values.push(el('dd', { dir: 'auto' }, inline(line.slice(4)))); continue; }
    const [, label, words = line] = FACT.exec(line) ?? [];
    if (!label && !ORDER.test(line)) return null;
    read(words, { prose: true }).notes.forEach((note) => notes.add(note));
    const value = ORDER.test(words) ? row('', words) : el('dd', { dir: 'auto' }, timed && label === 'When' ? unbroken(inClockOf(words)) : inline(words)), before = rows.at(-1);
    if (label && before?.label === label) before.values.push(value); else rows.push({ label, values: [value] });
  }
  const box = el(`dl.exact.card-facts${rows.length > 3 ? '.is-tight' : ''}`, { tabindex: '0', role: 'group', 'aria-label': 'Exactly this' }, rows.map(({ label, values }) => el('div', {}, label && el('dt', {}, label), values)));
  return { box, notes, left: 0, broad: true, size: '' };
}

/** A text of a person as they wrote it: ordinary letters, each line on its own, and the same marks as in the exact text. */
const letter = (lines) => el('dd.card-letter', { dir: 'auto' }, lines.flatMap(({ pieces, blank }, i) => [i > 0 && '\n', ...(blank ? [el('b.exact-mark.exact-gap', {}, `${blank} empty lines`)] : pieces.flatMap(draw))]));
const HEAD = /^To: .+\n(Copy to: .+\n)?Subject: .+(\nFiles: .+)?$/;
/** The exact text of a mail: its head as rows, and below the first empty line the letter. Without a letter it is only rows.
 *  null when the head is not exactly the one that code writes, because a name with a new line in it could bring a "To:" of its own. */
export function letterBox(text, { row, all = true, timed }, form = HEAD) {
  const end = text.indexOf('\n\n');
  if (end < 0) return factsBox(text, { row, timed });
  const words = text.slice(end + 2), head = form.test(text.slice(0, end)) && words && factsBox(text.slice(0, end), { row });
  if (!head) return null;
  const found = read(words, { prose: true }), { lines, left } = all ? { lines: found.lines, left: 0 } : start(found.lines, words.length);
  found.notes.forEach((note) => head.notes.add(note));
  head.box.className += ' is-letter';
  head.box.append(el('div', {}, el('dt.exact-hush', {}, 'Text'), letter(lines)));
  return { ...head, left };
}
/** The same for a text to somebody. From the phone of the person it has only a receiver. */
export const textBox = (text, how) => text.includes('\n\n') ? letterBox(text, how, /^To: .+(\nFrom: .+\nCosts: .+)?$/) : null; // Without a head it is only words, also when they look like one.
/** What a service gets, "name: value" for each field, with the further lines of a value moved in by four spaces. null when it is written in another way or long. */
export function fieldsBox(text, { all = true }) {
  const fields = [], notes = new Set();
  if (!all && text.length > FIRST + 80) return null;
  for (const line of text.split('\n')) {
    const [, name, value] = /^(\w[\w .-]{0,59}|"(?:[^"\\]|\\.)*"):(?: (.*))?$/.exec(line) ?? [], last = fields.at(-1);
    if (last && line.startsWith(last.deep ? '  ' : '    ')) last.lines.push(line.slice(last.deep ? 2 : 4)); else if (name) fields.push({ name, deep: value === undefined, lines: value === undefined ? [] : [value] }); else return null; // "pages:" alone has what lies deeper below it, moved in by two.
  }
  const box = el('dl.exact.card-facts', { tabindex: '0', role: 'group', 'aria-label': 'Exactly this' }, fields.map(({ name, lines }) => {
    const found = read(lines.join('\n'), { prose: true });
    for (const note of [...found.notes, ...read(name).notes]) notes.add(note);
    return el('div', {}, el('dt', { dir: 'auto' }, inline(name)), letter(found.lines));
  }));
  return { box, notes, left: 0, broad: true, size: '' };
}

/** What goes to a service at home stands behind "Details" on its card, because the title, how it is now and what hangs on it say the same in words. null: another card.
 *  open: the words do not say all of it, or something in it stands out. Then it lies open and has to be read before there can be a yes. Pure. */
export function requestOf({ about, title, exact = '' }, notes = read(exact).notes) {
  const [method, address = '', ...rest] = exact.split('\n');
  if (about !== 'connection' || !/^Method: [A-Z]+$/.test(method) || !/^Address: \S+$/.test(address)) return null;
  const said = !/^(Open|Send|Delete) this /.test(title) && !address.includes('?') && notes.size === 0;
  const plain = rest.length === 0 || (rest.length === 1 && /^Switch blocking /.test(title) && /^Content: \{"(enabled|blocking)":(true|false)(,"(duration|timer)":(\d+|null))?\}$/.test(rest[0]));
  return { open: !said || !plain };
}

/** Which lines leave, stay and come: [{ how: 'out' | 'same' | 'in', text }]. */
export function compare(before, after) {
  const a = before === '' ? [] : before.split('\n'), b = after === '' ? [] : after.split('\n');
  // same[i][j]: how many lines are still the same from a[i] and b[j] on.
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1)), rows = [];
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { rows.push({ how: 'same', text: a[i++] }); j++; } else if (i < a.length && (j === b.length || same[i + 1][j] >= same[i][j + 1])) rows.push({ how: 'out', text: a[i++] }); else rows.push({ how: 'in', text: b[j++] });
  }
  return rows;
}
const HOW = { out: ['\u2212', 'Taken out: '], in: ['+', 'Put in: '], same: ['', 'Stays: '] };
/** The lines of a file before and after. */
export function changeBox({ before, after, more = 0 }) {
  const notes = new Set(), fresh = before === '';
  const rows = compare(before, after).map(({ how, text }, i, all) => {
    const pieces = readLine(text, notes, true), hidden = / \[\.\.\. [\d,]+ more characters\]$/.exec(text);
    const parts = hidden ? cut(pieces, hidden.index) : [pieces, []];
    return el(`span.exact-line.exact-${how}${all[i - 1]?.how === how ? '' : '.exact-top'}${all[i + 1]?.how === how ? '' : '.exact-end'}`, {}, el('span.exact-number', { 'aria-hidden': 'true' }, HOW[how][0]), !fresh && el('span.exact-hush', {}, HOW[how][1]), el('span.exact-code', {}, parts[0].length ? parts[0].flatMap(draw) : '\u200b', hidden && el('b.exact-mark.exact-gap', {}, hidden[0].slice(6, -1))));
  });
  const box = el(`pre.exact.exact-change${fresh ? '.exact-fresh' : ''}`, { dir: 'ltr', translate: 'no', tabindex: '0', role: 'group', 'aria-label': fresh ? 'What will be in it' : 'What changes' }, rows);
  return { box, notes, rest: more > 0 ? `${many(more, 'more line')} ${more === 1 ? 'is' : 'are'} not shown here.` : '' };
}

/** Which way a sentence in the person's own language runs. */
export const direction = (text) => { const first = /\p{L}/u.exec(text)?.[0]; return first && FROM_RIGHT.test(first) ? 'rtl' : 'ltr'; };
