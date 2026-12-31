// Finds the servers of a mail address, so that nobody has to know them. Only the part behind the @ leaves this server, and only answers over HTTPS or from the name service of this server count.
import { Resolver } from 'node:dns/promises';
import { domainToASCII } from 'node:url';
import { ask, isNear } from './net.js';

const LONGEST = 8000, MOST = 200_000, LIST = 'https://autoconfig.thunderbird.net/v1.1/';
const make = (name, page, before = '') => ({ page, says: `${name} wants an app password.${before} ${before ? 'Then make' : 'Make'} one at ${page}.` });
const MICROSOFT = 'Microsoft accepts no password here. Beeko cannot connect this', itsOwn = (name) => ({ mail: `${name} gives mail only to its own apps. Beeko cannot connect this mailbox.`, calendar: `${name} gives calendars only to its own apps. Beeko cannot connect this calendar.` });
const YAHOO = { imap: 'imap.mail.yahoo.com', smtp: 'smtp.mail.yahoo.com', app: true, dav: 'https://caldav.calendar.yahoo.com' }, asked = (name) => ({ says: `${name} lets other programs in only after you allow it. You do that in your mailbox on the web, in the settings, under POP3 and IMAP.` });
/** Large providers. hosts: their mail addresses. mx: where they take the mail for addresses of other people, like the one of a company. app: they want an app password. keeps: puts a copy among the sent mails by itself.
 *  own: how the servers that receive mail call themselves. dav: where the calendars are. closed: it cannot be connected, and why. port: for sending, 465 when nothing is said. */
export const PROVIDERS = [
  { name: 'Gmail', hosts: /^(gmail|googlemail)\.com$/, mx: /(^|\.)(google|googlemail)\.com$/, imap: 'imap.gmail.com', smtp: 'smtp.gmail.com', keeps: true, app: true, ...make('Google', 'myaccount.google.com/apppasswords', ' Turn on 2-step verification.'), own: { fits: (name) => name === 'mx.google.com' }, closed: { calendar: 'Google accepts no password for calendars. Beeko cannot connect this calendar yet.' } },
  { name: 'iCloud', hosts: /^(icloud|me|mac)\.com$/, mx: /\.mail\.icloud\.com$/, imap: 'imap.mail.me.com', smtp: 'smtp.mail.me.com', port: 587, app: true, page: 'account.apple.com', says: 'Apple wants an app password. Make one at account.apple.com, under Sign-In and Security.', dav: 'https://caldav.icloud.com', own: { fits: (name) => name.endsWith('.icloud.com'), each: true } },
  { name: 'Fastmail', hosts: /^fastmail\.(com|fm)$/, mx: /\.messagingengine\.com$/, imap: 'imap.fastmail.com', smtp: 'smtp.fastmail.com', app: true, ...make('Fastmail', 'app.fastmail.com/settings/security/apps'), dav: 'https://caldav.fastmail.com', own: { fits: (name) => name.endsWith('.messagingengine.com') } },
  { name: 'Microsoft', hosts: /^(outlook|hotmail|live|msn)\.[a-z.]+$/, mx: /\.(protection\.outlook|mx\.microsoft)(\.com)?$/, closed: { mail: `${MICROSOFT} mailbox yet.`, calendar: `${MICROSOFT} calendar yet.` } },
  { name: 'Proton', hosts: /^(proton\.me|protonmail\.(com|ch)|pm\.me)$/, mx: /\.protonmail\.ch$/, closed: itsOwn('Proton') },
  { name: 'Tuta', hosts: /^(tuta\.(io|com)|tutanota\.(com|de)|tutamail\.com|keemail\.me)$/, mx: /(^|\.)(tutanota\.de|tuta\.com)$/, closed: itsOwn('Tuta') },
  { name: 'Yahoo', hosts: /^(yahoo\.(?!co\.jp)[a-z.]{2,6}|ymail\.com|rocketmail\.com)$/, mx: /\.yahoodns\.net$/, ...YAHOO, ...make('Yahoo', 'login.yahoo.com/account/security') },
  { name: 'AOL', hosts: /^aol\.(com|[a-z]{2}|co\.uk)$/, ...YAHOO, imap: 'imap.aol.com', smtp: 'smtp.aol.com', dav: undefined, ...make('AOL', 'login.aol.com/account/security') },
  { name: 'GMX', hosts: /^gmx\.(net|de|at|ch|eu|org|info|biz)$/, imap: 'imap.gmx.net', smtp: 'mail.gmx.net', dav: 'https://caldav.gmx.net', ...asked('GMX') },
  { name: 'GMX', hosts: /^gmx\.(com|us|co\.uk|fr|es|it)$/, imap: 'imap.gmx.com', smtp: 'mail.gmx.com', dav: 'https://caldav.gmx.com', ...asked('GMX') },
  { name: 'WEB.DE', hosts: /^(web|email)\.de$/, imap: 'imap.web.de', smtp: 'smtp.web.de', port: 587, dav: 'https://caldav.web.de', ...asked('WEB.DE') },
  { name: 'Telekom', hosts: /^(t-online|magenta)\.de$/, imap: 'secureimap.t-online.de', smtp: 'securesmtp.t-online.de', page: 'email.t-online.de', says: 'Telekom wants its own password for mail programs. You make it in the settings of your mailbox at email.t-online.de.' },
  { name: 'mailbox.org', hosts: /^mailbox\.org$/, mx: /\.mailbox\.org$/, imap: 'imap.mailbox.org', smtp: 'smtp.mailbox.org', dav: 'https://dav.mailbox.org' },
  { name: 'Posteo', hosts: /^posteo\.[a-z]{2,4}$/, imap: 'posteo.de', smtp: 'posteo.de', dav: 'https://posteo.de:8443' },
  { name: 'freenet', hosts: /^freenet\.de$/, imap: 'mx.freenet.de', smtp: 'mx.freenet.de', port: 587 },
  { name: 'Orange', hosts: /^(orange|wanadoo)\.fr$/, imap: 'imap.orange.fr', smtp: 'smtp.orange.fr' },
  { name: 'Free', hosts: /^free\.fr$/, imap: 'imap.free.fr', smtp: 'smtp.free.fr' },
  { name: 'Laposte', hosts: /^laposte\.net$/, imap: 'imap.laposte.net', smtp: 'smtp.laposte.net' },
  { name: 'Yandex', hosts: /^(yandex\.[a-z.]{2,6}|ya\.ru)$/, mx: /^mx\.yandex\.(net|ru)$/, imap: 'imap.yandex.com', smtp: 'smtp.yandex.com', app: true, page: 'id.yandex.com/security/app-passwords', says: 'Yandex wants an app password. Make one at id.yandex.com/security/app-passwords.' },
  { name: 'Zoho', hosts: /^zohomail\.com$/, imap: 'imap.zoho.com', smtp: 'smtp.zoho.com' },
  { name: 'IONOS', mx: /\.(kundenserver\.de|ionos\.de)$/, imap: 'imap.ionos.de', smtp: 'smtp.ionos.de' },
  { name: 'IONOS', mx: /\.(perfora\.net|1and1\.com|ionos\.com)$/, imap: 'imap.ionos.com', smtp: 'smtp.ionos.com' },
  { name: 'STRATO', mx: /\.rzone\.de$/, imap: 'imap.strato.de', smtp: 'smtp.strato.de' },
  { name: 'OVH', mx: /\.mail\.ovh\.net$/, imap: 'ssl0.ovh.net', smtp: 'ssl0.ovh.net' },
  { name: 'Gandi', mx: /\.mail\.gandi\.net$/, imap: 'mail.gandi.net', smtp: 'mail.gandi.net' },
  { name: 'Hostinger', mx: /\.hostinger\.(com|in)$/, imap: 'imap.hostinger.com', smtp: 'smtp.hostinger.com' },
];
const domainOf = (address) => address.split('@').at(-1).trim().toLowerCase();
export const knownService = (address) => PROVIDERS.find((one) => one.hosts?.test(domainOf(address)) && one.imap);
export const serviceAt = (host) => PROVIDERS.find((one) => one.imap === host);

const isHost = (text) => /^(?=.{4,253}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z][a-z\d-]{0,61}[a-z\d]$/i.test(text ?? ''); // A name, never a number: nobody can look at a number and know whose it is.
/** The part of a paper from a provider that is about one of its servers, the safest way first. @returns {{ place: string, user: string, open: boolean }|null}   open: it takes a password */
export function placeIn(paper, tag, type) {
  const parts = paper.split(`<${tag}`).slice(1).map((part) => part.split(`</${tag}>`)[0]).filter((part) => new RegExp(`^[^>]{0,200}type\\s*=\\s*["']${type}["']`, 'i').test(part)).slice(0, 10);
  const word = (part, name) => part.split(new RegExp(`<${name}\\s*>`, 'i')).slice(1).map((rest) => rest.split('<')[0].trim());
  const all = parts.map((part) => ({ host: word(part, 'hostname')[0], port: Number(word(part, 'port')[0]), way: word(part, 'socketType')[0]?.toUpperCase(), user: word(part, 'username')[0] ?? '', open: word(part, 'authentication').some((how) => /^(password-|plain|secure)/i.test(how)) }))
    .filter(({ host, port, way }) => isHost(host) && port > 0 && port < 65_536 && ['SSL', 'STARTTLS'].includes(way)); // Never a line that is not encrypted.
  const best = all.sort((a, b) => b.open - a.open || (a.way === 'SSL' ? 0 : 1) - (b.way === 'SSL' ? 0 : 1))[0];
  return best ? { place: `${best.host.toLowerCase()}:${best.port}`, user: best.user, open: best.open } : null;
}
const userIn = (words, address) => { const [local] = address.split('@'); return words.replace('%EMAILADDRESS%', address).replace('%EMAILLOCALPART%', local).replace('%EMAILDOMAIN%', domainOf(address)); };

/** @typedef {{ way: 'found'|'closed'|'none', name?: string, says?: string, page?: string, app?: boolean, imap?: string, smtp?: string, user?: string, server?: string }} Found
 *   says: a sentence for the person. page: the address in that sentence, which can be opened. app: it wants an app password. user: only when it is not the address. server: of a calendar */
/** @param {{ kind: 'mail'|'calendar', address: string }} wanted @param {{ net?: any, signal?: AbortSignal }} [more] @returns {Promise<Found>} */
export async function findServers({ kind, address }, { net = {}, signal } = {}) {
  const domain = domainToASCII(domainOf(address)), names = net.dns ?? new Resolver({ timeout: 2500, tries: 2 }), end = AbortSignal.any([AbortSignal.timeout(net.patience ?? LONGEST), ...(signal ? [signal] : [])]);
  if (!isHost(domain)) return { way: 'none' };
  const quiet = (work) => Promise.race([Promise.resolve().then(work).catch(() => null), new Promise((done) => { if (end.aborted) done(null); else end.addEventListener('abort', () => done(null), { once: true }); })]);
  const answer = (one) => {
    const { name, closed, page, says, app } = one, about = { name, ...(says && { says }), ...(page && { page }), ...(app && { app }) };
    if (closed?.[kind]) return { way: 'closed', name, says: closed[kind] };
    return kind === 'calendar' ? one.dav && { way: 'found', ...about, server: one.dav } : { way: 'found', ...about, imap: `${one.imap}:993`, smtp: `${one.smtp}:${one.port ?? 465}` };
  };
  const known = PROVIDERS.find((one) => one.hosts?.test(domain)), told = known && answer(known);
  if (told) return told;
  const srv = async (name) => { const [first] = ((await quiet(() => names.resolveSrv(`${name}.${domain}`))) ?? []).filter((one) => isHost(one.name)).sort((a, b) => a.priority - b.priority || b.weight - a.weight); return first ? `${first.name.toLowerCase()}:${first.port}` : null; };
  /** A name that leads into the home network is only a proposal: a password goes there when the person has looked at it. */
  const isOpen = async (...places) => !(await Promise.all(places.map((place) => isNear(place.split(':')[0], net)))).some(Boolean);
  const at = ((await quiet(() => names.resolveMx(domain))) ?? []).sort((a, b) => a.priority - b.priority).map(({ exchange }) => exchange.toLowerCase().replace(/\.$/, '')), behind = PROVIDERS.find((one) => one.mx && at.some((host) => one.mx.test(host))), there = behind && answer(behind);
  if (there) return there;
  if (kind === 'calendar') { const place = await srv('_caldavs._tcp'); return place && await isOpen(place) ? { way: 'found', server: `https://${place.replace(/:443$/, '')}` } : { way: 'none' }; }

  const [imap, direct, later] = await Promise.all(['_imaps._tcp', '_submissions._tcp', '_submission._tcp'].map(srv)), smtp = direct ?? later;
  const sure = async (found) => ({ way: await isOpen(found.imap, found.smtp) ? 'found' : 'none', ...found });
  if (imap && smtp) return sure({ imap, smtp });
  const paper = async (where) => { const { status, text } = await (net.ask ?? ask)(where, { net, signal: end, most: MOST }); return status === 200 && /<clientConfig/i.test(text) ? text : null; };
  // An open list knows the servers of many providers, also by the servers that take the mail.
  const mail = at[0]?.split('.').slice(-2).join('.'), papers = await Promise.all([`https://autoconfig.${domain}/mail/config-v1.1.xml`, `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`, `${LIST}${domain}`, isHost(mail) && mail !== domain && `${LIST}${mail}`].map((where) => where && quiet(() => paper(where))));
  for (const one of papers.filter(Boolean)) {
    const incoming = placeIn(one, 'incomingServer', 'imap'), outgoing = placeIn(one, 'outgoingServer', 'smtp');
    if (!incoming || !outgoing) continue;
    const back = PROVIDERS.find(({ imap: host }) => host && incoming.place.startsWith(`${host}:`));
    if (back) return answer(back);
    if (!incoming.open) return { way: 'closed', says: 'Your mail provider accepts no password here. Beeko cannot connect this mailbox yet.' };
    const user = userIn(incoming.user, address);
    return sure({ imap: incoming.place, smtp: outgoing.place, ...(user && user !== address && !user.includes('%') && { user }) });
  }
  return { way: 'none' };
}
