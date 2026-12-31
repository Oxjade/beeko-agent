// Mail, calendar, contacts, files and services with tools of their own.
import { listed, PlainError } from '../checks.js';
import { called } from '../name.js';
import { wrap } from './cloud.js';
import { definitions } from './definitions.js';
import { findServers } from './find.js';
import { Connections, SLOW_MS } from './index.js';
import { aboutMe } from './oauth.js';
import { backPage, backTo, paperOf, tell } from './page.js';
import { set, signedIn, signInsFor } from './setup.js';
import * as calendar from './tools-calendar.js';
import * as contacts from './tools-contacts.js';
import * as mails from './tools-mail.js';
import * as services from './tools-services.js';

/** The services that can be used now, by the names that the person sees. There may be no server around, when only the prompt is printed. */
const namesOf = (connections) => (connections?.all('tools') ?? []).filter((one) => !one.problem).map(({ name }) => name);
/** What a person calls a service that is known by its host: "notion" for notion.com, "linear" for tools.linear.app. */
const wordsOf = (name) => (name.includes('.') ? name.split('.').slice(0, -1).filter((part) => /^[a-z][\w-]{2,}$/i.test(part) && !/^(mcp|api|www|app|apps|tools|server|service|com|org|net)$/i.test(part)) : []);

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'connect', ready: () => true,
  parts: { connections: Connections, signIns: class { constructor(parts, stand) { return signInsFor(parts, stand); } } },
  wrap: (tool, parts) => services.named(wrap(tool, parts), parts), definitions, bodies: [calendar, contacts, mails, services].flatMap(Object.values).filter((item) => item.verb),
  drawers: [
    { name: 'calendar', says: 'appointments, free time, invitations', tools: ['calendar_list', 'calendar_change'], when: ['calendar', 'appointment', 'meeting', 'am i free', 'kalender', 'termin', 'bin ich frei', 'calendario', 'agenda', 'rendez-vous', 'i free', 'lunch', 'dinner', 'invite', 'invitation', 'birthday', 'mittagessen', 'einladung', 'what do i have', 'my day', 'my week', 'reschedule', 'dentist', 'doctor', 'zahnarzt', 'verabredung', 'cita', 'reunión', 'réunion'] },
    { name: 'mail', says: 'read, write and sort mail, find and save people', tools: ['mail_find', 'mail_read', 'mail_write', 'mail_move', 'contacts_find', 'contacts_add'], when: ['contact', 'contacts', 'kontakt', 'kontakte', 'mail', 'mails', 'email', 'emails', 'inbox', 'mailbox', 'newsletter', 'answered', 'write back', 'wrote back', 'write to', 'write him', 'write her', 'reply', 'forward', 'phone number', 'whose number', 'birthday', 'postfach', 'schreib', 'antworte', 'correo', 'correos', 'escribe', 'courriel', 'courrier', 'réponds'] },
    { name: 'services', says: ({ connections }) => `tools of ${listed(namesOf(connections), 8) || 'connected services'}`, tools: ['connection_find', 'connection_use'], when: ({ connections }) => namesOf(connections).flatMap((name) => [name, ...wordsOf(name)]) },
  ],
  // What is connected but closed is said as such. Otherwise Beeko would ask for a connection that is there.
  cannot({ has, parts: { connections } }) {
    const closed = (connections?.all() ?? []).filter(({ problem }) => problem), isClosed = (kind) => closed.some((one) => one.kind === kind), missing = [!has('mail_find') && !isClosed('mail') && 'read or send mail', !has('calendar_list') && !isClosed('calendar') && !has('ask_phone') && 'see a calendar'].filter(Boolean);
    const lent = !has('calendar_list') && !isClosed('calendar') && has('ask_phone') && 'No calendar is connected, but ask_phone borrows some days from the calendar of the person\'s phone. They can connect one in the app under Connections.';
    return { missing, says: [lent, closed.length && `Connected, but closed right now: ${closed.map(({ name, problem }) => `${name} (${problem.replace(/\.$/, '')})`).join(', ')}. Say so when it is about one of them. The person can open it again in the app under Connections.`].filter(Boolean).join('\n- ') };
  },
  secrets: ({ connections }) => connections.secrets(),
  sources: (parts) => [calendar, mails].flatMap((one) => one.sources?.(parts) ?? []),
  actions: {
    getConnections(parts, phone) {
      tell(parts, phone);
      parts.connections.tools(undefined, { ms: SLOW_MS }).catch(() => {}); // A service may have changed a tool since then. Then all phones hear of it.
    },
    /** One mail or one appointment, for the person to read. No AI looks at it. */
    async getThing(parts, phone, { mail, event, file }) {
      const signal = AbortSignal.timeout(file === undefined ? 40_000 : 60_000);
      if (mail && file !== undefined) { const { until: _, ...one } = await mails.fetchFile(parts, mail, file, signal); return void parts.send(phone, { type: 'thing', mail, file, title: one.name, rows: [], files: [one] }); }
      const found = mail ? await mails.showMail(parts, mail, signal) : event ? await calendar.showEvent(parts, event, signal) : null;
      if (found) parts.send(phone, { type: 'thing', ...(mail ? { mail } : { event }), ...found });
    },
    /** The answer to an invitation from the screen that shows it. What is there now comes back, so the phone never shows an answer that was not written. */
    async answerEvent(parts, phone, wanted) {
      const { thing, title } = await calendar.answerEvent(parts, wanted, AbortSignal.timeout(60_000));
      if (title) parts.told(`${{ yes: 'accepted', maybe: 'answered "maybe" to', no: 'declined' }[wanted.says]} the invitation to "${title}"`, phone);
      parts.send(phone, { type: 'thing', event: wanted.event, ...thing });
    },
    /** The servers of a mail address, before the person has to know them. */
    async findServers(parts, phone, { kind, address }) { parts.send(phone, { type: 'servers', kind, address, ...await findServers({ kind, address }, { net: parts.net }) }); },
    async setConnection(parts, phone, wanted) {
      const { url, code, paste } = await set(parts, wanted, phone).catch((error) => { throw ['ENOSPC', 'EDQUOT'].includes(error.code) ? new PlainError(`The disk of ${called(parts.name)} is full, so nothing was changed. Free some space, then try again.`) : error; }) ?? {};
      if (url) { parts.told(`began to sign in at ${new URL(url).hostname}`, phone); return parts.send(phone, { type: 'signIn', url, ...(code && { code }), ...(paste && { paste }) }); }
      tell(parts);
    },
  },
  errors: { setConnection: 'settingsError connection', findServers: 'settingsError connection', getThing: 'settingsError thing', answerEvent: 'settingsError thing' },
  doors: {
    /** The browser comes back here after a sign-in. Whoever opens this without the secret of an open sign-in changes nothing. */
    async 'GET /connected'(parts, request, response) {
      let problem = '';
      try { await signedIn(parts, Object.fromEntries(new URL(request.url, 'http://hub').searchParams)); } catch (error) {
        if (!(error instanceof PlainError)) console.error('Could not finish a sign-in:', error);
        problem = error instanceof PlainError ? error.message : 'That did not work. Start it again in the app.';
      }
      response.writeHead(problem ? 400 : 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(backPage(problem));
    },
    /** Some services look here who wants to sign in. There is no secret in it. */
    'GET /connected/program.json'(parts, request, response) {
      const back = backTo(parts);
      response.writeHead(back ? 200 : 404, { 'content-type': 'application/json' }).end(back ? JSON.stringify({ client_id: paperOf(parts), ...aboutMe(back) }) : '{}');
    },
  },
};
