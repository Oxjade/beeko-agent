// One mailbox over IMAP and SMTP. It reads, writes drafts, sends and moves. Deleting for good is blocked at the line itself.
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { PlainError } from '../checks.js';
import { guardedLookup, isPublic } from '../web.js';
import { serviceAt } from './find.js';
import { addressesIn, HEADS, HIDDEN, headsIn, isAutomatic, judgesOf, senderIs } from './letter.js';
import { stoppable } from './net.js';
import { readApart, UNREADABLE } from './reader.js';
import { checkWay, sendRaw } from './smtp.js';

/** @typedef {{ address: string, name?: string, user?: string, password?: string, imap: Place, smtp: Place, plain?: boolean }} MailConfig   plain: only for a test server @typedef {{ host: string, port: number }} Place */
/** A mail in a list. arrived: when the server got it. automatic: no person wrote it to this person alone. sender: what the server that received the mail says about who sent it
 *  @typedef {{ id: string, from: string, name: string, to: string[], cc: string[], subject: string, date: Date, arrived: Date, messageId?: string, unread: boolean, answered: boolean, files: boolean, automatic: boolean, sender: 'confirmed'|'failed'|'unknown' }} Brief */
const no = (text, more) => { throw Object.assign(new PlainError(text), more); };
const MOST_LETTERS = 20_000, FIRST_BYTES = 2_000_000, MOST_BYTES = 40_000_000, NEWEST = 300;
const STALE_MS = 30_000, IDLE_MS = 2 * 60_000, BYE_MS = 1500, AFTER_MS = 20_000, DAY = 24 * 60 * 60_000;
const tidy = (text, max = 160) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max);
export const addressIn = (text) => addressesIn(text)[0]?.replace(/\.+$/, '') ?? '';

// Whatever asks for it, now or after an update of the package: these words never go to the mail server. CLOSE deletes what is marked, so it is one of them.
const NEVER = /^((UID )?EXPUNGE|CLOSE|DELETE|RENAME|SETACL|SETMETADATA)$/i;
function noDeleting(client) {
  const { exec } = client;
  client.exec = function (command, attributes, options) {
    if (NEVER.test(command) || (/STORE$/i.test(command) && /\\+Deleted/i.test(JSON.stringify(attributes)))) return Promise.reject(new PlainError('Beeko never deletes mail for good.'));
    return exec.call(this, command, attributes, options);
  };
  return client;
}
/** A server says NO to a sign-in for other reasons too. Then the password is not wrong. */
const BUSY = /too many|simultaneous|temporar|try again|unavailable|in use|\blimit/i;
/** What a list needs. The mail itself stays on the server. */
const HEAD = { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true, headers: HEADS };
const USES = { inbox: 'inbox', drafts: 'drafts', sent: 'sent', archive: 'archive', trash: 'trash', bin: 'trash', spam: 'spam', junk: 'spam' };
/** "invoice december" finds what has both words. "'invoice december'" in double quotes finds them side by side. */
const wordsOf = (text) => [...text.matchAll(/"([^"]+)"|([^\s"]+)/g)].map(([, whole, one]) => tidy(whole ?? one, 100)).filter(Boolean).slice(0, 6);
const everyWord = ([word, ...rest]) => ({ text: word, ...(rest.length && { or: [everyWord(rest)] }) });
/** The numbers of the mails that fit, the oldest first. The package gives false when the server did not answer. */
const search = async (line, wanted) => ((await line.search(wanted, { uid: true })) || no('The mail server could not search for this.')).sort((a, b) => a - b);
/** Files that hang on a mail, from what the server says about its parts. Pictures inside the text are none. */
function filesIn(part, related = false) {
  if (part?.childNodes) return part.childNodes.flatMap((one) => filesIn(one, related || part.type === 'multipart/related'));
  const name = part?.dispositionParameters?.filename ?? part?.parameters?.name;
  if (!part || (part.disposition !== 'attachment' && (related || !name))) return [];
  return [{ name: tidy(name, 100) || 'a file without a name', type: part.type, size: Math.round((part.size ?? 0) * (part.encoding === 'base64' ? 0.73 : 1)) }];
}
/** Without quotes of older mails, and without what nobody sees. */
const ownWords = (text) => text.split('\n').filter((line) => !line.startsWith('>') && !line.startsWith(HIDDEN)).join('\n');

export class Mailbox {
  #line = null; #opening = null; #folders = null; #used = 0; #busy = 0; #rest; #own = null; #over = false;
  /** @param {{ config: MailConfig, near?: boolean, net?: any, token?: () => Promise<string> }} options   near: the person typed an address in the home network. token: for a mailbox with a sign-in instead of a password */
  constructor({ config, near = false, net = {}, token }) { Object.assign(this, { config, near, net, token }); this.service = serviceAt(config.imap?.host); }

  // ---- The line ----

  /** The address that a name stands for, checked once and then used, so that it cannot change in between. */
  async #ip(host) {
    const allowed = this.near ? () => true : this.net.allowed ?? isPublic;
    if (isIP(host)) return allowed(host) ? host : no('That mail server is inside a private network.');
    return new Promise((resolve, reject) => { guardedLookup(allowed, this.net.resolve)(host, {}, (error, address) => (error ? reject(new PlainError(`There is no mail server at ${host}.`)) : resolve(address))); });
  }
  async #connect(tries = 2) {
    const { ImapFlow } = await import('imapflow'); // Loaded only when a mailbox is connected.
    const { imap, address, user = address, password, plain } = this.config, host = await this.#ip(imap.host), secure = !plain && imap.port !== 143;
    const client = noDeleting(new ImapFlow({
      host, port: imap.port, secure, doSTARTTLS: !plain && !secure, tls: { servername: imap.host }, auth: { user, ...(this.token ? { accessToken: await this.token() } : { pass: password }) }, logger: false,
      clientInfo: { name: 'Beeko', version: '', vendor: '', 'support-url': '', os: '' }, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 3 * 60_000, disableAutoIdle: true, maxLiteralSize: MOST_BYTES + 1000,
    }));
    client.on('error', () => {}); // The next call opens a new line.
    try { await client.connect(); } catch (error) {
      client.close();
      const said = `${error.serverResponseCode ?? ''} ${error.responseText ?? ''}`;
      if (error.authenticationFailed && !BUSY.test(said)) {
        if (tries > 1) { await new Promise((resolve) => { setTimeout(resolve, 1000); }); return this.#connect(tries - 1); } // Servers under load refuse good passwords too.
        no(`${this.service?.name ?? imap.host} did not accept this password.${this.service?.app && !this.token ? ' It wants an app password, not your usual one.' : ''}`, { auth: true, host: imap.host });
      }
      if (error.responseText) no(`${imap.host} let nobody in: ${tidy(error.responseText, 200)}`);
      no(/certificate|self.signed/i.test(error.message) ? `The certificate of ${imap.host} is not valid.` : error.tlsFailed ? `${imap.host} offers no encrypted line.` : `${imap.host} did not answer.`, { cause: error });
    }
    if (this.#over) { client.close(); no('This mailbox is no longer connected.'); }
    return this.#line = client;
  }
  /** A line that lay still may be dead without anybody having said so. */
  async #open() {
    if (this.#over) no('This mailbox is no longer connected.');
    const line = this.#line, isAlive = async () => Promise.race([line.noop().then(() => line.usable, () => false), new Promise((resolve) => { setTimeout(resolve, 5000, false).unref(); })]);
    if (line?.usable && !this.#opening && (this.#busy || Date.now() - this.#used < STALE_MS || await isAlive())) return line;
    if (this.#line !== line) return this.#open(); // Somebody else has opened a new one in the meantime.
    return this.#opening ??= (async () => { line?.close(); return this.#connect(); })().finally(() => { this.#opening = null; });
  }
  /** Runs work on the open line, and once more on a new one when that broke. So work has to be safe to run twice. @template T @param {(line: any, again: boolean) => Promise<T>} work @returns {Promise<T>} */
  async #with(work, signal) {
    for (let again = false; ; again = true) {
      const line = await stoppable(this.#open(), signal), stop = () => line.close();
      signal?.addEventListener('abort', stop, { once: true });
      clearTimeout(this.#rest); this.#busy++;
      try { return await work(line, again); } catch (error) {
        signal?.throwIfAborted();
        if (!line.usable && !again) continue;
        if (error instanceof PlainError && line.usable) throw error;
        no(error.responseText ? `${this.config.imap.host} said no: ${tidy(error.responseText, 200)}` : `The line to ${this.config.imap.host} broke.`, { cause: error });
      } finally {
        signal?.removeEventListener('abort', stop);
        this.#used = Date.now(); this.#busy--;
        if (!this.#busy) this.#rest = setTimeout(() => this.#sleep(), IDLE_MS).unref(); // Services count open lines.
      }
    }
  }
  /** Runs work with one folder open. Without change the folder is opened only for reading, so that reading marks nothing as read. */
  async #in(path, work, { change = false, signal } = {}) {
    return this.#with(async (line, again) => {
      const lock = await line.getMailboxLock(path, { readOnly: !change });
      try { return await work(line, line.mailbox, again); } finally { lock.release(); }
    }, signal);
  }
  /** Whether mail can be read here and go out. */
  async check(signal) {
    await this.folders();
    await checkWay(await this.#way(signal));
  }
  async #way(signal) {
    const { config } = this, { smtp, address, user = address, password } = config;
    return { host: await this.#ip(smtp.host), config, signal, key: this.token ? { user, oauth2: { getToken: (renew, done) => { this.token().then((key) => done(null, key), done); }, buildXOAuth2Token: (key) => Buffer.from(`user=${user}\x01auth=Bearer ${key}\x01\x01`).toString('base64') } } : { user, pass: password } };
  }
  /** For a line that hangs: whoever waits on it is told at once, and the next one gets a new one. */
  drop() { clearTimeout(this.#rest); const line = this.#line; this.#line = this.#opening = null; line?.close(); }
  /** For good. What is still at work does not open a new line. */
  async close() { this.#over = true; await this.#sleep(); }
  async #sleep() { clearTimeout(this.#rest); const line = this.#line; this.#line = null; if (line) { await stoppable(line.logout(), AbortSignal.timeout(BYE_MS)).catch(() => {}); line.close(); } }

  // ---- Folders and ids ----

  async folders(fresh = false) {
    if (this.#folders && !fresh) return this.#folders;
    const list = await this.#with((line) => line.list()), of = (use) => list.find((one) => one.specialUse === use)?.path;
    return this.#folders = { all: list.filter((one) => !one.flags.has('\\Noselect') && !one.flags.has('\\NonExistent')).map((one) => ({ path: one.path, name: one.name })), inbox: 'INBOX', drafts: of('\\Drafts'), sent: of('\\Sent'), trash: of('\\Trash'), archive: of('\\Archive') ?? of('\\All'), spam: of('\\Junk') };
  }
  /** Its place on the server, by what it is for, its path or its name. */
  async folder(name = 'inbox') {
    const key = name.trim().toLowerCase(), use = Object.hasOwn(USES, key) ? USES[key] : null;
    for (const fresh of [false, true]) {
      const folders = await this.folders(fresh), found = (use && folders[use]) || (folders.all.find(({ path }) => path.toLowerCase() === key) ?? folders.all.find((one) => one.name.toLowerCase() === key))?.path;
      if (found) return found;
    }
    return no(`There is no folder "${tidy(name, 60)}". The folders are: ${this.#folders.all.slice(0, 40).map(({ path }) => tidy(path, 60)).join(', ')}.`);
  }
  /** The same for a folder that mails go to. sendRule() asks the sent mails whom the person knows, so nothing may be put there. */
  async target(name) {
    const path = await this.folder(name), { sent, drafts } = await this.folders();
    return path === sent || path === drafts ? no('Nothing is moved there. That folder says what the person wrote.') : path;
  }
  /** What the person calls it. */
  async nameOf(path) { const { all, archive, trash } = await this.folders(); return { [archive]: 'Archive', [trash]: 'the trash', INBOX: 'the inbox' }[path] ?? tidy(all.find((one) => one.path === path)?.name ?? path, 60); }
  /** The numbers of these ids, folder by folder. */
  async #places(ids) {
    const places = new Map();
    for (const id of new Set(ids)) {
      const [, uid, validity, path] = /^(\d+)\.(\d+)\.(.+)$/s.exec(id) ?? no('That is not the id of a mail. Take it from mail_find.'), key = `${validity}.${path}`;
      if (!places.has(key)) places.set(key, { validity, path, uids: [] });
      places.get(key).uids.push(Number(uid));
    }
    const { all } = await this.folders();
    for (const { path } of places.values()) if (!all.some((one) => one.path === path)) no('That folder is not there. Look for the mail again.');
    return [...places.values()];
  }
  /** The same as #in, but only when the folder still counts its mails in the same way. */
  #at({ path, validity }, work, how) { return this.#in(path, (line, box, again) => (String(box.uidValidity) === validity ? work(line, box, again) : no('The mail server has renumbered its mails. Look for the mail again.')), how); }

  // ---- Looking ----

  /** @param {{ fits: (name: string) => boolean }} [own] from #judge() @returns {Brief} */
  #brief({ uid, envelope: about = {}, flags, bodyStructure, internalDate, headers }, box, own) {
    const arrived = new Date(internalDate ?? about.date ?? 0), date = about.date && about.date < arrived ? about.date : arrived, from = addressIn(about.from?.[0]?.address), heads = headsIn(headers), all = (some = []) => some.map((one) => addressIn(one.address)).filter(Boolean);
    return {
      id: `${uid}.${box.uidValidity}.${box.path}`, from, name: tidy(about.from?.[0]?.name, 60), to: all(about.to), cc: all(about.cc), subject: tidy(about.subject) || '(no subject)', date, arrived, messageId: about.messageId,
      unread: !flags.has('\\Seen'), answered: flags.has('\\Answered'), files: filesIn(bodyStructure).length > 0, automatic: isAutomatic(heads, from), sender: senderIs(heads, from, own),
    };
  }
  /** newest first. Only the heads of these mails are asked for, however many there are.
   *  @param {{ words?: string, from?: string, since?: Date, unread?: boolean, folder?: string, most?: number }} [what] @returns {Promise<{ total: number, mails: Brief[] }>} */
  async find({ words = '', from, since, unread, folder, most = 20 } = {}, signal) {
    const all = wordsOf(words), wanted = { ...(all.length && everyWord(all)), ...(from && { from: tidy(from, 100) }), ...(since && { since }), ...(unread && { seen: false }) };
    return this.#in(await this.folder(folder), async (line, box) => {
      let newest, total = box.exists;
      if (Object.keys(wanted).length) {
        const found = await search(line, wanted);
        total = found.length; newest = found.slice(-NEWEST);
      } else if (total) newest = (await line.fetchAll(`${Math.max(1, total - NEWEST + 1)}:*`, { uid: true })).map(({ uid }) => uid);
      if (!total) return { total, mails: [] };
      // Numbers say in which order the mails came into this folder. In an archive that is not the order of their dates.
      const dates = newest.length > most ? await line.fetchAll(newest, { uid: true, internalDate: true }, { uid: true }) : newest.map((uid) => ({ uid, internalDate: 0 }));
      const last = dates.sort((a, b) => b.internalDate - a.internalDate || b.uid - a.uid).slice(0, most).map(({ uid }) => uid), own = await this.#judge(line, box), mails = await line.fetchAll(last, HEAD, { uid: true });
      return { total, mails: mails.map((mail) => this.#brief(mail, box, own)).sort((a, b) => b.arrived - a.arrived) };
    }, { signal });
  }
  /** The heads of these mails, in the same order. Only those in the inbox can be confirmed: elsewhere the person may have put them. @param {string[]} ids @returns {Promise<Brief[]>} */
  async heads(ids, signal) {
    const found = new Map();
    for (const place of await this.#places(ids)) for (const mail of await this.#at(place, async (line, box) => {
      const own = await this.#judge(line, box); return (await line.fetchAll(place.uids, HEAD, { uid: true })).map((one) => this.#brief(one, box, own));
    }, { signal })) found.set(mail.id, mail);
    const gone = ids.filter((id) => !found.has(id)).length;
    if (gone) no(ids.length === 1 ? 'That mail is no longer there. Look for it again.' : `${gone} of these mails are no longer there. Look for them again.`);
    return [...new Set(ids)].map((id) => found.get(id));
  }
  async #source(id, most, signal) {
    const [place] = await this.#places([id]);
    return this.#at(place, async (line, box) => {
      const own = await this.#judge(line, box), mail = await line.fetchOne(place.uids[0], { source: { maxLength: most }, size: true, bodyStructure: true, envelope: true, headers: HEADS }, { uid: true }) || no('That mail is no longer there. Look for it again.');
      return { ...mail, sender: senderIs(headsIn(mail.headers), addressIn(mail.envelope?.from?.[0]?.address), own) };
    }, { signal });
  }
  /** One mail as text. A large one is fetched only as far as its text goes. @param {{ files?: boolean, signal?: AbortSignal }} [how] files: also what hangs on it */
  async read(id, { files = false, signal } = {}) {
    /** @type {(source: Buffer) => Promise<import('./reader.js').Read>} */
    const look = (source) => readApart(source, { files, signal }).catch((error) => { if (error.message !== UNREADABLE || files) throw error; return { text: `${UNREADABLE} A mail program can show it.`, files: [], replyTo: envelope?.replyTo?.[0]?.address, messageId: envelope?.messageId }; });
    let { source, size, bodyStructure, envelope, sender } = await this.#source(id, files ? MOST_BYTES : FIRST_BYTES, signal), mail = await look(source);
    if (!mail.text && source.length < size && !files) { ({ source } = await this.#source(id, MOST_BYTES, signal)); mail = await look(source); }
    const isWhole = source.length >= size, { text } = mail, all = (some = []) => some.map((one) => addressIn(one.address)).filter(Boolean);
    const hung = isWhole ? mail.files.map(({ name, bytes, ...file }, index) => ({ ...file, name: tidy(name, 100) || `file ${index + 1}`, ...(bytes && { bytes: Buffer.from(bytes) }) })) : filesIn(bodyStructure);
    return {
      from: addressIn(envelope?.from?.[0]?.address), name: tidy(envelope?.from?.[0]?.name, 60), answerTo: addressIn(mail.replyTo), to: all(envelope?.to), cc: all(envelope?.cc),
      subject: tidy(envelope?.subject) || '(no subject)', date: new Date(envelope?.date ?? 0), messageId: mail.messageId, references: mail.references,
      text: text.slice(0, MOST_LETTERS), more: Math.max(0, text.length - MOST_LETTERS), files: hung, isWhole, invite: mail.invite, sender,
    };
  }
  /** The mails to this address, among the last 50 that may have gone there: when, and what they call it. @returns {Promise<{ at: Date, names: string[] }[]>} */
  async #sentTo(address, signal) {
    const { sent } = await this.folders(), wanted = address.toLowerCase();
    if (!sent) return [];
    // The server looks for a piece of text: anna@example.co is found in anna@example.com. So each hit is compared as a whole.
    return this.#in(sent, async (line) => {
      const found = (await search(line, { or: [{ to: wanted }, { cc: wanted }] })).slice(-50);
      const mails = found.length ? await line.fetchAll(found, { envelope: true, internalDate: true }, { uid: true }) : [];
      return mails.flatMap(({ envelope: { to = [], cc = [] }, internalDate }) => {
        const theirs = [...to, ...cc].filter((one) => addressIn(one.address) === wanted);
        return theirs.length ? [{ at: new Date(internalDate), names: theirs.map(({ name }) => tidy(name, 60)).filter((name) => name && !name.includes('@')) }] : [];
      });
    }, { signal });
  }
  /** Whether the person has written to this address before. */
  async wroteTo(address, signal) { return (await this.#sentTo(address, signal)).length > 0; }
  /** What the person calls it in the mails that they wrote. */
  async namesOf(address, signal) { return [...new Set((await this.#sentTo(address, signal)).flatMap(({ names }) => names))]; }
  /** Whether a mail with this Message-ID lies in the drafts or among the sent ones. @param {'drafts'|'sent'} use */
  async holds(use, messageId, signal) {
    const path = (await this.folders())[use];
    return Boolean(path) && this.#in(path, (line) => this.#has(line, messageId), { signal });
  }
  async #has(line, messageId) { return (await search(line, { header: { 'message-id': messageId } })).length > 0; }

  // ---- Writing ----

  async #compose({ to, cc = [], subject, text, files = [], answers }, messageId) {
    const { default: MailComposer } = await import('nodemailer/lib/mail-composer'), { address, name } = this.config;
    const ids = [answers?.references, answers?.messageId].join(' ').match(/<[^\s<>\p{C}]{1,250}>/gu) ?? [], known = [...new Set(ids)];
    return new MailComposer({
      from: { name: name ?? '', address }, to, cc, subject, text, messageId, disableUrlAccess: true, disableFileAccess: true, // The contents are given as bytes. The package opens no file and no address.
      ...(known.length && { inReplyTo: known.at(-1), references: [known[0], ...known.slice(1).slice(-20)].join(' ') }),
      attachments: files.map(({ name: filename, bytes }) => ({ filename, content: bytes })),
    }).compile().build();
  }
  #newId() { return `<${randomBytes(16).toString('hex')}@${this.config.address.split('@')[1]}>`; }
  /** Puts a mail in a folder, once: when the line broke, it may be there already. */
  async #put(path, raw, flags, messageId, signal) {
    await this.#with(async (line, again) => {
      if (again) { const lock = await line.getMailboxLock(path, { readOnly: true }); try { if (await this.#has(line, messageId)) return; } finally { lock.release(); } }
      await line.append(path, raw, flags);
    }, signal);
  }
  /** @returns {Promise<{ id: string, size: number }>} */
  async draft(mail, signal) {
    const { drafts } = await this.folders(), messageId = this.#newId();
    if (!drafts) no('This mailbox has no folder for drafts.');
    const raw = await this.#compose(mail, messageId);
    await this.#put(drafts, raw, ['\\Draft', '\\Seen'], messageId, signal);
    return { id: messageId, size: raw.length };
  }
  /** Puts a draft of Beeko's own into the trash once the mail itself went out. One that the person has changed since has another size, and stays. */
  async clearDraft({ id: messageId, size }, signal) {
    const { drafts, trash } = await this.folders();
    if (!drafts || !trash) return false;
    const ids = await this.#in(drafts, async (line, box) => {
      const found = await search(line, { header: { 'message-id': messageId } });
      return (found.length ? await line.fetchAll(found, { uid: true, size: true }, { uid: true }) : []).filter((one) => one.size === size).map(({ uid }) => `${uid}.${box.uidValidity}.${drafts}`);
    }, { signal });
    return ids.length > 0 && (await this.move(ids, trash, signal)).moved > 0;
  }
  /** Sends one mail and sees to it that a copy is among the sent ones. @returns {Promise<{ id: string, rejected: string[], kept: boolean }>} An error with maybe: nobody can tell whether the mail went out */
  async send(mail, signal) {
    const { address } = this.config, messageId = this.#newId(), raw = await this.#compose(mail, messageId), { sent: folder } = await stoppable(this.folders(), signal), way = await stoppable(this.#way(signal), signal);
    const after = () => AbortSignal.timeout(this.net.mailPatience ?? AFTER_MS); // The mail can be out, and a mailbox that hangs now must not make it look as if it was not.
    let rejected = [];
    try { ({ rejected = [] } = await sendRaw(way, { from: address, to: [...mail.to, ...(mail.cc ?? [])] }, raw)); } catch (error) {
      if (!error.maybe || !this.service?.keeps || !await this.holds('sent', messageId, after()).catch(() => false)) throw Object.assign(error, { id: messageId });
    }
    // From here on the mail is out. Nothing that fails now may sound as if it was not.
    const kept = Boolean(folder) && await (async () => { if (!this.service?.keeps && !await this.holds('sent', messageId, after())) await this.#put(folder, raw, ['\\Seen'], messageId, after()); return true; })().catch(() => false);
    if (mail.answers?.id) await this.#mark([mail.answers.id], '\\Answered', true, after()).catch(() => {});
    return { id: messageId, rejected, kept };
  }
  async #mark(ids, flag, on, signal) {
    let marked = 0;
    for (const place of await this.#places(ids)) marked += await this.#at(place, async (line) => {
      await (on ? line.messageFlagsAdd(place.uids, [flag], { uid: true }) : line.messageFlagsRemove(place.uids, [flag], { uid: true }));
      return (await line.fetchAll(place.uids, { uid: true, flags: true }, { uid: true })).filter(({ flags }) => flags.has(flag) === on).length;
    }, { change: true, signal });
    return marked;
  }
  /** @returns how many of them are marked so now */
  async mark(ids, read, signal) { return this.#mark(ids, '\\Seen', read, signal); }
  /** Moves mails to another folder. The trash is the most that can happen to a mail. @param {string} to from target()
   *  @returns {Promise<{ moved: number, there: { path: string, uids: number[] }|null, back: { ids: string[], to: string }[]|null }>} there: where to look for them, back: what move() needs to put them back. Both only when the server told it */
  async move(ids, to, signal) {
    const there = [], back = [];
    let moved = 0;
    await this.target(to);
    for (const { uids, ...place } of await this.#places(ids)) {
      if (place.path === to) { moved += uids.length; continue; }
      const left = async (line) => (await search(line, { uid: uids.join(',') })).length;
      let before;
      moved += await this.#at(place, async (line) => {
        const now = await left(line); before ??= now; // The first look counts when the line breaks after the mails have gone.
        if (!line.capabilities.has('MOVE')) no('This mail server cannot move a mail in one step, so Beeko leaves it where it is.');
        const map = now && await line.messageMove(uids, to, { uid: true });
        if (map?.uidMap) { const uids = [...map.uidMap.values()]; there.push(...uids); if (map.uidValidity) back.push({ ids: uids.map((uid) => `${uid}.${map.uidValidity}.${to}`), to: place.path }); }
        return before - await left(line);
      }, { change: true, signal });
    }
    const isKnown = moved > 0 && there.length === moved;
    return { moved, there: isKnown ? { path: to, uids: there } : null, back: isKnown && back.reduce((sum, { ids: some }) => sum + some.length, 0) === moved ? back : null };
  }
  /** How many of them are where move() left them. */
  async count({ path, uids }, signal) { return this.#in(path, async (line) => (await search(line, { uid: uids.join(',') })).length, { signal }); }

  // ---- New mail, without AI ----

  /** How the server that receives the mail for this mailbox calls itself. For a server that nobody knows here, it is the name on top of nearly all mails, taken from far apart, so that nobody can bring it about with some mails of their own. */
  async #judge(line, box) {
    if (this.service?.own) return box.path === 'INBOX' ? this.service.own : undefined;
    if (box.path !== 'INBOX') return undefined;
    if (this.#own && Date.now() - this.#own.at < DAY) return this.#own.is;
    const some = 30, last = Math.min(box.exists, 1000), numbers = [...new Set(Array.from({ length: some }, (_, index) => box.exists - Math.floor((index * last) / some)))].filter((number) => number > 0);
    const heads = last < some ? [] : (await line.fetchAll(numbers.sort((a, b) => a - b).join(','), { uid: true, headers: HEADS })).map((mail) => headsIn(mail.headers)), names = Object.groupBy(heads, (one) => judgesOf(one)[0]?.name || '-');
    const [name, from] = Object.entries(names).sort(([, a], [, b]) => b.length - a.length)[0] ?? [], domains = new Set(from?.map((one) => addressIn(one.find(([own]) => own === 'from')?.[1]).split('@')[1]));
    this.#own = { at: Date.now(), is: name?.includes('.') && from.length >= heads.length * 0.75 && domains.size >= 5 ? { fits: (other) => other === name } : undefined };
    return this.#own.is;
  }
  /** What came into the inbox after a place, the newest 50. Without a place, or when the server has renumbered its mails, it begins from now, so that old mail is not taken for new.
   *  @param {{ validity: string, next: number }} [place] @returns {Promise<{ place: { validity: string, next: number }, mails: Brief[] }>} */
  async since(place, signal) {
    return this.#in('INBOX', async (line, box) => {
      const validity = String(box.uidValidity);
      if (place?.validity !== validity) return { place: { validity, next: Number((await line.status('INBOX', { uidNext: true })).uidNext) || 1 }, mails: [] };
      // Asked by number each time: box.uidNext is what the server said when the folder was opened, and does not grow. "9:*" gives the last mail even when it is number 5.
      const uids = (await line.fetchAll(`${place.next}:*`, { uid: true }, { uid: true })).map(({ uid }) => uid).filter((uid) => uid >= place.next).sort((a, b) => a - b), last = uids.slice(-50);
      if (!last.length) return { place, mails: [] };
      const own = await this.#judge(line, box);
      return { place: { validity, next: uids.at(-1) + 1 }, mails: (await line.fetchAll(last, HEAD, { uid: true })).map((mail) => this.#brief(mail, box, own)) };
    }, { signal });
  }
  /** The first words of a mail, as the person would see them. */
  async glimpse(id, most, signal) {
    const { source } = await this.#source(id, 150_000, signal), { text } = await readApart(source, { signal }).catch((error) => { if (error.message !== UNREADABLE) throw error; return { text: UNREADABLE }; });
    return tidy(ownWords(text), most);
  }
  /** wait: mails of the last week from people the person wrote to before, that ask something and have no answer yet, one for each of them. words: how it begins. doubted: letters of the last day whose sender could not be confirmed.
   *  @returns {Promise<{ wait: (Brief & { words: string })[], doubted: Brief[] }>} */
  async waiting(now, signal) {
    const { mails } = await this.find({ since: new Date(now - 7 * DAY), most: 100 }, signal), own = this.config.address.toLowerCase(), latest = new Map();
    for (const mail of mails) if (!latest.has(mail.from) && mail.from !== own && mail.to.includes(own) && !mail.automatic && mail.sender !== 'failed') latest.set(mail.from, mail);
    const wait = [], doubted = mails.filter((mail) => mail.sender === 'failed' && mail.unread && !mail.automatic && mail.from !== own && now - mail.arrived.getTime() < DAY);
    for (const mail of [...latest.values()].filter(({ answered }) => !answered).slice(0, 20)) {
      const wrote = await this.#sentTo(mail.from, signal);
      if (!wrote.length || wrote.some(({ at }) => at > mail.arrived)) continue;
      const words = await this.glimpse(mail.id, 20_000, signal);
      if (/[?\u061F\uFF1F]/.test(`${mail.subject} ${words}`)) wait.push({ ...mail, words: words.slice(0, 300) });
    }
    return { wait, doubted };
  }
}
