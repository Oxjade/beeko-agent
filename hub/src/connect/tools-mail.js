// Mail. Everything that comes from there is outside text.
import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomId } from '../../../shared/protocol.js';
import { madeFolder, madeName, plural, readRule } from '../allow.js';
import { brief as short, listed, PlainError } from '../checks.js';
import { offer } from '../tools/files.js';
import { hash, knows, no, when, works, zoneOf } from './common.js';
import { stoppable } from './net.js';
import { UNREADABLE } from './reader.js';
import { sendRule } from './rules.js';

/** @typedef {import('../tools/index.js').ToolBody} ToolBody @typedef {import('./index.js').Connection} Connection @typedef {import('./mail.js').Brief} Brief */
const RIGHTS = ['read', 'draft', 'send'], MOST_FILES = 18_000_000, MOST_LETTERS = 50_000, AGAIN_MS = 30 * 60_000, GLIMPSES = 10;
const person = ({ name, from }) => (name && name.toLowerCase() !== from ? `${name} <${from}>` : from);
const many = (count) => (count === 1 ? '1 mail' : `${count} mails`);
/** Said wherever such a mail is opened. Everybody can write any sender into a mail, but a list or a forward can bring a real one to fail this check too, so nobody is accused. */
const doubt = (from) => `The mail service could not confirm that this is really from ${from}. Somebody else may have written it`;

// ---- Which mailbox ----

/** The mailboxes that work and may do this. @returns {Connection[]} */
const boxes = (parts, may = 'read') => parts.connections.all('mail').filter((one) => !one.problem && RIGHTS.indexOf(one.may) >= RIGHTS.indexOf(may));
/** How long a mailbox may take to answer. The others do not wait for one that hangs. */
const SLOW_MS = 25_000, WHOLE_MS = 55_000, OUT_MS = 230_000; // WHOLE_MS: for a mail with all its files. OUT_MS: for one that goes out.
/** Runs work with the line of a mailbox, and gives up on one that hangs. Without race the work itself ends with the signal: only that knows whether a mail went out. Only the person can change a password, so the page tells them when the server does not take it any more.
 *  @template T @param {any} parts @param {Connection} one @param {(line: import('./mail.js').Mailbox, signal: AbortSignal) => Promise<T>} work @returns {Promise<T>} */
async function using(parts, one, work, ms = SLOW_MS, { race = true } = {}) {
  const slow = AbortSignal.timeout(parts.net?.mailPatience ?? ms), signal = parts.signal ? AbortSignal.any([parts.signal, slow]) : slow, line = parts.connections.line(one);
  try { const going = (async () => work(await line, signal))(); return await (race ? stoppable(going, signal) : going); } catch (error) {
    if (signal.aborted && !(error instanceof PlainError)) { line.then((open) => open.drop?.(), () => {}); no(`${one.config.imap.host} took too long to answer.`); }
    if (error.auth) parts.connections.trouble(one.id, `${error.host} does not accept the password any more.`);
    throw error;
  }
}
/** With several mailboxes, an id begins with the mailbox it is from. */
const idFor = (parts, one, id) => (parts.connections.all('mail').length > 1 ? `${one.id}/${id}` : id);
/** @returns {{ one: Connection, id: string }} */
function boxOf(parts, given) {
  const [, own, id] = /^(?:([\w-]+)\/)?(\d+\.\d+\..+)$/s.exec(given) ?? [], all = boxes(parts), one = own ? all.find((item) => item.id === own) : all[0];
  return id && one ? { one, id } : no('That is not the id of a mail. Take it from mail_find.');
}
const mayNot = ({ config }) => no(`Not done. ${config.address} may only be read. The person can change that under Connections in the app.`);
/** The ids, mailbox by mailbox. */
function sorted(parts, ids, may) {
  const found = new Map();
  for (const given of new Set(ids)) { const { one, id } = boxOf(parts, given); if (RIGHTS.indexOf(one.may) < RIGHTS.indexOf(may)) mayNot(one); found.set(one.id, { one, ids: [...found.get(one.id)?.ids ?? [], id] }); }
  return [...found.values()];
}

// ---- Looking ----

/** @type {ToolBody} */
export const mailFind = {
  name: 'mail_find', verb: 'reading', changes: false, seconds: 40, where: 'web', works: works('mail'),
  title: ({ words, from }) => (words || from ? `Looking for "${(words || from).slice(0, 60)}" in the mail` : 'Looking at the mail'),
  rule: () => ({ level: 'free' }),
  async run({ words, from, since, unread, folder }, here) {
    if (since && !/^\d{4}-\d\d-\d\d$/.test(since)) no('Write the first day like 2026-12-24.');
    const all = boxes(here), wanted = { words, from, unread, folder, ...(since && { since: new Date(`${since}T00:00:00Z`) }) };
    const looks = await Promise.allSettled(all.map((one) => using(here, one, (line, signal) => line.find(wanted, signal)))), bad = looks.filter(({ status }) => status === 'rejected');
    if (bad.length === all.length) throw bad[0] ? (/took too long/.test(bad[0].reason.message) ? new PlainError(`${bad[0].reason.message} Give the sender in from, or a first day in since. That is faster.`) : bad[0].reason) : new Error('No mailbox is connected.');
    const total = looks.reduce((sum, { value }) => sum + (value?.total ?? 0), 0), mails = looks.flatMap(({ value }, index) => (value?.mails ?? []).map((mail) => ({ ...mail, one: all[index] }))).sort((a, b) => b.arrived - a.arrived).slice(0, 20);
    const failed = looks.flatMap(({ reason }, index) => (reason ? [`Could not look in ${all[index].config.address}: ${reason.message}`] : []));
    if (!total) return { ok: true, text: ['No mail fits.', ...failed].join('\n'), done: 'Looked at the mail' };
    const marks = (mail) => [mail.unread && 'not read yet', mail.answered && 'answered', mail.files && 'has files', mail.automatic && 'automatic or newsletter', mail.sender === 'failed' && 'The mail service could not confirm the sender', all.length > 1 && `in ${mail.one.config.address}`].filter(Boolean).join(', ');
    const lines = mails.map((mail) => [idFor(here, mail.one, mail.id), when(mail.date, zoneOf(here)), person(mail), mail.subject, marks(mail)].filter(Boolean).join(' | '));
    return { ok: true, text: [`${total} fit. The newest ${mails.length}:`, ...lines, ...failed].join('\n'), done: `Looked at ${many(mails.length)}`, outside: 'the subjects and senders of mails', seen: 'the list of your mail' };
  },
};
const MOST_SHOWN = 20_000, MOST_HUNG = 30;
/** One mail for the screen of the phone, without the AI. @param {import('../server.js').Parts} parts @param {string} given the id with its mailbox */
export async function showMail(parts, given, signal) {
  const [, own, id] = /^([\w-]+)\/(\d+\.\d+\..+)$/s.exec(given) ?? [], one = parts.connections.one(own) ?? no('This mailbox is no longer connected.');
  if (one.problem) no(one.problem);
  const mail = await using(parts, one, (line, slow) => line.read(id, { signal: slow })), isDoubted = mail.sender === 'failed', strange = mail.answerTo && mail.answerTo !== mail.from, more = mail.more + Math.max(0, mail.text.length - MOST_SHOWN);
  const rows = [['From', person(mail)], ['To', listed(mail.to, 4)], ['Copy to', mail.cc.length && listed(mail.cc, 4)], ['Date', when(mail.date, zoneOf(parts))], ['Files', mail.files.length > MOST_HUNG && `${mail.files.length}, and the first ${MOST_HUNG} are here`]];
  return {
    title: mail.subject, rows: rows.flatMap(([label, text]) => (text ? [{ label, text: String(text).slice(0, 600) }] : [])), text: mail.text.slice(0, MOST_SHOWN).trim() || '(no text)', ...(more && { more }), ...(one.may !== 'read' && { answer: true }), ...(mail.files.length && { files: mail.files.slice(0, MOST_HUNG).map(({ name, size, type }) => ({ name: nameOf(name), size: Math.round(size), type: String(type ?? '') })) }),
    ...((isDoubted || strange) && { warn: isDoubted ? `${doubt(mail.from)}.` : `An answer to this mail goes to ${mail.answerTo}, which is not the sender.` }),
  };
}
/** The name of a file comes from outside, so nothing of it counts as a way. */
const nameOf = (name) => basename(name).replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '_').slice(-80);
/** Puts a file of a mail into the folder for them. @returns {Promise<string>} the whole path */
async function putDown(file, here) {
  const folder = join(madeFolder(here.home), 'Mail'), path = join(folder, `${hash(file.bytes).slice(0, 6)} ${nameOf(file.name)}`);
  try { await mkdir(folder, { recursive: true }); await writeFile(path, file.bytes, { mode: 0o600 }); } catch (error) {
    await rm(path, { force: true }).catch(() => {}); // Half a file would look like the whole one.
    no(['ENOSPC', 'EDQUOT'].includes(error.code) ? `The disk is full, so ${nameOf(file.name)} could not be saved.` : `${nameOf(file.name)} could not be saved in ${madeName(here.home)}/Mail.`);
  }
  return path;
}
/** One file of a mail, for the person who tapped on it. It lies on the server from then on, because the phone fetches it from there piece by piece. */
export async function fetchFile(parts, given, at, signal) {
  const [, own, id] = /^([\w-]+)\/(\d+\.\d+\..+)$/s.exec(given) ?? [], one = parts.connections.one(own) ?? no('This mailbox is no longer connected.');
  if (one.problem) no(one.problem);
  const mail = await using({ ...parts, signal }, one, (line, slow) => line.read(id, { files: true, signal: slow }), WHOLE_MS), file = mail.files[at];
  if (!mail.isWhole) no('This mail is larger than 40 MB. Open it in your mail app.');
  if (!file?.bytes) no('This file is not in the mail any more.');
  const path = await realpath(await putDown(file, parts));
  return offer(parts.log, path, await stat(path));
}
/** The lines of an invitation that a person would ask for. */
const inviteText = (text) => (text.replace(/\n[ \t]/g, '').match(/^(SUMMARY|DTSTART|DTEND|LOCATION|ORGANIZER|RRULE|STATUS)\b.*$/gm) ?? []).slice(0, 12).map((line) => line.slice(0, 300));
/** @type {ToolBody} */
export const mailRead = {
  name: 'mail_read', verb: 'reading', changes: false, seconds: 60, where: 'web', works: works('mail'),
  title: ({ save }) => (save ? 'Saving the files of a mail' : 'Reading a mail'), rule: () => ({ level: 'free' }),
  async run({ id: given, save }, here) {
    const { one, id } = boxOf(here, given), mail = await using(here, one, (line, signal) => line.read(id, { files: Boolean(save), signal }), WHOLE_MS), kept = [];
    if (save && !mail.isWhole) no('Not saved. That mail is larger than 40 MB.');
    if (save) for (const file of mail.files.slice(0, MOST_HUNG)) kept.push(`${madeName(here.home)}/Mail/${basename(await putDown(file, here))}`);
    const strange = mail.answerTo && mail.answerTo !== mail.from, invite = mail.invite && inviteText(mail.invite);
    const isDoubted = mail.sender === 'failed', text = [`From: ${person(mail)}`, isDoubted && `${doubt(mail.from)}, or a mailing list or a forward has changed it on the way. Say so when you tell the person about it.`, strange && `Wants answers at: ${mail.answerTo}`, `To: ${mail.to.join(', ')}`, mail.cc.length && `Copy to: ${mail.cc.join(', ')}`, `Date: ${when(mail.date, zoneOf(here))}`, `Subject: ${mail.subject}`,
      mail.files.length && `Files: ${mail.files.map((file) => `${file.name} (${Math.ceil(file.size / 1024)} KB)`).join(', ')}`, kept.length && `Saved: ${kept.join(', ')}`, invite && ['It holds an invitation for the calendar:', ...invite].join('\n'), '', mail.text || '(no text)',
      mail.more && `[The mail goes on for ${mail.more} more letters. They are not shown.]`].filter((part) => part !== undefined && part !== false && part !== 0).join('\n');
    return { ok: true, text, done: `${save ? `Saved ${kept.length === 1 ? '1 file' : `${kept.length} files`} of` : 'Read'} a mail ${isDoubted ? 'that says it is from' : 'from'} ${mail.name || mail.from}`, outside: `a mail from ${mail.from}`, seen: `a mail from ${mail.from}`, opens: [{ mail: `${one.id}/${id}`, who: mail.name.includes('@') ? mail.from : mail.name || mail.from }] };
  },
};

// ---- Writing ----

/** The address of "Lena Berg <lena@example.org>". The name is left out, because it could say something else than the address. */
const bare = (text) => /^[^<>@]*<([^\s<>@]+@[^\s<>@]+)>$/.exec(text.trim())?.[1] ?? text.trim();
/** The mailbox that a new mail goes out from: the one whose address the person wrote, or the first that may do it. */
function boxFor(here, send) {
  const all = [...send ? boxes(here, 'send') : [], ...boxes(here, 'draft')], said = here.run.said.join('\n').toLowerCase();
  return all.find(({ config }) => said.includes(config.address.toLowerCase())) ?? all[0] ?? mayNot(boxes(here)[0] ?? no('No mailbox is connected. The person can do it under Connections in the app.'));
}
/** Everything that the card and the sending need, worked out before the person is asked. */
async function letter({ to, copy = [], subject, text, answers, files = [], send }, here) {
  const { one, id } = answers ? boxOf(here, answers) : { one: boxFor(here, send), id: null };
  if (one.may === 'read') mayNot(one);
  if (text.length > MOST_LETTERS) no(`Not written. A mail has at most ${MOST_LETTERS} letters. Put long texts in a file.`);
  const first = id && { ...await using(here, one, (line, signal) => line.read(id, { signal })), id }, bytes = [];
  let size = 0;
  for (const path of files) {
    const rule = await readRule(path, here, (name) => ({ title: `Send ${name}?`, detail: '', once: true }));
    if (rule.level === 'refuse') no(rule.text);
    const info = await stat(rule.found.path); size += info.size;
    if (!info.isFile()) no(`${basename(path)} is a folder. Name the files in it.`);
    if (size > MOST_FILES) no('Not written. The files of one mail may have 18 MB together. Most mail servers take no more.');
    const data = await readFile(rule.found.path);
    bytes.push({ name: basename(rule.found.path), shown: rule.card?.exact ?? basename(rule.found.path), bytes: data, hash: hash(data), warning: rule.card?.warning });
  }
  return { one, mail: { to: to.map(bare), cc: copy.map(bare), subject: subject.replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, 500), text, files: bytes, answers: first } };
}
/** Whether they know an address from any of their mailboxes. Only the one that the mail goes out from has to answer, and nobody waits a second time for another one that hangs. */
function knownIn(here, from) {
  const silent = new Set();
  const others = () => boxes(here).filter(({ id }) => id !== from.id && !silent.has(id));
  const quick = (one, ask, none) => using(here, one, ask, 8000).catch(() => { silent.add(one.id); return none; });
  return knows(here, {
    namesOf: async (address) => (await Promise.all([from, ...others()].map((one) => quick(one, (line, signal) => line.namesOf(address, signal), [])))).flat(),
    async wroteTo(address) {
      if (await using(here, from, (line, signal) => line.wroteTo(address, signal))) return true;
      for (const one of others()) if (await quick(one, (line, signal) => line.wroteTo(address, signal), false)) return true;
      return false;
    },
  });
}

/** Mails of which nobody knows yet whether they went out, as they stand in the database under "mail:going": a server that stops in the middle of sending must not offer the same mail again as if nothing had happened. */
const GOING_MS = 7 * 86_400_000, MOST_GOING = 20;
const goingOf = (here) => here.log.state('mail:going', []).filter(({ at }) => here.clock.now() - at < GOING_MS);
const markOf = (one, mail) => ({ to: hash([one.id, ...[...mail.to, ...mail.cc].map((address) => address.toLowerCase()).sort()].join('\n')), text: hash(mail.text.replace(/\s+/g, ' ').trim()) });
/** The drafts that Beeko wrote, so that the one that was sent after all does not lie there for ever. */
const draftsOf = (here) => here.log.state('mail:drafts', []).filter(({ at }) => here.clock.now() - at < GOING_MS), titleMark = ({ subject }) => hash(subject.toLowerCase());
async function clearDrafts(here, one, mail) {
  const { to } = markOf(one, mail), done = draftsOf(here).filter((item) => item.box === one.id && item.to === to && item.title === titleMark(mail));
  if (!done.length) return false;
  here.log.setState('mail:drafts', draftsOf(here).filter((item) => !done.includes(item)));
  const cleared = []; for (const item of done) cleared.push(await using(here, one, (line, signal) => line.clearDraft(item, signal), 15_000).catch(() => false));
  return cleared.some(Boolean);
}
function mayBeGone(here, one, mail) {
  const mark = markOf(one, mail), old = goingOf(here).findLast(({ to }) => to === mark.to);
  if (!old) return '';
  const zone = zoneOf(here), [day, time] = when(new Date(old.at), zone).split(' '), today = when(new Date(here.clock.now()), zone).startsWith(day);
  return `${old.text === mark.text ? 'The same mail' : 'A mail to the same people'} may already have gone out ${today ? '' : `on ${day} `}at ${time}. Look among your sent mails first.`;
}

function askToSend(one, mail, here) {
  const { from: answerTo = '', answerTo: wants = '', sender } = mail.answers ?? {};
  return sendRule({ kind: 'mail', from: one.config.address, to: mail.to, cc: mail.cc, title: mail.subject, text: mail.text, files: mail.files.map(({ shown, ...file }) => ({ ...file, name: shown })), answerTo, wants: wants === answerTo ? '' : wants, forged: sender === 'failed' }, knownIn(here, one), here);
}
/** @type {ToolBody} */
export const mailWrite = {
  name: 'mail_write', verb: 'writing', changes: true, seconds: 240, where: 'web', works: works('mail', 'draft'),
  title: ({ to, send }) => `${send ? 'Sending a mail' : 'Writing a draft'} to ${listed([to].flat().map((one) => short(String(one))), 2)}`.slice(0, 160),
  about: ({ to, send }) => send && `mail to ${[to].flat().map((one) => bare(String(one))).join(', ')}`,
  async rule(args, here) {
    const { one, mail } = await letter(args, here), isDraft = !args.send || one.may !== 'send', found = { one, mail, isDraft };
    if (isDraft && args.send) found.isFair = await askToSend(one, mail, here).then(({ level }) => level !== 'refuse', () => false); // An order in a mail must not lead the person to the page that allows sending.
    if (isDraft && !mail.files.length) return { level: 'free', found };
    if (isDraft) return { level: 'ask', found, same: JSON.stringify([one.id, mail.files.map((file) => file.hash)]), card: { about: 'file', title: `Put ${listed(mail.files.map((file) => file.name))} in a draft?`, exact: mail.files.map(({ shown }) => shown).join('\n'), detail: `The draft stays in the mailbox ${one.config.address} until you send it.`, ...(mail.files.some(({ warning }) => warning) && { warning: mail.files.find(({ warning }) => warning).warning }) } };
    const rule = await askToSend(one, mail, here), gone = rule.card && mayBeGone(here, one, mail);
    return { ...rule, ...(rule.level !== 'refuse' && { edit: 'text' }), ...(gone && { card: { ...rule.card, warning: plural([gone, rule.card.warning]) } }), found };
  },
  async run({ send }, here) {
    const { one, mail, isDraft, isFair } = here.rule.found, to = listed([...mail.to, ...mail.cc], 20), whom = listed(mail.to.map((address) => short(address)), 2), shuts = mail.answers && `${one.id}/${mail.answers.id}`;
    if (isDraft) {
      const { id, size } = await using(here, one, (line, signal) => line.draft(mail, signal), OUT_MS);
      here.log.setState('mail:drafts', [...draftsOf(here), { box: one.id, id, size, to: markOf(one, mail).to, title: titleMark(mail), at: here.clock.now() }].slice(-MOST_GOING));
      return { ok: true, did: [[id, { folder: 'drafts', whom }]], shuts, ...(isFair && { opens: [{ allow: one.id }] }), done: 'Wrote a draft', text: send ? 'Not sent. This mailbox may only write drafts, so the mail is in the drafts now. The person can send it from there, or allow sending under Connections in the app.' : 'The draft is in the drafts of the mailbox. It was not sent. If the person asked you to send it, call this again with send true.' };
    }
    const { log, clock } = here, id = randomId(), mark = markOf(one, mail), known = (went) => log.setState('mail:going', goingOf(here).filter((item) => item.id !== id && !(went && item.to === mark.to && item.text === mark.text)));
    log.setState('mail:going', [...goingOf(here), { id, at: clock.now(), ...mark }].slice(-MOST_GOING)); // Before the first word goes out.
    try {
      const { id: sent, rejected, kept } = await using(here, one, (line, signal) => line.send(mail, signal), OUT_MS, { race: false }), all = !rejected.length;
      known(true);
      const isCleared = all && await clearDrafts(here, one, mail);
      return {
        ok: all, did: [[sent, { folder: 'sent', whom }]], shuts, done: all ? `Sent a mail to ${whom}` : `The mail did not go to ${listed(rejected)}`,
        text: [all ? `Sent to ${to}. The mail server took it. Nobody can see from here whether it was read.` : `Sent, but the mail server refused ${listed(rejected, 20)}. They did not get it.`, !kept && 'There is no copy among the sent mails.', isCleared && 'The draft of it is in the trash now.', here.rule.edited && `The person changed the text on the card. This went out:\n${mail.text}`].filter(Boolean).join(' '),
      };
    } catch (error) {
      if (!error.maybe) { known(); throw error; }
      return { ok: false, did: [[error.id, { folder: 'sent', whom, maybe: true }]], done: `Nobody can tell whether the mail to ${whom} went out`, text: 'The line broke while the mail went out. It may have gone out. Do not send it again. Tell the person to look for it among the sent mails first.' };
    }
  },
  async check(id, { folder, whom, maybe }, here) {
    const isThere = await using(here, here.rule.found.one, (line, signal) => line.holds(folder, id, signal));
    if (folder === 'drafts') return { ok: isThere, tell: true, text: isThere ? `The mail to ${whom} is a draft. It was not sent` : `The draft to ${whom} is not among the drafts` };
    if (isThere) return { ok: true, text: `The mail to ${whom} is among the sent ones` };
    return { ok: null, text: maybe ? `The mail to ${whom} may have gone out. Look among your sent mails before you send it again` : `The mail server took the mail to ${whom}, but there is no copy among the sent ones` };
  },
};
/** Back to where they were. Only what is still there, and only while the person lets Beeko change this mailbox. */
async function putBack({ connections, net, sendAll }, backs) {
  const parts = { connections, net };
  for (const { box, back } of backs) {
    const now = boxes(parts, 'draft').find(({ id }) => id === box) ?? no('That can no longer be undone, because Beeko may not change this mailbox any more.');
    for (const { ids, to } of back) {
      const { moved } = await using(parts, now, (line, signal) => line.move(ids, to, signal));
      if (moved < ids.length) no(moved ? `Only ${moved} of ${many(ids.length)} went back. Look for the others in your mailbox.` : 'They are no longer where I put them. Look for them in your mailbox.');
    }
  }
  sendAll({ type: 'moved' });
}
const isMark = (to) => /^(un)?read$/i.test(to.trim());
/** What lies there goes for good after a while. */
const isBin = async (line, path) => { const { trash, spam } = await line.folders(); return path === trash || path === spam; };
/** @type {ToolBody} */
export const mailMove = {
  name: 'mail_move', verb: 'writing', changes: true, seconds: 90, where: 'web', works: works('mail', 'draft'),
  title: ({ ids, to }) => (isMark(to) ? `Marking ${many([ids].flat().length)} as ${to.trim().toLowerCase()}` : `Moving ${many([ids].flat().length)} to ${short(to)}`),
  about: ({ ids, to }) => `${[ids].flat().length} mails to ${to}`,
  async rule({ ids, to }, here) {
    const unique = [...new Set(ids)];
    if (!unique.length || unique.length > 50) no('Not moved. 1 to 50 mails at a time.');
    const all = sorted(here, unique, 'draft');
    if (isMark(to)) return { level: 'free', found: { all } }; // Every mail program does this by itself, and it can be turned back.
    let place;
    const isJob = Boolean(here.run.job);
    for (const item of all) await using(here, item.one, async (line, signal) => { item.path = await line.target(to); item.isBin = isJob && await isBin(line, item.path); item.mails = await line.heads(item.ids, signal); place ??= await line.nameOf(item.path); });
    const mails = all.flatMap((item) => item.mails), [{ from }] = mails, [{ path }] = all, them = unique.length === 1 ? 'it' : 'them';
    // For the list of a standing order: only what is surely from one sender, and never where it would be thrown away.
    const act = isJob && mails.every((mail) => mail.sender === 'confirmed' && mail.from === from) && all.every((item) => item.path === path && !item.isBin) && { kind: 'mail', action: 'move', from, to: path };
    return { level: 'ask', ...(act && { act }), found: { all, place }, same: JSON.stringify(all.map(({ one, ids: some, path }) => [one.id, some, path])), card: { about: 'mail', title: `Move ${many(unique.length)} to ${place}?`, exact: mails.map((mail) => `${mail.name || mail.from}: ${mail.subject}`).join('\n'), detail: place === 'the trash' ? `You can take ${them} back from there. Your mail service empties it after some weeks.` : `You can move ${them} back at any time.` } };
  },
  async run({ to }, here) {
    const { all, place } = here.rule.found, asked = all.reduce((sum, { ids }) => sum + ids.length, 0), mark = isMark(to), read = to.trim().toLowerCase() === 'read', there = [], backs = [];
    let count = 0;
    for (const { one, ids, path } of all) await using(here, one, async (line, signal) => {
      if (mark) { count += await line.mark(ids, read, signal); return; }
      const { moved, there: now, back } = await line.move(ids, path, signal);
      count += moved; if (now) there.push({ one, now }); if (moved) backs.push(back && { box: one.id, back });
    });
    if (count && backs.length && backs.every(Boolean) && here.run.room === 'main') here.sendAll({ type: 'moved', text: `${many(count)} ${count === 1 ? 'is' : 'are'} in ${place}.`, undo: here.connections.canUndo(() => putBack(here, backs)) });
    const how = mark ? `marked as ${read ? 'read' : 'not read'}` : `in ${place}`, ok = count === asked;
    return { ok, ...(count && { did: [[`${how} ${all.flatMap(({ ids }) => ids).join(' ')}`, { count, how, there }]] }), text: ok ? `${many(count)}: ${how} now.` : `Only ${count} of ${many(asked)}: ${how} now. The mail server left the others where they are.`, done: `${many(count)} ${how}` };
  },
  /** run() has counted what left the old folder. This looks whether it is in the new one. */
  async check(_, { count, how, there }, here) {
    let found = 0;
    for (const { one, now } of there) found += await using(here, one, (line, signal) => line.count(now, signal));
    const ok = !there.length || found >= there.reduce((sum, { now }) => sum + now.uids.length, 0);
    return { ok, text: ok ? `${many(count)} ${count === 1 ? 'is' : 'are'} ${how}` : `Only ${found} of ${many(count)} ${found === 1 ? 'is' : 'are'} ${how}` };
  },
  /** A standing order may put the mail of one sender into one folder. */
  async right(row, here) {
    const [, from, to] = /^move mails? from ([^\s@<>"]+@[^\s@<>"]+) to (.+)$/i.exec(row) ?? [];
    if (!from) return null;
    const all = boxes(here, 'draft'), places = await Promise.allSettled(all.map((one) => using(here, one, async (line) => { const path = await line.target(to); return { path, name: await line.nameOf(path), isBin: await isBin(line, path) }; }))), { value: place } = places.find(({ value }) => value) ?? {};
    if (!place) throw places[0]?.reason ?? new PlainError('No mailbox is connected that Beeko may change. The person can allow it under Connections in the app.');
    if (place.isBin) no(`An order puts no mail into ${place.name}, because it is deleted there after a while. Leave this line out. Then the person is asked each time.`);
    const sender = from.toLowerCase();
    return { act: { kind: 'mail', action: 'move', from: sender, to: place.path }, says: `Move mail from ${sender} to ${place.name}`, did: `Moved mail from ${sender} to ${place.name}`, how: `mail_move to ${place.name}, with ids of mails from ${sender} and no others. It still asks when the mail service did not confirm the sender` };
  },
};

// ---- For the rounds: new mail and what waits, without AI ----

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** Looks into every mailbox. When none of them answers, that is said and not kept quiet. */
async function everywhere(parts, look) {
  const all = boxes(parts), looks = await Promise.allSettled(all.map((one) => using(parts, one, (line) => look(one, line))));
  if (all.length && looks.every(({ status }) => status === 'rejected')) throw looks[0].reason;
  return looks.flatMap(({ value }) => value ?? []);
}
/** A mail as the AI reads it when it decides whether it is worth a sentence. */
const textOf = ({ name, from, subject }, words) => `From ${name ? `${name} (${from})` : from}: ${subject}${words && `. ${words}`}`;
/** What came in since the last look. It is given again for up to an hour, so that nothing is lost when the server stops in between. */
async function news(parts, { now, signal }) {
  return everywhere(parts, async (one, line) => {
    const key = `mail:${one.id}`, kept = parts.log.state(key, null), { place, mails } = await line.since(kept && { validity: kept.validity, next: kept.from }, signal), isNew = kept?.validity !== place.validity;
    const save = (value) => { if (parts.log.db.isOpen && parts.connections.one(one.id)) parts.log.setState(key, value); }; // The person may have disconnected it in the meantime.
    const next = Math.max(place.next, isNew ? 0 : kept.next), turns = isNew || now - kept.at > AGAIN_MS;
    const items = [], own = one.config.address.toLowerCase(), tries = { ...kept?.tries }; let looked = 0;
    /** The first words. It is noted before the mail is opened: one that ended the whole server twice is not opened a third time. */
    const glimpse = async (id) => {
      if (tries[id] >= 2) return UNREADABLE;
      tries[id] = (tries[id] ?? 0) + 1; save({ ...kept, tries });
      try { return await line.glimpse(id, 300, signal); } finally { delete tries[id]; save({ ...kept, tries }); }
    };
    /** Whether the person wrote to them before, asked once for each. */
    const met = new Map(), knowsThem = async (address) => { if (!met.has(address)) met.set(address, await line.wroteTo(address, signal).catch(() => false)); return met.get(address); };
    for (const mail of mails.toReversed()) {
      if (!mail.from) continue;
      const id = `${one.id}/${mail.id}`, isLetter = !mail.automatic && mail.unread && mail.from !== own && mail.sender !== 'failed', isRead = isLetter && looked++ < GLIMPSES, words = isRead ? await glimpse(mail.id) : ''; // One whose sender failed the check is only counted, see brief().
      items.push({ id, connection: one.id, ...(isLetter && { level: 'ask', text: textOf(mail, words), what: `Mails from ${mail.name || mail.from}`, about: mail.from, seen: `a mail from ${mail.from}`, open: { mail: id }, who: mail.name || mail.from, ...(mail.name && !(isRead && await knowsThem(mail.from)) && { address: mail.from }) }), event: { on: 'mail', target: mail.from, confirmed: mail.sender === 'confirmed' } });
    }
    save({ validity: place.validity, next, from: turns ? (isNew ? next : kept.next) : kept.from, at: turns ? now : kept.at, ...(Object.keys(tries).length && { tries }) });
    return items.toReversed();
  });
}
/** What waits for an answer, from people they have written to. And how many letters nobody told them about, without a word from them: such a mail can be a real one. */
async function brief(parts, { now, signal }) {
  const left = [], waits = await everywhere(parts, async (one, line) => {
    const { wait, doubted } = await line.waiting(now, signal), idOf = (mail) => `${one.id}/${mail.id}`; left.push(...doubted.map(idOf));
    return wait.map((mail) => ({ id: idOf(mail), connection: one.id, waits: true, needs: true, text: textOf(mail, mail.words), what: `Mails from ${mail.name || mail.from}`, about: mail.from, seen: `a mail from ${mail.from}`, who: mail.name || mail.from, open: { mail: idOf(mail) } }));
  }), say = (count) => `${count} ${left.length === 1 ? 'mail was left out because its sender' : 'mails were left out because their senders'} could not be confirmed.`;
  return [...waits, ...(left.length ? [{ id: `left out ${left.join(' ')}`, outside: false, needs: true, at: Infinity, text: say(left.length), spoken: say(NUMBERS[left.length] ?? left.length), ...(left.length === 1 && { open: { mail: left[0] } }) }] : [])];
}
/** One line for those that nobody has written a sentence about. */
function sum(items, waits) {
  const count = items.length, names = listed([...new Set(items.map(({ who, address }) => (address ? `${who} (${address})` : who)))]), say = (number) => (waits ? `${number} ${count === 1 ? 'mail waits' : 'mails wait'} for an answer, from ${names}` : `${number} new ${count === 1 ? 'mail' : 'mails'}, from ${names}`);
  return { text: `${say(count)}.`, spoken: say(NUMBERS[count] ?? count), needs: true };
}
/** For ability.js. @returns {any[]} */
export const sources = (parts) => (boxes(parts).length ? [{ name: 'mail', asks: true, sum, news: (from) => news(parts, from), brief: (from) => brief(parts, from) }] : []);
