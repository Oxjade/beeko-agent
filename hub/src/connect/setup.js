// What the page "Connections" does: connects with a check first, signs in, and keeps the person's decisions.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fullAddress } from '../../../shared/address.js';
import { randomId } from '../../../shared/protocol.js';
import { PlainError } from '../checks.js';
import { known as services, tested } from './catalogue.js';
import { isAway, no } from './common.js';
import { findServers, knownService, serviceAt } from './find.js';
import { isNear, stoppable } from './net.js';
import { SignIns } from './oauth.js';
import { backTo, byHand, paperOf, tell } from './page.js';

const MOST = 20;
const tidy = (text, max = 60) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max);
const soon = () => AbortSignal.timeout(60_000);
/** "mail.example.org:993" with a usual port. */
const place = (text, port) => { const [, host, own] = /^\s*(?:\w+:\/\/)?([\w.-]+)(?::(\d{1,5}))?\s*$/.exec(text) ?? no('Write the server like mail.example.org.'); return { host, port: Number(own ?? port) }; };
/** A key as people paste it: with the word in front, in quotes, or with the end of the line. It goes into a header, so nothing else may be in it. */
function keyFrom(text = '') {
  const key = text.replace(/^\s*(authorization\s*:\s*)?(bearer\s+)?/i, '').replace(/^["'`\u2018-\u201f]+|["'`\u2018-\u201f\s]+$/g, '');
  return /^[\x21-\x7e]*$/.test(key) ? key : no('This does not look like a key. A key has no spaces and no special letters. Copy it once more.');
}
const written = (place) => `${place.host}:${place.port}`;

// ---- Services that take no password ----

/** What is missing for each of them is one line: app, the id of an app that is registered there, once for everybody. An id is no secret. Until it is there, the sentence says that it does not work yet, except for a person who sends an id of their own.
 *  place.code: the person types a short code there, which needs no address of this server. Otherwise the browser comes back to /connected, and Google wants to know that address beforehand. */
export const SIGN_IN = {
  microsoft: {
    kind: 'mail', fits: /@(outlook|hotmail|live|msn)\.[a-z.]+$/i, app: '', without: 'Microsoft accepts no password here. Beeko cannot connect this mailbox yet.',
    place: { issuer: 'https://login.microsoftonline.com/common/v2.0', code: 'https://login.microsoftonline.com/common/oauth2/v2.0/devicecode', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', scope: 'https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send offline_access' },
    config: (user) => ({ address: user, user, imap: { host: 'outlook.office365.com', port: 993 }, smtp: { host: 'smtp-mail.outlook.com', port: 587 } }),
  },
  google: {
    kind: 'calendar', fits: /@(gmail|googlemail)\.com$|^https:\/\/([\w-]+\.)*google(usercontent)?\.com(\/|$)/i, app: '', without: 'Google accepts no password for calendars. Beeko cannot connect this calendar yet.',
    place: { issuer: 'https://accounts.google.com', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/calendar', more: { access_type: 'offline', prompt: 'consent' } },
    config: (user) => ({ url: `https://apidata.googleusercontent.com/caldav/v2/${encodeURIComponent(user)}/user`, user }),
  },
};
const NEEDS_ADDRESS = 'This needs an address with HTTPS for your server. Set one up, or use a key instead.';
async function signInAt(parts, { place, app, without, config, kind }, name, user, may, { old, phone }, { app: own, password: secret }) {
  const before = old?.auth?.client, client = own ? { issuer: place.issuer, id: own, ...(secret && { secret }) } : app ? { issuer: place.issuer, id: app } : before ?? no(without); // Signing in again needs no ID a second time.
  const id = old?.id ?? randomId(6), keep = { by: phone?.deviceId, entry: { kind, name, may, config: config(user) } };
  return place.code ? parts.signIns.beginCode(id, { place, client, keep }, soon()) : { url: await parts.signIns.begin(id, { place, own: client, back: backTo(parts) ?? no(NEEDS_ADDRESS), keep }, soon()) };
}

// ---- A tried program on this server ----

/** Downloads a program of the catalogue, exactly as it was tried: the lock file has to be the one of the catalogue, it names every package with its checksum, and none of them may run a script. What the program kept from before stays. */
export async function install(parts, one, key) {
  const from = one.folder ?? fileURLToPath(new URL(`../../connections/${one.id}`, import.meta.url));
  if (createHash('sha256').update(readFileSync(join(from, 'package-lock.json'))).digest('hex') !== one.lock) no(`The list of packages of ${one.name} is not the one that was tested. Install Beeko again.`);
  mkdirSync(parts.store.path('connections', one.id, 'data'), { recursive: true, mode: 0o700 });
  const folder = realpathSync(parts.store.path('connections', one.id)), windows = process.platform === 'win32', cache = join(folder, 'cache');
  for (const name of ['node_modules', 'cache']) rmSync(join(folder, name), { recursive: true, force: true });
  for (const name of ['package.json', 'package-lock.json']) copyFileSync(join(from, name), join(folder, name));
  copyFileSync(new URL('../../connections/fence.mjs', import.meta.url), join(folder, 'fence.mjs'));
  const env = { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter), npm_config_cache: cache, npm_config_update_notifier: 'false' }; // The user of the service may have no home folder that can be written.
  await new Promise((resolve, reject) => execFile(windows ? 'npm.cmd' : 'npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], { cwd: folder, env, timeout: 180_000, shell: windows }, (error, _, said) => {
    if (error && error.code !== 'ENOENT') console.error(`Could not download ${one.name}:`, String(said).slice(-600));
    try { if (!error) resolve(); else no(error.code === 'ENOENT' ? 'npm is missing on this server. It comes with Node.js.' : 'The download did not work. Try again.'); } catch (problem) { reject(problem); }
  })).finally(() => rmSync(cache, { recursive: true, force: true }));
  // It may read its own code and write its own folder. It cannot read anything else, start another program, or use the network beyond its hosts. node:sqlite does not keep to that fence, so it is off.
  const { file, env: own = {}, hosts = [] } = one.program, flags = process.allowedNodeEnvironmentFlags;
  return {
    command: process.execPath, cwd: join(folder, 'data'), hosts,
    args: ['--permission', ...(flags.has('--no-experimental-sqlite') ? ['--no-experimental-sqlite'] : []), ...(hosts.length && flags.has('--allow-net') ? ['--allow-net'] : []), '--max-old-space-size=256', `--allow-fs-read=${folder}/*`, `--allow-fs-write=${folder}/data/*`, '--import', join(folder, 'fence.mjs'), join(folder, 'node_modules', file)],
    env: { BEEKO_HOSTS: hosts.join(' '), ...Object.fromEntries(Object.entries(own).map(([name, value]) => [name, value.replace('{data}', join(folder, 'data'))])) }, ...(one.program.key && { keys: { [one.program.key]: key } }),
  };
}

// ---- What the page asks for ----

const WHAT = { mail: 'a mailbox', calendar: 'a calendar', files: 'a folder' };
/** The other phones hear of it, so that a phone in wrong hands cannot do this quietly. did: "connected", "disconnected". @param {{ deviceId: string }} [phone] */
const hear = (parts, phone, did, one) => phone && parts.told(`${did} ${WHAT[one.kind] ?? one.name}`, phone);

/** @param {import('../server.js').Parts} parts @param {any} wanted setConnection @param {import('../server.js').ConnectedPhone} [phone]
 *  @returns {Promise<{ url?: string, code?: string, paste?: boolean }|void>} url: where the person signs in. code: what they type there. paste: the page at the end does not open, and they bring its address back */
export async function set(parts, wanted, phone) {
  if (wanted.kind === 'home' || (wanted.id && parts.services?.has(wanted.id))) return parts.services.set(wanted, phone); // They are kept with the machines.
  if (wanted.back) return signedIn(parts, Object.fromEntries(URL.parse(wanted.back.trim())?.searchParams ?? []));
  const { connections, store } = parts, old = wanted.id && (connections.one(wanted.id) ?? no('That connection is already gone.'));
  if (old) {
    if (wanted.look && old.kind === 'tools') { connections.forget(old.id); await connections.tools(soon(), { only: old.id }); return void (connections.silent.has(old.id) && !connections.one(old.id)?.problem && no(connections.silent.get(old.id))); }
    if (wanted.remove) { await connections.remove(old.id); parts.signIns.end(old.auth).catch(() => {}); if (old.from) rmSync(store.path('connections', old.from), { recursive: true, force: true, maxRetries: 3 }); return hear(parts, phone, 'disconnected', old); }
    if (wanted.accept && old.kind === 'tools') {
      if (connections.accept(old.id, phone?.looked?.get(old.id), wanted.tool)) return hear(parts, phone, 'agreed to the tools of', old);
      const away = phone && !phone.looked; // It came back with a new line, and nobody can say which list it still shows.
      tell(parts);
      return no(away ? 'Your phone was away for a moment. Look at the tools again, then agree.' : `${old.name} changed a tool just now. Look at it again.`);
    }
    if (wanted.tool) { connections.change(old.id, { tools: { ...old.tools, [wanted.tool]: { ...(Object.hasOwn(old.tools ?? {}, wanted.tool) ? old.tools[wanted.tool] : no('That tool is not there.')), off: wanted.on === false } } }); connections.forget(old.id); return wanted.on === false ? undefined : hear(parts, phone, `let ${store.agentName()} use "${old.tools[wanted.tool].title}" at`, old); }
    if (wanted.may) { connections.change(old.id, { may: wanted.may }); return wanted.may === 'read' ? undefined : hear(parts, phone, `changed what ${store.agentName()} may do with`, old); }
  }
  return CONNECT[old?.kind ?? wanted.kind]?.(parts, wanted, { old, phone }) ?? no('Beeko does not know this kind of connection.');
}
/** Tries a connection before it is kept. What was there before stays as it is until the new one has worked. */
async function keep(parts, entry, look, { old, phone }) {
  const { connections } = parts;
  if (!old && connections.all().length >= MOST) no(`There is room for ${MOST} connections.`);
  const line = await connections.make({ id: 'new', ...entry });
  try { await look(line); } catch (error) { throw error.name === 'TimeoutError' ? new PlainError(`${entry.kind === 'tools' ? entry.name : 'The server'} did not answer.`) : error; } finally { await line.close?.(); }
  stillHere(parts, phone?.deviceId);
  const one = await connections.put(entry, old?.id);
  hear(parts, phone, 'connected', one);
  return one;
}
/** It may have been removed while it waited. */
const stillHere = ({ store }, id) => { if (id && !store.device(id)) no('This phone was removed.'); };

const CONNECT = {
  async mail(parts, wanted, how) {
    let { address = '', user, password, imap, smtp, may: wish = 'draft' } = wanted;
    const { old } = how, had = old?.config, { addressIn } = await import('./mail.js'), mail = addressIn(address) || had?.address || no('Enter your whole mail address.'), may = old?.may ?? wish;
    if (SIGN_IN.microsoft.fits.test(mail)) return signInAt(parts, SIGN_IN.microsoft, 'Mail', mail, may, how, wanted);
    const service = imap && smtp ? undefined : knownService(mail), same = had?.address === mail; // What the person typed counts more than the table.
    if (same) { imap ??= written(had.imap); smtp ??= written(had.smtp); user ??= had.user; }
    if (!service && !(imap && smtp)) {
      const found = await findServers({ kind: 'mail', address: mail }, { net: parts.net });
      if (found.way !== 'found') no(found.says ?? 'Beeko does not know the servers of this address. Your mail provider tells you their names.');
      ({ imap, smtp } = found); user ??= found.user;
    }
    const config = { address: mail, user: service ? mail : user?.trim() || mail, imap: service ? { host: service.imap, port: 993 } : place(imap, 993), smtp: service ? { host: service.smtp, port: service.port ?? 465 } : place(smtp, 465), ...(parts.net.plain && { plain: true }) };
    const stays = same && ['imap', 'smtp'].every((name) => written(had[name]) === written(config[name])); // The saved password goes to no other server.
    config.password = (password ?? '').replace(/\s+/g, (sign) => (serviceAt(config.imap.host)?.app ? '' : sign)) || (stays ? had.password : '') || no(serviceAt(config.imap.host)?.app ? 'Enter the app password.' : 'Enter the password.');
    await keep(parts, { kind: 'mail', name: 'Mail', may, near: !service && await isNear(config.imap.host, parts.net), config }, (line) => { const slow = AbortSignal.timeout(parts.net.mailPatience ?? 40_000); return stoppable(line.check(slow), slow); }, how);
  },
  calendar: (parts, wanted, how) => dav(parts, wanted, how, { kind: 'calendar', name: 'Calendar and contacts', may: 'draft', look: (line) => line.places() }),
  files: (parts, wanted, how) => dav(parts, wanted, how, { kind: 'files', name: 'Files', may: 'draft', look: (line) => line.files() }),

  async tools(parts, { address = '', tested: id, app, password: typed }, { old, phone }) {
    let password = keyFrom(typed);
    const from = address ? undefined : id ?? old?.from, known = from && ([...tested, ...services].find((one) => one.id === from) ?? no('That is not on the list.'));
    if (known?.program) old ??= parts.connections.all('tools').find((one) => one.from === known.id); // It has one folder, so it is there once.
    let config, near = false, host;
    if (known?.program) {
      if (known.program.key && !(password ||= old?.config.keys?.[known.program.key])) no('Enter the key.');
      config = await install(parts, known, password);
      stillHere(parts, phone?.deviceId);
    } else {
      const url = URL.parse(known?.url ?? (fullAddress(address) || old?.config.url || no('Enter the address of the service.'))) ?? no('That is not an address. It looks like https://mcp.example.org/mcp.');
      host = url.hostname; near = !known && await isNear(host, parts.net);
      config = { url: url.href, ...(password && !app && { headers: { authorization: `Bearer ${password}` } }), ...(!password && !app && old?.config.headers && old.config.url === url.href && { headers: old.config.headers }) };
    }
    const entry = { kind: 'tools', name: known?.name ?? old?.name ?? tidy(host.replace(/^(mcp|www|api)\./, '')), may: old?.may ?? 'send', near, config, ...(known && { from: known.id }) };
    let one;
    try { one = await keep(parts, entry, (line) => line.tools(soon()), { old, phone }); } catch (error) {
      if (known && error instanceof PlainError && isAway(error)) no(`${known.name} did not answer. Try again later.`); // Its host is a name that nobody knows.
      if (error.constructor.name !== 'SignInNeeded') throw error;
      if (config.headers) no(`${known?.name ?? host} did not accept this key.`);
      const back = backTo(parts) ?? byHand(parts);
      return { ...(!backTo(parts) && { paste: true }), url: await parts.signIns.begin(old?.id ?? randomId(6), {
        server: config.url, challenge: error.challenge, near: near ? host : undefined, back, paper: paperOf(parts), known: old?.auth?.client, ...(app && { own: { id: app, secret: password } }), keep: { by: phone?.deviceId, entry },
      }, soon()) };
    }
    await parts.connections.tools(soon(), { only: one.id }); // They wait until the person has looked at them.
  },
};
/** Where the calendars of a mail address are, for services that say it nowhere else. Every other one is asked at its own name. */
const homeOf = (mail) => { const domain = mail.split('@')[1].toLowerCase(); return `https://${/^(icloud|me|mac)\.com$/.test(domain) ? 'caldav.icloud.com' : /^fastmail\.(com|fm)$/.test(domain) ? 'caldav.fastmail.com' : domain}/`; };
async function dav(parts, wanted, how, { kind, name, may, look }) {
  let { address = '', user } = wanted;
  const { old } = how, had = old?.config, { google } = SIGN_IN, isMail = (text) => /^[^\s@/]+@[^\s@/]+$/.test(text ?? '');
  if (isMail(address)) { user ??= address; address = ''; }
  const where = fullAddress(address) || had?.url || (isMail(user) ? homeOf(user) : no(`Enter the address of the ${kind === 'files' ? 'folder' : 'calendar'}.`)), url = URL.parse(where) ?? no('That is not an address. It looks like https://cloud.example.org.'), allowed = old?.may ?? wanted.may ?? may;
  if (kind === google.kind && (google.fits.test(url.href) || google.fits.test(`@${url.hostname}`))) return signInAt(parts, google, name, user ?? had?.user ?? no('Enter your whole mail address.'), allowed, how, wanted);
  const config = { url: url.href, user: user ?? had?.user, password: wanted.password || (had?.url === url.href ? had.password : '') || no('Enter the password.') };
  await keep(parts, { kind, name, may: allowed, near: await isNear(url.hostname, parts.net), config }, look, how);
}

/** The browser came back. */
export async function signedIn(parts, fields) { if (!fields.state) no('This is not the whole address. Copy all of it, from http to the last letter.'); await parts.signIns.finish(fields, soon()); }

/** Keeps the keys of a sign-in. keep: it was a new sign-in, begun by this phone for this entry. */
export const signInsFor = (parts, stand = {}) => new SignIns({ net: parts.net, clock: parts.clock, ...stand, async save(id, auth, keep) {
  const { connections } = parts;
  if (!keep) return connections.change(id, { auth });
  stillHere(parts, keep.by);
  if (!connections.one(id) && connections.all().length >= MOST) no(`There is room for ${MOST} connections.`);
  const one = await connections.put({ ...keep.entry, auth }, id);
  hear(parts, { deviceId: keep.by }, 'connected', one);
  if (one.kind === 'tools') await connections.tools(soon(), { only: one.id });
  tell(parts);
  return undefined;
} });
