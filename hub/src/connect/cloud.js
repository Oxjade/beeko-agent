// Files in the cloud, such as in a Nextcloud, for the tools that already find, read, write and send files. Their paths begin with cloud:/ and never leave the folder that the person connected.
import { mkdir, readFile as bytesOf, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomId } from '../../../shared/protocol.js';
import { closedPlace } from '../allow.js';
import { listed, PlainError, quoted } from '../checks.js';
import { PACKED, TELLING } from '../lists.js';
import { writePrivate } from '../store.js';
import { changedLines, ending, fileText, isKind, offer, plain, readFile, sizeText } from '../tools/files.js';
import { hash, no } from './common.js';
import { using as on } from './tools-calendar.js';

/** @typedef {import('../tools/index.js').Tool} Tool */
/** @typedef {import('./dav.js').File} File */
const MB = 1024 ** 2, MOST = { send: 50 * MB, text: 2 * MB, letters: 200_000, ms: 20_000, folders: 1500, levels: 8, shown: 30 }, DAY = 86_400_000;
/** Read whole or not at all, because their text stands anywhere in them. */
const OFFICE = /^(pdf|docx?|odt|rtf)$/;
const OUT = 'That is outside the connected folder.', AWAY = 'No folder in a cloud is connected. The person can do that under Connections in the app.';
const fold = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), count = (number) => number.toLocaleString('en-US');

/** @returns {import('./index.js').Connection|undefined} */
const place = ({ connections }) => connections?.all('files').find((one) => !one.problem);
const hostOf = (one) => new URL(one.config.url).host;
const isCloud = ({ machine, path, folder }) => !machine && /^cloud:/i.test(path ?? folder ?? '');
/** The steps below the connected folder, as one path. */
function pathIn(text) {
  const steps = text.replace(/^cloud:/i, '').split('/').filter((step) => step && step !== '.');
  if (steps.some((step) => step === '..' || /[\\\p{Cc}]/u.test(step))) no(OUT);
  if (closedPlace(join('/cloud', ...steps), { home: '/cloud', folder: '/nowhere', system: 'linux' })) no('Not allowed. Beeko does not open keys and hidden files in the cloud. Nobody can change that from the chat, so do not try another way.');
  return steps.join('/');
}
const shown = (path) => `cloud:/${plain(path)}`, above = (path) => path.split('/').slice(0, -1).join('/');
/** Works with the connected folder. */
const using = (here, work) => { const one = place(here) ?? no(AWAY); return on(here.connections, one, (line) => work(line, one)); };
/** The file with its real path, because a letter with a sign on it can be written in two ways. loose: small and big letters are the same, when that fits only one. @returns {Promise<{ path: string, info: File }|null>} */
async function look(line, path, signal, loose = false) {
  const info = await line.info(path, signal);
  if (info || !path) return info && { path, info };
  const folder = await look(line, above(path), signal, loose), name = basename(path);
  if (!folder?.info.folder) return null;
  const all = await line.files(folder.path, signal);
  const same = all.filter((one) => one.name.normalize('NFC') === name.normalize('NFC')), near = same.length || !loose ? same : all.filter((one) => fold(one.name) === fold(name));
  return near.length === 1 ? { path: [folder.path, near[0].name].filter(Boolean).join('/'), info: near[0] } : null;
}
/** Loads it into Beeko's own folder, where things stay for 7 days. Reading on, or sending what was just read, does not load it again. @returns {Promise<string>} */
async function load(line, one, { path, info }, size, here) {
  const folder = here.store.path('outputs', `cloud-${hash([one.id, path, info.etag, info.size, info.changed, size].join('\0')).slice(0, 24)}`), name = info.name.replace(/[<>:"|?*\p{C}]/gu, '_').slice(-120), file = join(folder, name);
  if ((await stat(file).catch(() => null))?.size !== size) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const part = join(folder, `.part-${randomId(6)}`);
    try { await line.download(path, part, { size, etag: info.etag }, here.signal); await rename(part, file); } finally { await rm(part, { force: true }); }
  }
  return realpath(file);
}

// ---- The four tools ----

/** The rule for reading and sending. Whoever connected a folder has allowed reading in it. Only a name that tells of a password asks. */
const openRule = (says) => ({ path: text }, here) => using(here, async (line, one) => {
  const path = pathIn(text), file = await look(line, path, here.signal, true) ?? no('There is no such file in the cloud. Look for it with find_files and folder cloud:/');
  if (file.info.folder) no('That is a folder. Use find_files to see what is in it.');
  pathIn(file.path);
  if (!TELLING.test(file.path)) return { level: 'free', found: file };
  return { level: 'ask', found: file, same: `${file.path}\0${file.info.etag}`, card: { about: 'file', title: says(quoted(file.info.name), here), exact: shown(file.path), detail: `At ${hostOf(one)}.`, warning: 'Its name says that it may hold a password or a key.' } };
});

const find = {
  seconds: 60, says: (host) => `The person's files at ${host} are in the folder cloud:/`,
  title: ({ words }) => (words ? `Looking for ${quoted(words)} in the cloud` : 'Looking for files in the cloud'),
  rule({ folder }) { return { level: 'free', found: { path: pathIn(folder) } }; },
  run: ({ words = '', type = 'any', days, sort }, here) => using(here, async (line) => {
    const { several } = await import('./dav.js'), { path: top } = here.rule.found, { signal, clock } = here, end = clock.now() + MOST.ms, wanted = fold(words).split(/\s+/).filter(Boolean), since = days > 0 ? clock.now() - days * DAY : 0, found = [], closed = [];
    const fits = ({ name, folder }) => (type === 'any' || (folder ? type === 'folder' : type !== 'folder' && isKind(name, type))) && wanted.every((word) => fold(name).includes(word));
    let level = [top], looked = 0, stopped = '', deeper = false;
    // One level after the other, so that the folders near the top were seen when it has to stop.
    for (let depth = 1; level.length && !stopped; depth++) {
      if (depth > MOST.levels) { deeper = true; break; }
      const next = [];
      await several(level, 6, async (folder) => {
        if (clock.now() > end) stopped = `${MOST.ms / 1000} seconds`; else if (looked >= MOST.folders) stopped = `${count(MOST.folders)} folders`;
        if (stopped) return;
        looked++;
        let all;
        try { all = await line.files(folder, signal); } catch (error) { if (signal.aborted || error.auth || folder === top) throw error.status === 404 ? new PlainError('There is no such folder in the cloud.') : error; closed.push(folder); return; }
        for (const file of all) {
          const path = [folder, file.name].filter(Boolean).join('/');
          try { pathIn(path); } catch { continue; }
          if (file.folder) next.push(path);
          if (fits(file) && file.changed >= since) found.push({ ...file, path });
        }
      });
      level = next;
      if (!words && type === 'any' && !days && !sort) break; // The question was only what is in this folder.
    }
    found.sort((a, b) => (sort === 'biggest' ? b.size - a.size : b.changed - a.changed));
    const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: here.store.options().zone }), kind = type === 'any' ? 'files' : type === 'folder' ? 'folders' : `${type} files`, about = `${found.length === 1 ? kind.slice(0, -1) : kind}${words && ` for "${words}"`} in ${shown(top)}`;
    const text = [
      found.length > MOST.shown ? `Found ${count(found.length)} ${about}. These are the ${MOST.shown} ${sort === 'biggest' ? 'biggest' : 'newest'}.` : found.length ? `Found ${found.length} ${about}, ${sort ?? 'newest'} first.` : `Found no ${about}.`,
      stopped && `Stopped after ${stopped}. Name a folder to search deeper.`, deeper && `Folders more than ${MOST.levels} levels down were not searched.`, closed.length && `Could not look in ${listed(closed.map(shown))}.`,
      ...found.slice(0, MOST.shown).map((file) => `${shown(file.path)} | ${file.folder ? 'folder' : sizeText(file.size)}${file.changed ? ` | ${day.format(file.changed)}` : ''}`),
    ].filter(Boolean).join('\n');
    return { ok: true, text, done: words ? `Looked for ${quoted(words)} in the cloud` : 'Looked for files in the cloud', ...((found.length || closed.length) && { outside: `file names in ${shown(top)}`, seen: '' }) };
  }),
};

const read = {
  seconds: 180, says: (host) => `Paths that start with cloud:/ are the person's files at ${host}.`, title: ({ path }) => `Reading ${plain(basename(path))} from the cloud`,
  rule: openRule((name, here) => `Let ${here.store.agentName()} read ${name}?`),
  run: (args, here) => using(here, async (line, one) => {
    const { found } = here.rule, { path, info } = found, office = OFFICE.test(ending(info.name)), key = `cloud:/${path}`, name = plain(info.name);
    if (office && info.size > MOST.send) return { ok: false, text: `Not read. ${name} is ${sizeText(info.size)}, and the limit is 50 MB.`, done: `Could not read ${name}` };
    const file = await load(line, one, found, Math.min(info.size, office ? MOST.send : MOST.text + 1), here), result = await readFile.run({ ...args, path: shown(path) }, { ...here, rule: { found: { path: file } } });
    const seen = here.run.read.get(file); if (seen) here.run.read.set(key, { ...seen, exact: seen.exact && info.etag });
    return { ...result, ...(result.done && { done: `${result.done} from the cloud` }) };
  }),
};

const send = {
  seconds: 180, says: read.says, title: ({ path }) => `Sending ${plain(basename(path))} from the cloud`,
  rule: openRule((name) => `Send ${name} to your phone?`),
  run: (args, here) => using(here, async (line, one) => {
    const { found } = here.rule, name = plain(found.info.name), { size } = found.info;
    if (size > MOST.send) return { ok: false, text: `Not sent. ${name} is ${sizeText(size)}, and the limit is 50 MB.`, done: `Could not send ${name}` };
    const file = await load(line, one, found, size, here);
    return { ok: true, text: `Sent ${name} (${sizeText(size)}) to the phone.`, done: `Sent ${name}`, files: [offer(here.log, file, await stat(file))] };
  }),
};

/** What would stand in the file. @returns {Promise<{ old?: string, next: string, bytes: Buffer, was?: Buffer } | { result: import('../tools/index.js').Result }>} */
async function contents({ text, find: passage }, { path, info }, line, one, here) {
  const stop = (reason) => no(`Not saved. ${reason}`), mark = /\[hidden\]|characters left out \.\.\.\]/.exec(text)?.[0];
  if (text.length > MOST.letters) stop('That is over 200,000 characters. Split it into several files.');
  if (text.includes('\0')) stop('Beeko can only write text.');
  if (PACKED.test(ending(path))) stop('Beeko can only write plain text files, such as .txt, .md or .csv.');
  if (!info) {
    if (passage) stop('There is no such file.');
    if (mark) stop(`"${mark}" stands for text you did not see. Write the real text, or leave it out.`);
    return { next: text, bytes: Buffer.from(text) };
  }
  if (info.size > MOST.text) stop('That file is too large to change.');
  if (!info.etag) stop('This cloud does not say whether somebody else changed the file, so Beeko does not touch it.');
  const seen = here.run.read.get(`cloud:/${path}`);
  if (!seen) stop('Read the file first.');
  const at = await load(line, one, { path, info }, info.size, here), file = await fileText(at, here), was = await bytesOf(at), start = was.subarray(0, was.indexOf('\uFEFF') ? 0 : 3); // Some programs put a mark in front of the text.
  if (!file.exact) stop('That is not a plain text file in UTF-8, and changing it could damage it.');
  const old = file.text, windows = old.includes('\r\n') && !/(^|[^\r])\n/.test(old), fit = (value) => (windows ? value.replace(/\r?\n/g, '\r\n') : value);
  if (mark && !old.includes(mark)) stop(`"${mark}" stands for text you did not see. Use find to change one passage around it.`);
  let next = fit(text);
  if (passage) {
    const from = old.indexOf(fit(passage));
    if (from < 0) stop('That passage is not in the file. Read it again and copy the passage letter for letter.');
    if (old.indexOf(fit(passage), from + 1) >= 0) stop('That passage is there more than once. Include more of the text around it.');
    next = old.slice(0, from) + next + old.slice(from + fit(passage).length);
  } else if (old && !(seen.whole && seen.exact === info.etag)) stop('You have seen only part of this file, or not how it is now, so the rest would be lost. Use find to change one passage.');
  if (next === old) stop('The file already says exactly that.');
  return { old, next, was, bytes: Buffer.concat([start, Buffer.from(next)]) };
}
/** A new file in this folder, for the list of a standing order. */
const filesAct = (folder) => ({ kind: 'files', folder: `cloud:/${folder.normalize('NFC')}` });
const write = {
  seconds: 120, says: read.says, title: ({ path }) => `Writing ${plain(basename(path))} in the cloud`,
  rule: (args, here) => using(here, async (line, one) => {
    const host = hostOf(one);
    if (one.may === 'read') return { level: 'refuse', text: `Not saved. Beeko may only read the files at ${host}. The person can allow it to change them under Connections in the app.` };
    const wanted = pathIn(args.path); if (!wanted) no('Name a file in the folder.');
    const there = await look(line, wanted, here.signal), { path, info } = there ?? { path: wanted };
    if (info?.folder) no('That is a folder. Name a file in it.');
    if (!info && !(await line.info(above(path), here.signal))?.folder) no('Not saved. That folder does not exist in the cloud. Use one that is there.');
    const plan = await contents(args, { path, info }, line, one, here), name = plain(basename(path));
    return {
      level: 'ask', found: { path, info, ...plan }, same: [path, info?.etag, hash(plan.bytes)].join('\0'), ...(!info && { act: filesAct(above(path)) }),
      card: {
        about: 'file', title: `${info ? 'Change' : 'Create'} ${name} at ${host}?`, exact: shown(path), change: changedLines(plan.old ?? '', plan.next),
        detail: info ? `${args.find ? 'The rest of the file stays as it is.' : 'There is such a file already, and this takes its place.'} A copy of the old one is kept on your server for 30 days.` : 'A new file.',
      },
    };
  }),
  run: (args, here) => using(here, async (line, one) => {
    const { path, info, was, next, bytes } = here.rule.found, name = plain(basename(path)), mark = hash(bytes);
    if (info) writePrivate(here.store.path('replaced', `${new Date(here.clock.now()).toISOString().replace(/[:.]/g, '-')}-${randomId(4)}-${basename(path).replace(/[<>:"|?*\p{C}]/gu, '_').slice(-120)}`), was);
    try { await line.upload(path, bytes, info?.etag, here.signal); } catch (error) {
      if (!error.changed) throw error;
      return { ok: false, text: `Not saved. ${info ? 'Somebody changed the file in the meantime. Read it again and look whether this still fits.' : 'Somebody made a file with this name in the meantime. Read it first.'}`, done: `Did not save ${name}` };
    }
    const now = await line.info(path, here.signal) ?? no('The cloud took the file, but it is not there. Look with find_files.');
    here.run.read.set(`cloud:/${path}`, args.find ? { ...here.run.read.get(`cloud:/${path}`), exact: now.etag } : { whole: true, upTo: Infinity, exact: now.etag });
    return { ok: true, did: [[`cloud:/${path}`, { hash: mark, size: bytes.length }]], text: `${info ? 'Changed' : 'Saved'} ${shown(path)} at ${hostOf(one)}. It has ${count(next.length)} characters.${info ? ' A copy of the old one is kept for 30 days.' : ''}`, done: `${info ? 'Changed' : 'Saved'} ${name} in the cloud` };
  }),
  /** Whether the file is as this run left it. */
  check: (about, { hash: wanted, size }, here) => using(here, async (line, one) => {
    const path = pathIn(about), info = await line.info(path, here.signal), name = plain(basename(path)).slice(0, 80);
    if (!info) return { ok: false, text: `${name} is not in the cloud` };
    const { bytes } = info.size === size ? await line.read(path, here.signal) : {};
    return bytes && hash(bytes) === wanted ? { ok: true, text: `${name} is in the cloud, ${sizeText(size)}` } : { ok: null, text: `${name} is in the cloud, but it is no longer what I wrote` };
  }),
  /** A standing order may make new files in one folder, as on this server. */
  async right(row, here) {
    const [, text] = /^files (?:in )?(cloud:.*)$/i.exec(row) ?? [];
    return !text ? null : using(here, async (line, one) => {
      const folder = await look(line, pathIn(text), here.signal);
      if (!folder?.info.folder) no('There is no such folder in the cloud. Use one that is there.');
      if (one.may === 'read') no(`Beeko may only read the files at ${hostOf(one)}. The person can allow it to change them under Connections in the app.`);
      return { act: filesAct(folder.path), says: `Make new files in ${shown(folder.path)}`, did: 'Made a new file in the cloud', how: `write_file with a new name in ${shown(folder.path)}` };
    });
  },
};

const OWN = { find_files: find, read_file: read, send_file: send, write_file: write };
/** Gives the file tools a second place. Everything without cloud:/, and everything for another machine, goes on as it was. @param {Tool} tool @param {import('../server.js').Parts} parts @returns {Tool} */
export function wrap(tool, parts) {
  const own = Object.hasOwn(OWN, tool.name) && OWN[tool.name];
  if (!own) return tool;
  const one = place(parts), refused = { level: 'refuse', text: AWAY };
  return {
    ...tool, ...(one && { description: `${tool.description} ${own.says(hostOf(one))}`, seconds: Math.max(tool.seconds, own.seconds) }),
    title: (args) => (isCloud(args) ? own.title(args) : tool.title(args)),
    rule: (args, here) => (!isCloud(args) ? tool.rule(args, here) : place(here) ? own.rule(args, here) : refused),
    run: (args, here) => (isCloud(args) ? own.run(args, here) : tool.run(args, one ? { ...here, signal: AbortSignal.any([here.signal, AbortSignal.timeout(tool.seconds * 1000)]) } : here)), // The longer time is only for the cloud.
    ...(own.right && { right: own.right }),
    ...(tool.check && { check: (about, wanted, here) => (own.check && /^cloud:/.test(about) ? own.check(about, wanted, here) : tool.check(about, wanted, here)) }),
  };
}
