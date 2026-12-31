// A small server for tests, laid out like a Nextcloud: calendars, a list of tasks, contacts and a folder with files.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const HOME = '/remote.php/dav/';
const esc = (text) => String(text).replace(/[<>&]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const mark = (value) => `"${createHash('sha1').update(value).digest('hex').slice(0, 16)}"`;
/** One line of a calendar file, folded lines joined. */
const line = (text, name) => new RegExp(`^${name}[^:\\n]*:(.*)$`, 'm').exec(text.replace(/\r?\n[ \t]/g, '').replaceAll('\r', ''))?.[1];
const digits = (text) => (text ?? '').replace(/\D/g, '').padEnd(14, '0');

/** Starts it. events: address to calendar file, all that is in it, and a test may change it like somebody else would. contacts: the same for people. files: path to its bytes, or { size } for a large one that is not there.
 *  sent: the letters that the calendar service wrote to people. asked: every request. broken: addresses that answer with an error. before: called ahead of every request.
 *  @param {{ user: string, password: string, port?: number, mail?: string, zone?: string, invites?: boolean, shared?: boolean|'write', open?: 'mark'|'list'|'link', contacts?: string[], files?: Record<string, any>, moved?: string }} options
 *  invites: false when it writes to nobody. shared: with a calendar of Lena that can only be read, or changed too with 'write'. open: how the server says that others can see the person's own calendar. moved: where it sends everybody who looks for the calendars */
export async function dav({ user, password, port = 0, mail = `${user}@example.org`, zone = 'Europe/Berlin', invites = true, shared = false, open, contacts = [], files = {}, moved }) {
  const calendars = `${HOME}calendars/${user}/`, books = `${HOME}addressbooks/users/${user}/contacts/`, folder = `${HOME}files/${user}/`, person = `${HOME}principals/users/${user}/`;
  const stand = {
    user, password, calendar: `${calendars}personal/`, events: new Map(), files: new Map(Object.entries(files).map(([path, value]) => [path, typeof value === 'string' ? Buffer.from(value) : value])), folders: new Set(['']), contacts: new Map(contacts.map((text, i) => [`${books}${i}.vcf`, text])),
    sent: [], asked: [], broken: new Set(), before: null, by: '',
  };
  for (const path of stand.files.keys()) path.split('/').slice(0, -1).reduce((above, step) => { const at = above ? `${above}/${step}` : step; stand.folders.add(at); return at; }, '');
  const places = [
    { address: stand.calendar, name: 'Personal', kinds: ['VEVENT'], write: true, open }, { address: `${calendars}tasks/`, name: 'Tasks', kinds: ['VTODO'], write: true },
    ...(shared ? [{ address: `${calendars}lena_shared_by_lena/`, name: 'Lena', kinds: ['VEVENT'], write: shared === 'write', shared: true }] : []),
  ];
  const inside = (address) => [...stand.events].filter(([at]) => at.startsWith(address)), cards = () => [...stand.contacts];
  /** Writes to the others, as a calendar service does by itself. */
  const letters = (text, method) => {
    const host = text && line(text, 'ORGANIZER')?.replace(/^mailto:/i, '').toLowerCase();
    if (invites && host && host !== mail && method === 'REQUEST') { stand.sent.push({ to: host, method: 'REPLY', title: line(text, 'SUMMARY') }); return text; } // An answer goes to the one who invited.
    if (!invites || !text || line(text, 'ORGANIZER')?.toLowerCase() !== `mailto:${mail}`) return text;
    const status = 'SCHEDULE-STATUS=1.1';
    return text.replace(/\r?\n[ \t]/g, '').replace(/^ATTENDEE([^:\n]*):mailto:(.+)$/gim, (all, more, to) => { if (to.trim().toLowerCase() === mail) return all; stand.sent.push({ to: to.trim(), method, title: line(text, 'SUMMARY') }); return `ATTENDEE;${status}${more.replace(/;SCHEDULE-STATUS=[^;:]*/i, '')}:mailto:${to}`; });
  };
  /** One entry of an answer: what is there, and the names of what is not. */
  const item = (address, props) => `<d:response><d:href>${esc(address)}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat><d:propstat><d:prop><d:quota/><cs:updated-by/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response>`;
  const owner = `<d:current-user-principal><d:href>${person}</d:href></d:current-user-principal>`, isFolder = '<d:collection/>', right = (name) => `<d:privilege><d:${name}/></d:privilege>`;
  const seen = { list: '<oc:invite><oc:user><d:href>principal:principals/users/lena</d:href><oc:access><oc:read/></oc:access></oc:user></oc:invite>', link: `<cs:publish-url><d:href>${HOME}public-calendars/x1</d:href></cs:publish-url>` };
  const placeItem = ({ address, name, kinds, write, shared: theirs, open: how }) => item(address, `${owner}<d:resourcetype>${isFolder}<c:calendar/>${theirs ? '<cs:shared/>' : ''}${how === 'mark' ? '<cs:shared-owner/>' : ''}</d:resourcetype>${seen[how] ?? '<oc:invite/>'}<d:displayname>${name}</d:displayname><c:supported-calendar-component-set>${kinds.map((kind) => `<c:comp name="${kind}"/>`).join('')}</c:supported-calendar-component-set>`
    + `<c:calendar-timezone><![CDATA[BEGIN:VCALENDAR\r\nBEGIN:VTIMEZONE\r\nTZID:${zone}\r\nEND:VTIMEZONE\r\nEND:VCALENDAR]]></c:calendar-timezone><d:current-user-privilege-set>${right('read')}${write ? right('write') : ''}</d:current-user-privilege-set><cs:getctag>${mark(inside(address).join())}</cs:getctag>`);
  const eventItem = ([address, text]) => item(address, `<d:getetag>${esc(mark(text))}</d:getetag><c:calendar-data>${esc(text)}</c:calendar-data>`);
  const fileItem = (path) => {
    const at = folder + path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    if (stand.folders.has(path)) return item(path ? `${at}/` : folder, `<d:resourcetype>${isFolder}</d:resourcetype><d:getlastmodified>Thu, 24 Dec 2026 10:00:00 GMT</d:getlastmodified>`);
    const { bytes, etag } = fileAt(path); return item(at, `<d:resourcetype/><d:getcontentlength>${bytes?.length ?? stand.files.get(path).size}</d:getcontentlength><d:getlastmodified>Wed, 23 Dec 2026 10:00:00 GMT</d:getlastmodified><d:getetag>${esc(etag)}</d:getetag>`);
  };
  const fileAt = (path) => { const value = stand.files.get(path); return Buffer.isBuffer(value) ? { bytes: value, size: value.length, etag: mark(value) } : { size: value.size, etag: mark(String(value.size)) }; };

  /** @returns {[status: number, body?: string|Buffer, headers?: object]} */
  const answer = (method, path, headers, body) => {
    if (stand.refuses || headers.authorization !== `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`) return [401, '', { 'www-authenticate': 'Basic realm="Nextcloud", charset="UTF-8"' }];
    if ([...stand.broken].some((address) => path.startsWith(address))) return [500];
    if (/^\/\.well-known\/(cal|card)dav$/.test(path)) return [301, '', { location: moved ?? HOME }];
    if (!path.startsWith(HOME)) return [404];
    if (method === 'OPTIONS') return [200, '', { dav: `1, 3, access-control, calendar-access${invites ? ', calendar-auto-schedule' : ''}, addressbook` }];
    const all = (list) => [207, `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:card="urn:ietf:params:xml:ns:carddav" xmlns:cs="http://calendarserver.org/ns/" xmlns:oc="http://owncloud.org/ns">${list.join('')}</d:multistatus>`, { 'content-type': 'application/xml; charset=utf-8' }];
    const below = headers.depth === '1', calm = headers['if-match'], fresh = headers['if-none-match'] === '*';
    if (path.startsWith(folder)) {
      const name = path.slice(folder.length).replace(/\/$/, ''), there = stand.files.has(name);
      if (method === 'PUT') {
        if (!stand.folders.has(name.split('/').slice(0, -1).join('/'))) return [409];
        if ((there && fresh) || (calm && (!there || calm !== fileAt(name).etag))) return [412];
        stand.files.set(name, body); return [there ? 204 : 201];
      }
      if (!there && !stand.folders.has(name)) return [404];
      if (method === 'PROPFIND') return all([name, ...(below && !there ? [...stand.folders, ...stand.files.keys()].filter((at) => at && at !== name && at.split('/').slice(0, -1).join('/') === name) : [])].map(fileItem));
      if (method !== 'GET' || !there) return [405];
      const { bytes, size, etag } = fileAt(name), [, from = 0, to = size - 1] = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? '') ?? [];
      if (calm && calm !== etag) return [412];
      return [headers.range ? 206 : 200, bytes?.subarray(Number(from), Number(to) + 1) ?? Buffer.alloc(Number(to) - Number(from) + 1), { etag }];
    }
    if (method === 'PROPFIND') {
      if (path === HOME) return all([item(HOME, `${owner}<d:resourcetype>${isFolder}</d:resourcetype>`)]);
      if (path === person) return all([item(person, `<c:calendar-home-set><d:href>${calendars}</d:href></c:calendar-home-set><card:addressbook-home-set><d:href>${books.replace(/contacts\/$/, '')}</d:href></card:addressbook-home-set><c:calendar-user-address-set><d:href>mailto:${mail}</d:href><d:href>${person}</d:href></c:calendar-user-address-set>`)]);
      if (path === calendars) return all([item(calendars, `<d:resourcetype>${isFolder}</d:resourcetype>`), ...(below ? places.map(placeItem) : [])]);
      if (path === books.replace(/contacts\/$/, '')) return all([item(books, `<d:resourcetype>${isFolder}<card:addressbook/></d:resourcetype><d:displayname>Contacts</d:displayname>`)]);
      const place = places.find(({ address }) => address === path);
      if (place) return all([placeItem(place)]);
      return stand.events.has(path) ? all([item(path, `<d:getlastmodified>${new Date().toUTCString()}</d:getlastmodified>${stand.by && `<cs:updated-by><cs:first-name>${esc(stand.by)}</cs:first-name></cs:updated-by>`}`)]) : [404];
    }
    if (method === 'REPORT' && path === books) { const word = /<a:text-match[^>]*>([^<]*)</.exec(body)?.[1].toLowerCase() ?? ''; return all(cards().filter(([, text]) => text.toLowerCase().includes(word)).map(([at, text]) => item(at, `<card:address-data>${esc(text)}</card:address-data>`))); }
    if (method === 'REPORT') {
      if (!places.some(({ address }) => address === path)) return [404];
      const [, from, to] = /time-range start="(\w+)" end="(\w+)"/.exec(body) ?? [];
      return all(inside(path).filter(([, text]) => { const event = text.slice(text.indexOf('BEGIN:VEVENT')), start = digits(line(event, 'DTSTART')); return /^(RRULE|RDATE|RECURRENCE-ID)/m.test(event) || (start < digits(to) && digits(line(event, 'DTEND') ?? line(event, 'DTSTART')) >= digits(from)); }).map(eventItem));
    }
    if (path.startsWith(books)) {
      const there = stand.contacts.get(path);
      if (method === 'GET') return there === undefined ? [404] : [200, there, { etag: mark(there), 'content-type': 'text/vcard' }];
      if (method !== 'PUT') return [405];
      if ((there !== undefined && fresh) || (calm && calm !== '*' && (there === undefined || calm !== mark(there)))) return [412];
      stand.contacts.set(path, String(body)); return [there === undefined ? 201 : 204];
    }
    const place = places.find(({ address }) => path.startsWith(address)), old = stand.events.get(path);
    if (method === 'GET') return old === undefined ? [404] : [200, old, { etag: mark(old), 'content-type': 'text/calendar' }];
    if (!place?.write) return [403];
    if ((old !== undefined && fresh) || (calm && calm !== '*' && (old === undefined || calm !== mark(old)))) return [412];
    if (method === 'PUT') { stand.events.set(path, letters(String(body), 'REQUEST')); return [old === undefined ? 201 : 204]; }
    if (method === 'DELETE') { letters(old, 'CANCEL'); return [stand.events.delete(path) ? 204 : 404]; }
    return [405];
  };

  const server = createServer(async (request, response) => {
    const parts = []; for await (const part of request) parts.push(part);
    const path = decodeURI(new URL(request.url, 'http://stand').pathname);
    await stand.before?.(request.method, path);
    const [status, body = '', headers] = answer(request.method, path, request.headers, path.startsWith(folder) ? Buffer.concat(parts) : Buffer.concat(parts).toString());
    stand.asked.push({ method: request.method, path, status });
    response.writeHead(status, headers).end(body);
  });
  await new Promise((resolve) => { server.listen(port, '127.0.0.1', resolve); });
  stand.port = server.address().port;
  /** Puts an event into the personal calendar, as if another program did. more: further lines of it. @returns {string} its address */
  stand.put = (name, title, start, end, ...more) => {
    const when = (key, value) => (value.length === 8 ? `${key};VALUE=DATE:${value}` : /Z$/.test(value) ? `${key}:${value}` : `${key};TZID=${zone}:${value}`), address = `${stand.calendar}${name}.ics`;
    stand.events.set(address, ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Another program//EN', 'BEGIN:VEVENT', `UID:${name}`, 'DTSTAMP:20261201T080000Z', `SUMMARY:${title}`, when('DTSTART', start), when('DTEND', end), ...more, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'));
    return address;
  };
  stand.close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  return stand;
}
