// Finding, reading, writing and sending files.
import { createHash } from 'node:crypto';
import { constants, open, opendir, lstat, mkdir, realpath, stat, writeFile as put } from 'node:fs/promises';
import { basename, dirname, extname, join, sep } from 'node:path';
import { randomId } from '../../../shared/protocol.js';
import { closedPlace, madeFolder, madeName, placesOf, readRule, realPath, writeRule } from '../allow.js';
import { PlainError, quoted } from '../checks.js';
import { sizes } from '../context.js';
import { PACKED } from '../lists.js';
import { madeAs, noteMade } from '../made.js';
import { writePrivate } from '../store.js';

/** @typedef {import('./index.js').ToolBody} ToolBody */
/** @typedef {import('./index.js').Here} Here */

const DAY_MS = 86_400_000;
const PART = 96 * 1024;
const MB = 1024 ** 2;

export const KINDS = {
  document: 'pdf doc docx odt rtf txt md pages', spreadsheet: 'xls xlsx ods csv numbers', picture: 'jpg jpeg png heic gif webp svg tif tiff',
  video: 'mp4 mov mkv avi webm m4v', audio: 'mp3 m4a wav flac ogg aac', archive: 'zip rar 7z tar gz dmg iso',
};
export const ending = (path) => extname(path).slice(1).toLowerCase();
export const isKind = (path, kind) => KINDS[kind].split(' ').includes(ending(path));
const TYPES = {
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', json: 'application/json', zip: 'application/zip',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** 49152 becomes "48 KB". */
export function sizeText(bytes) {
  const step = bytes < 1000 ? 0 : bytes < 1000 * 1024 ? 1 : bytes < 1000 * MB ? 2 : 3;
  const value = bytes / 1024 ** step;
  return `${step > 1 && value < 10 ? value.toFixed(1) : Math.round(value)} ${['bytes', 'KB', 'MB', 'GB'][step]}`;
}
export const plain = (text) => text.replace(/\p{C}/gu, '');
/** A path as the person knows it. @param {string} path @param {string} home the real path */
export const shortPath = (path, home) => plain(path === home || path.startsWith(home + sep) ? `~${path.slice(home.length)}`.replaceAll('\\', '/') : path);
const fold = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const count = (number) => number.toLocaleString('en-US');

// ---- find_files ----

const MOST = { levels: 8, entries: 60_000, ms: 12_000, shown: 30 };

/** Walks level by level, so that when it has to stop, the folders near the top were seen. */
async function walk(top, here, fits) {
  const { clock, signal, home, store } = here;
  const places = placesOf({ home, store });
  const [end, found, closed] = [clock.now() + MOST.ms, [], []];
  let [entries, stopped, deeper] = [0, '', false];
  let level = [top];
  for (let depth = 1; level.length && !stopped; depth++) {
    if (depth > MOST.levels) { deeper = true; break; }
    const next = [];
    for (const folder of level) {
      if (stopped) break;
      try {
        for await (const entry of await opendir(folder)) {
          signal.throwIfAborted();
          if (++entries > MOST.entries) stopped = `${count(MOST.entries)} files`;
          else if (clock.now() > end) stopped = `${MOST.ms / 1000} seconds`;
          if (stopped) break;
          const isFolder = entry.isDirectory();
          if (!isFolder && !entry.isFile()) continue; // Links, pipes and the like.
          const path = join(folder, entry.name);
          if (/^(node_modules|\$recycle\.bin)$/i.test(entry.name) || closedPlace(path, places)) continue;
          if (isFolder) next.push(path);
          if (!fits(entry.name, isFolder)) continue;
          const info = await lstat(path).catch(() => null);
          if (info) found.push({ path, isFolder, size: info.size, changed: info.mtimeMs });
        }
      } catch (error) {
        signal.throwIfAborted();
        if (['EACCES', 'EPERM'].includes(error.code)) closed.push(folder);
      }
    }
    level = next;
  }
  return { found, closed, stopped, deeper };
}

/** Always free. @type {ToolBody} */
export const findFiles = {
  name: 'find_files', verb: 'searching', changes: false, seconds: 15,
  title: ({ words }) => (words ? `Looking for "${words.slice(0, 60)}"` : 'Looking for files'),
  async rule({ folder = '~' }, here) {
    const path = await realPath(folder, here.home);
    const text = closedPlace(path, placesOf(here));
    if (text) return { level: 'refuse', text };
    if (!(await stat(path).catch(() => null))?.isDirectory()) return { level: 'refuse', text: 'There is no such folder.' };
    return { level: 'free', found: { path } };
  },
  async run({ words = '', type = 'any', days, sort = 'newest' }, here) {
    const { path: top } = here.rule.found;
    const home = await realpath(here.home);
    const wanted = fold(words).split(/\s+/).filter(Boolean);
    const since = days > 0 ? here.clock.now() - days * DAY_MS : 0;
    const right = (name, isFolder) => (isFolder ? type === 'folder' || (type === 'any' && wanted.length > 0) : type === 'any' || (type !== 'folder' && isKind(name, type)));
    const { found, closed, stopped, deeper } = await walk(top, here, (name, isFolder) => right(name, isFolder) && wanted.every((word) => fold(name).includes(word)));
    const good = found.filter((file) => file.changed >= since).sort((a, b) => (sort === 'biggest' ? b.size - a.size : b.changed - a.changed));
    const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: here.store.options().zone });
    const kind = type === 'any' ? 'files' : type === 'folder' ? 'folders' : `${type} files`;
    const what = good.length === 1 ? kind.slice(0, -1) : kind;
    const about = `${what}${words && ` for "${words}"`} in ${shortPath(top, home)}`;
    const lines = [
      good.length > MOST.shown ? `Found ${count(good.length)} ${about}. These are the ${MOST.shown} ${sort === 'biggest' ? 'biggest' : 'newest'}.`
        : good.length ? `Found ${good.length} ${about}, ${sort} first.` : `Found no ${about}.`,
      stopped && `Stopped after ${stopped}. Name a folder to search deeper.`,
      deeper && `Folders more than ${MOST.levels} levels down were not searched.`,
      closed.length && `The system did not let me look in ${closed.slice(0, 3).map((path) => shortPath(path, home)).join(', ')}.${here.platform.os === 'mac' ? ' The person can allow it for the terminal app in the privacy settings of the Mac.' : ''}`,
      ...good.slice(0, MOST.shown).map(({ path, isFolder, size, changed }) => `${shortPath(path, home)} | ${isFolder ? 'folder' : sizeText(size)} | ${day.format(changed)}`),
    ];
    return {
      ok: true, text: lines.filter(Boolean).join('\n'), done: words ? `Looked for "${words.slice(0, 60)}"` : 'Looked for files',
      ...((good.length || closed.length) && { outside: `file names in ${shortPath(top, home)}`, seen: `file names in ${shortPath(top, home)}` }),
    };
  },
};

// ---- Reading ----

/** Opens a file without following a link, and without waiting for ever at a pipe. */
async function openFile(path) {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch((error) => {
    throw new PlainError(error.code === 'ENOENT' ? 'There is no file there.' : error.code === 'EISDIR' ? 'That is a folder.' : 'The system did not let me open that file.');
  });
  const info = await handle.stat();
  if (info.isFile()) return { handle, info };
  await handle.close();
  throw new PlainError('That is not an ordinary file.');
}
/** A whole file, or the first bytes of a larger one. */
async function bytesOf(path, max) {
  const { handle, info } = await openFile(path);
  try {
    if (info.size <= max) return { bytes: await handle.readFile(), info };
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(max), 0, max, 0);
    return { bytes: buffer.subarray(0, bytesRead), info };
  } finally { await handle.close(); }
}
const stampOf = (info) => `${info.size} ${info.mtimeMs}`;

const OFFICE = { pdf: 'PDF', doc: 'Word file', docx: 'Word file', odt: 'text document', rtf: 'text document' };
const cannotRead = (kind, os) => `This is a ${kind} and I cannot read ${kind}s here.${kind === 'PDF' && os !== 'windows' ? ' Installing "poppler" would fix that.' : ''} I can still send it to the phone.`;

/** The text of a file as read_file sees it, up to 2 MB. Also for a watch on a file. @param {string} path from realPath
 *  @param {{ platform: import('./platform.js').Platform, signal?: AbortSignal }} here
 *  @returns {Promise<{ ok: boolean, text: string, note?: string, exact?: string }>} text says why when it is not ok. note: what the reader should know.
 *   exact: missing when the text is not the file letter for letter, so that write_file must not replace it; otherwise the size and time of the file */
export async function fileText(path, { platform, signal }) {
  const { bytes, info } = await bytesOf(path, 2 * MB);
  const office = OFFICE[ending(path)];
  if (office && (office !== 'text document' || bytes.subarray(0, 8000).includes(0) || bytes.subarray(0, 5).toString() === '{\\rtf')) {
    const text = await platform.documentText(path, signal);
    if (text === null) return { ok: false, text: cannotRead(office, platform.os) };
    return text.trim() ? { ok: true, text } : { ok: false, text: `I found no text in this ${office}. It may be a scan, or locked with a password.` };
  }
  if (bytes.subarray(0, 8000).includes(0)) return { ok: false, text: 'This is not a text file, so I cannot read it. I can still send it to the phone.' };
  const cut = info.size > 2 * MB;
  const note = cut ? 'Only the first 2 MB were read.' : '';
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: cut }), note, ...(!cut && { exact: stampOf(info) }) };
  } catch {
    return { ok: true, text: new TextDecoder('windows-1252').decode(bytes), note: `${note} Not in UTF-8, so it was read as Windows-1252.`.trim() };
  }
}

/** readRule, but no card for a folder, because that would allow something that cannot work. */
async function fileRule({ path }, here, asking) {
  const rule = await readRule(path, here, asking);
  const isFolder = rule.found && (await stat(rule.found.path).catch(() => null))?.isDirectory();
  return isFolder ? { level: 'refuse', text: 'That is a folder. Use find_files to see what is in it.' } : rule;
}

/** readRule. Adds to here.run.read. @type {ToolBody} */
export const readFile = {
  name: 'read_file', verb: 'reading', changes: false, seconds: 30,
  title: ({ path }) => `Reading ${basename(path)}`,
  rule: ({ path }, here) => fileRule({ path }, here),
  async run({ path: said, from_line: from = 1, lines: wanted = 400 }, here) {
    const { path } = here.rule.found;
    const { ok, text, note, exact } = await fileText(path, here);
    const name = basename(said);
    if (!ok) return { ok, text, done: `Could not read ${name}` };
    const all = text.split(/\r?\n/);
    if (all.at(-1) === '') all.pop();
    const done = `Read ${name}`;
    const outside = `the file ${said}`, seenAs = quoted(name);
    const seen = here.run.read.get(path);
    // Reading on where the last part ended counts as having read it all.
    const before = seen?.exact === exact ? seen?.upTo ?? 0 : 0;
    const start = Math.max(from, 1);
    const room = sizes(here.store.model()).resultChars - 300; // Room for the first line, so that run.js has nothing to cut out.
    const shown = [];
    let used = 0;
    for (const line of all.slice(start - 1, start - 1 + Math.max(wanted, 1))) {
      if (shown.length && used + line.length + 1 > room) break;
      shown.push(line.slice(0, room));
      used += line.length + 1;
    }
    const last = start + shown.length - 1;
    const whole = shown.join('').length === all.slice(start - 1, last).join('').length;
    const upTo = whole && start <= before + 1 ? Math.max(before, last) : before;
    here.run.read.set(path, { whole: Boolean(exact) && upTo >= all.length, upTo, exact });
    if (!all.length) return { ok: true, text: 'The file is empty.', done };
    if (!shown.length) return { ok: false, text: `The file has only ${count(all.length)} lines.`, done: `Could not read ${name}` };
    const first = [`Lines ${count(start)} to ${count(last)} of ${count(all.length)}.`, note, !whole && `Line ${count(start)} is too long, so its end is missing.`,
      last < all.length && `To read on, use from_line ${last + 1}.`].filter(Boolean).join(' ');
    return { ok: true, text: `${first}\n${shown.join('\n')}`, outside, seen: seenAs, done };
  },
};

// ---- Sending ----

const LIMIT = 50 * MB;

/** readRule. Gives files: [log.addFile(...)]. @type {ToolBody} */
export const sendFile = {
  name: 'send_file', verb: 'sending', changes: false, seconds: 10,
  title: ({ path }) => `Sending ${basename(path)}`,
  rule: ({ path }, here) => fileRule({ path }, here, (name) => ({ title: `Send ${name} to your phone?`, detail: 'It goes only to your phone.' })),
  async run(args, here) {
    const { path } = here.rule.found;
    const { handle, info } = await openFile(path);
    await handle.close();
    const name = basename(path);
    if (info.size > LIMIT) return { ok: false, text: `Not sent. ${name} is ${sizeText(info.size)}, and the limit is 50 MB.`, done: `Could not send ${name}` };
    return { ok: true, text: `Sent ${name} (${sizeText(info.size)}) to the phone.`, done: `Sent ${name}`, files: [offer(here.log, path, info)] };
  },
};
/** Puts a file on the list from which a phone can download it. */
export const offer = (log, path, info) => log.addFile({ path, name: plain(basename(path)), type: TYPES[ending(path)] ?? 'application/octet-stream', size: info.size, changed: info.mtimeMs });

const GONE = { error: 'This file was moved or changed. Ask me to send it again.' };
/** One part of a file for the phone, up to 96 KB (9.4). Checks again that the place is not private and the file did not change.
 *  @param {import('../server.js').Parts} parts @param {string} id @param {number} from
 *  @returns {Promise<{ data: string, last: boolean } | { error: string }>} data is base64url */
export async function filePart({ log, home, store }, id, from) {
  const file = log.file(id);
  if (!file) return { error: 'This file is no longer offered. Ask me to send it again.' };
  // The real path now, because a folder on the way could have become a link to a private place.
  if (await realpath(file.path).catch(() => null) !== file.path || closedPlace(file.path, { home, folder: store.folder })) return GONE;
  let handle;
  try {
    const opened = await openFile(file.path);
    handle = opened.handle;
    if (opened.info.size !== file.size || Math.round(opened.info.mtimeMs) !== file.changed) return GONE;
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(PART), 0, PART, from);
    return { data: buffer.toString('base64url', 0, bytesRead), last: from + bytesRead >= file.size };
  } catch { return GONE; } finally { await handle?.close(); }
}

// ---- Looking again ----

/** Whether a file is as this run left it. For write_file (hash: of what was written) and run_command (gone or not).
 *  loose: a command ran since then that may have changed any file, so nobody can tell whether it is wrong when this one is gone.
 *  @param {string} path @param {{ hash?: string, gone?: boolean, isFile?: boolean, missing?: boolean, loose?: boolean }} wanted @param {Here} here @returns {Promise<import('./index.js').Look>} */
export async function checkFile(path, { hash: written, gone, isFile, missing, loose }, { home }) {
  const name = plain(basename(path)).slice(0, 80);
  const info = await lstat(path).catch((error) => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; });
  if (written) {
    if (!info) return { ok: loose ? null : false, text: `${name} is not there` };
    const { bytes: now } = await bytesOf(path, 4 * MB);
    return hash(now) === written ? { ok: true, text: `${name} is there, ${now.length === 1 ? '1 byte' : sizeText(now.length)}` } : { ok: null, text: `${name} is there, but it is no longer what I wrote` };
  }
  const folder = dirname(path);
  const place = folder === await realpath(home) ? 'your home folder' : plain(basename(folder)).slice(0, 60) || 'that folder';
  const right = Boolean(info) !== gone;
  const says = gone ? (missing ? 'was not there in the first place' : right ? `is gone from ${place}` : `is still in ${place}`) : right ? `is in ${place}` : `is not in ${place}`;
  return { ok: right ? !missing || null : loose ? null : false, text: `${name} ${says}`, many: { says: says.replace(/^is/, 'are').replace(/^was/, 'were'), isFile } };
}

// ---- write_file ----

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Every place where a passage stands, in one pass (the way of Knuth, Morris and Pratt). A search that starts again at each letter can keep the hub busy for minutes. */
function search(text, find) {
  const [found, back] = [[], [0]]; // back: how many letters still fit when the next one does not.
  for (let i = 1, fits = 0; i < find.length; i++) {
    while (fits && find[i] !== find[fits]) fits = back[fits - 1];
    if (find[i] === find[fits]) fits++;
    back.push(fits);
  }
  for (let i = 0, fits = 0; i < text.length; i++) {
    while (fits && text[i] !== find[fits]) fits = back[fits - 1];
    if (text[i] === find[fits]) fits++;
    if (fits === find.length) { found.push(i + 1 - fits); fits = 0; }
  }
  return found;
}
/** A text without spaces at line ends and with plain quotes. from: where each of its letters stood. */
function loosen(text) {
  const from = new Uint32Array(text.length + 1);
  let [size, start] = [0, 0];
  const lines = text.split('\n').map((line) => {
    let end = line.length;
    while (' \t\r'.includes(line[end - 1])) end--;
    for (let i = 0; i < end; i++) from[size++] = start + i;
    from[size++] = start + line.length; // The end of the line.
    start += line.length + 1;
    return line.slice(0, end);
  });
  return { loose: lines.join('\n').replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"'), from };
}
/** Where a passage is in a text: exactly, or else without looking at spaces at line ends and the shape of quotes. @returns {{ at: number, length: number }[]} */
function places(text, find) {
  const exact = search(text, find);
  if (exact.length) return exact.map((at) => ({ at, length: find.length }));
  const [{ loose, from }, { loose: wanted }] = [loosen(text), loosen(find)];
  if (!wanted.trim()) return [];
  return search(loose, wanted).map((at) => ({ at: from[at], length: from[at + wanted.length - 1] + 1 - from[at] }));
}
/** The 5 lines around the one that shares the most words with the passage. */
function closest(text, find) {
  const wanted = new Set(fold(find).match(/[\p{L}\p{N}]+/gu));
  const lines = text.split('\n');
  const score = lines.map((line) => new Set((fold(line.slice(0, 2000)).match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => wanted.has(word))).size);
  const best = Math.max(0, score.indexOf(score.reduce((a, b) => Math.max(a, b), 0)) - 2);
  return lines.slice(best, best + 5).map((line) => line.slice(0, 300)).join('\n');
}
/** The lines that differ, for the card: 20 before and 20 after at most. more is how many are not shown. */
export function changedLines(old, next) {
  const [a, b] = [old.split('\n'), next.split('\n')];
  let start = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const [before, after] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const show = (lines) => lines.slice(0, 20).map((line) => (line.length > 400 ? `${line.slice(0, 400)} [... ${count(line.length - 400)} more characters]` : line)).join('\n');
  return { before: show(before), after: show(after), more: Math.max(0, before.length - 20) + Math.max(0, after.length - 20) };
}

/** What would be in the file afterwards. Throws a PlainError when it must not be done, or gives a result when the reason holds text from the file.
 *  @returns {Promise<{ old?: string, next: string, bytes: Buffer } | { result: import('./index.js').Result }>} */
async function newContents({ text, find }, path, here) {
  const no = (reason) => { throw new PlainError(`Not changed. ${reason}`); };
  if (text.length > 200_000) no('That is over 200,000 characters. Split it into several files.');
  if (text.includes('\0')) no('I can only write text.');
  const exists = await stat(path).catch(() => null);
  const mark = /\[hidden\]|characters left out \.\.\.\]/.exec(text)?.[0];
  if (!exists) {
    if (find) no('There is no such file.');
    if (mark) no(`"${mark}" stands for text you did not see. Write the real text, or leave it out.`);
    if (PACKED.test(ending(path))) no('I can only write plain text files, such as .txt, .md or .csv.');
    if (!path.startsWith(madeFolder(here.home) + sep) && !(await stat(dirname(path)).catch(() => null))?.isDirectory()) no(`That folder does not exist. I can make new folders only in ${madeName(here.home)}.`);
    return { next: text, bytes: Buffer.from(text) };
  }
  const { bytes: now, info } = await bytesOf(path, 2 * MB + 1);
  if (now.length > 2 * MB) no('That file is too large for me to change.');
  const seen = here.run.read.get(path), isMine = madeAs(here.log, path) === hash(now);
  // Every answer from here on tells something about the file, and this run may not have been allowed to read it.
  if (!seen && !isMine) no('Read the file first.');
  if (!isMine && seen.exact !== stampOf(info) && here.mayRead && !await here.mayRead(path)) no('Read the file again first.'); // On a machine of another server: a yes to reading it a while ago is none to reading it now.
  let raw;
  try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(now); } catch { no('That file is not in UTF-8, and changing it could damage it.'); }
  if (raw.includes('\0') || PACKED.test(ending(path))) no('That is not a plain text file.');
  if (mark && !raw.includes(mark)) no(`"${mark}" stands for text you did not see. Use find to change one passage around it.`);

  const start = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
  const windows = raw.includes('\r\n') && !/(^|[^\r])\n/.test(raw); // Only when every line ends that way. A mixed file stays as it is.
  const unix = (value) => (windows ? value.replaceAll('\r\n', '\n') : value);
  const old = unix(raw.slice(start.length));
  let next = unix(text).replace(/^\uFEFF/, '');
  if (find) {
    const found = places(old, unix(find));
    if (found.length > 1) no(`That passage occurs ${found.length} times. Include more of the text around it.`);
    if (!found.length) return { result: { ok: false, text: `Not changed. That passage is not in the file. The closest lines are:\n${closest(old, find)}`, outside: `the file ${shortPath(path, await realpath(here.home))}`, seen: quoted(basename(path)) } };
    const [{ at, length }] = found;
    next = old.slice(0, at) + next + old.slice(at + length); // By position, because replace() gives $& a meaning.
  } else if (old && !(seen?.whole && seen.exact === stampOf(info))) no('You have seen only part of this file, or not how it is now, so the rest would be lost. Use find to change one passage.');
  if (next === old) no('The file already says exactly that.');
  return { old, next, bytes: Buffer.from(start + (windows ? next.replaceAll('\n', '\r\n') : next)) };
}

/** writeRule, with the lines before and after. @type {ToolBody} */
export const writeFile = {
  name: 'write_file', verb: 'writing', changes: true, seconds: 10,
  title: ({ path }) => `Writing ${basename(path)}`,
  async rule(args, here) {
    const path = await realPath(args.path, here.home);
    const text = closedPlace(path, { ...placesOf(here), write: true });
    if (text) return { level: 'refuse', text };
    const plan = await newContents(args, path, here);
    if (plan.result) return { level: 'free', found: plan };
    const rule = await writeRule(args.path, plan.old === undefined ? null : changedLines(plan.old, plan.next), here);
    if (rule.card) rule.card.change ??= changedLines('', plan.next); // A new file: show what will be in it.
    return { ...rule, found: { ...rule.found, ...plan } };
  },
  async run(args, here) {
    const { path, exists, bytes, next, result } = here.rule.found;
    const { store, log, clock, run } = here;
    const name = basename(args.path);
    if (result) return { ...result, done: `Could not change ${name}` };
    let copy = '', mine = !exists;
    if (exists) {
      const { bytes: old } = await bytesOf(path, 2 * MB);
      mine = madeAs(log, path) === hash(old); // When the person changed it, it is theirs now.
      copy = ' A copy of the old one is kept for 30 days.';
      writePrivate(store.path('replaced', `${new Date(clock.now()).toISOString().replace(/[:.]/g, '-')}-${randomId(4)}-${basename(path)}`), old);
    } else await mkdir(dirname(path), { recursive: true });
    // Written in place, so an existing file keeps its permissions. A new one must not have appeared in the meantime.
    const how = exists ? constants.O_TRUNC : constants.O_CREAT | constants.O_EXCL;
    await put(path, bytes, { flag: constants.O_WRONLY | how | (constants.O_NOFOLLOW ?? 0) });
    noteMade(log, path, mine && hash(bytes));
    const info = await stat(path);
    if (!args.find) run.read.set(path, { whole: true, exact: stampOf(info), upTo: Infinity });
    else if (run.read.has(path)) run.read.set(path, { ...run.read.get(path), exact: stampOf(info) });
    const where = shortPath(path, await realpath(here.home));
    return { ok: true, did: [[path, { hash: hash(bytes) }]], text: exists ? `Changed ${where}. It now has ${count(next.length)} characters.${copy}` : `Saved ${where} (${count(next.length)} characters).`, done: exists ? `Changed ${name}` : `Wrote ${name}` };
  },
  check: checkFile,
};
