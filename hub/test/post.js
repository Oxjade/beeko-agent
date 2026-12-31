// A pretend mail service on 127.0.0.1, for tests: a mailbox over IMAP, and SMTP for what goes out. Nothing leaves this machine.
import { createServer } from 'node:net';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const quote = (text) => (text === undefined || text === null || text === '' ? 'NIL' : `"${String(text).replace(/[\\"]/g, '\\$&')}"`);
const day = (date) => `${String(date.getUTCDate()).padStart(2, '0')}-${MONTHS[date.getUTCMonth()]}-${date.getUTCFullYear()}`;

// ---- One mail, taken apart ----

/** The head of a mail or of one part, as [name, value]. */
const headsOf = (text) => text.replace(/\r?\n(?=[ \t])/g, '').split(/\r?\n/).filter(Boolean).map((line) => [line.slice(0, line.indexOf(':')).trim().toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]);
const cutAt = (raw) => { const at = raw.indexOf('\r\n\r\n'); return at < 0 ? [raw, ''] : [raw.slice(0, at + 2), raw.slice(at + 4)]; };
const field = (heads, name) => heads.find(([own]) => own === name)?.[1];
const fieldsOf = (value) => Object.fromEntries([...value.matchAll(/;\s*([\w*-]+)\s*=\s*(?:"([^"]*)"|([^;\s]+))/g)].map(([, name, whole, bare]) => [name.toLowerCase(), whole ?? bare]));
const list = (fields) => (Object.keys(fields).length ? `(${Object.entries(fields).map(([name, value]) => `${quote(name)} ${quote(value)}`).join(' ')})` : 'NIL');

function structure(raw) {
  const [head, body] = cutAt(raw), heads = headsOf(head), type = field(heads, 'content-type') ?? 'text/plain', fields = fieldsOf(type), [kind, sub] = /^\s*([^/;\s]+)\/([^;\s]+)/.exec(type)?.slice(1) ?? ['text', 'plain'];
  if (/^multipart$/i.test(kind) && fields.boundary) return `(${body.split(`--${fields.boundary}`).slice(1, -1).map((part) => structure(part.replace(/^\r\n/, '').replace(/\r\n$/, ''))).join('')} ${quote(sub)} ${list(fields)} NIL NIL NIL)`;
  const disposition = field(heads, 'content-disposition');
  return `(${quote(kind)} ${quote(sub)} ${list(fields)} NIL NIL ${quote(field(heads, 'content-transfer-encoding') ?? '7bit')} ${body.length}${/^text$/i.test(kind) ? ` ${body.split('\n').length}` : ''} NIL ${disposition ? `(${quote(/^[\w-]+/.exec(disposition)?.[0])} ${list(fieldsOf(disposition))})` : 'NIL'} NIL NIL)`;
}
/** 'Lena Berg <lena@example.org>, bo@example.org' as the envelope of IMAP writes it. */
const people = (value) => (value ? `(${(value.match(/(?:"[^"]*"|[^,"])+/g) ?? []).map((one) => { const [, name, address] = /^\s*(.*?)\s*<([^<>]*)>\s*$/.exec(one) ?? [null, '', one.trim()], at = address.lastIndexOf('@'); return `(${quote(name.replace(/^"|"$/g, ''))} NIL ${quote(address.slice(0, at))} ${quote(address.slice(at + 1))})`; }).join('')})` : 'NIL');
const envelope = (heads) => {
  const own = (name) => field(heads, name), from = people(own('from'));
  return `(${quote(own('date'))} ${quote(own('subject'))} ${from} ${own('sender') ? people(own('sender')) : from} ${own('reply-to') ? people(own('reply-to')) : from} ${people(own('to'))} ${people(own('cc'))} NIL ${quote(own('in-reply-to'))} ${quote(own('message-id'))})`;
};
/** A mail as a mail server searches it: encoded words in the head are read, and small letters are the same as large ones. */
const words = (raw) => raw.replace(/=\?utf-8\?q\?([^?]*)\?=/gi, (_, text) => text.replaceAll('_', ' ').replace(/=([\da-f]{2})/gi, (all, code) => String.fromCharCode(parseInt(code, 16)))).toLowerCase();

// ---- IMAP ----

/** A command as the client wrote it: atoms, texts and lists. A literal stands in it as \0number\0. */
function tokens(line, literals) {
  const all = [[]], pattern = /\s*(?:\0(\d+)\0|"((?:[^"\\]|\\.)*)"|(\()|(\))|([^\s()"\0]*\[[^\]]*\](?:<[\d.]+>)?|[^\s()"\0]+))/y;
  for (let found; (found = pattern.exec(line));) {
    const [, literal, text, open, close, atom] = found;
    if (open) all.push([]);
    else if (close) { const inner = all.pop(); all.at(-1).push(inner); } else all.at(-1).push(literal !== undefined ? literals[literal] : text !== undefined ? text.replace(/\\(.)/g, '$1') : atom);
  }
  return all[0];
}
/** "3,7:9,12:*" for these numbers. */
const inSet = (set, most) => { const ranges = set.split(',').map((part) => part.split(':').map((end) => (end === '*' ? most : Number(end)))); return (number) => ranges.some(([from, to = from]) => number >= Math.min(from, to) && number <= Math.max(from, to)); };

/** @param {{ messages?: Message[], sent?: Message[], folders?: Record<string, Message[]>, plugins?: string[], address?: string, refuses?: string[], special?: boolean }} [options]
 *   plugins: what the server says it can. refuses: addresses that get no mail. special: false hides what the folders are for
 *  @typedef {{ raw: string, flags?: string[], date?: Date }} Message
 *  @returns out: what was sent. asked: every line of IMAP that came, without passwords. bytes(): what went back. list(name), add(name, message). cut(pattern): breaks the line once, at the next command that fits, before or after it was done */
export async function post({ messages = [], sent = [], folders = {}, plugins = ['IDLE', 'MOVE', 'SPECIAL-USE', 'UIDPLUS', 'UNSELECT', 'ID', 'NAMESPACE', 'ENABLE', 'LITERAL+'], address = 'person@beeko.test', refuses = [], special = true } = {}) {
  const uses = { Drafts: '\\Drafts', Sent: '\\Sent', Trash: '\\Trash', Archive: '\\Archive', Junk: '\\Junk' };
  const boxes = Object.fromEntries(Object.entries({ INBOX: messages, Drafts: [], Sent: sent, Trash: [], Archive: [], Junk: [], ...folders }).map(([name, all]) => [name, { name, validity: 1, next: 1, all: [] }]));
  const out = [], asked = [], lines = new Set(), cuts = [];
  let went = 0;
  /** raw: one letter for each byte. */
  const put = (name, { raw, flags = [], date }) => {
    const into = boxes[name] ?? (boxes[name] = { name, validity: 1, next: 1, all: [] });
    into.all.push({ uid: into.next++, raw, flags: new Set(flags), date: date ?? new Date(Date.parse(/^date:\s*(.+)$/im.exec(raw.slice(0, 4000))?.[1]) || Date.UTC(2026, 11, 24, 9)) });
    for (const line of lines) if (line.box === into) line.tell?.(`* ${into.all.length} EXISTS`);
  };
  const box = {
    out, asked, boxes, bytes: () => went, open: () => lines.size,
    config: { address, name: 'The Person', user: 'testuser', password: 'testpass', plain: true },
    list: (name) => [...(boxes[name]?.all ?? [])],
    add: (name, { raw, ...more }) => put(name, { ...more, raw: Buffer.from(raw.replace(/\r?\n/g, '\r\n')).toString('latin1') }),
    /** pattern fits a command, such as /FETCH/, or "DATA" for a mail that has just been taken in. done: only after it was carried out, without an answer. */
    cut(pattern, { done = false, times = 1 } = {}) { cuts.push({ pattern, done, times }); },
    /** All lines break now. */
    drop() { for (const line of lines) line.socket.destroy(); },
    close() { for (const server of [imap, smtp]) server.close(); box.drop(); },
  };
  for (const [name, all] of Object.entries({ INBOX: messages, Sent: sent, ...folders })) for (const one of all) box.add(name, one);
  const isCut = (text, done) => { const found = cuts.find((one) => one.done === done && one.times > 0 && one.pattern.test(text)); if (found) found.times--; return Boolean(found); };

  function search(one, keys, into) {
    const [head] = cutAt(one.raw), heads = () => (one.heads ??= headsOf(head)), has = (text, word) => words(text).includes(word.toLowerCase());
    const flag = (name) => one.flags.has(name), left = [...keys];
    const next = () => {
      const key = left.shift();
      if (Array.isArray(key)) return search(one, key, into);
      if (/^[\d*][\d:,*]*$/.test(key)) return inSet(key, into.all.length)(into.all.indexOf(one) + 1);
      const say = { SEEN: '\\Seen', ANSWERED: '\\Answered', FLAGGED: '\\Flagged', DELETED: '\\Deleted', DRAFT: '\\Draft' }, name = key.toUpperCase();
      if (say[name]) return flag(say[name]);
      if (name.startsWith('UN') && say[name.slice(2)]) return !flag(say[name.slice(2)]);
      switch (name) {
        case 'ALL': return true;
        case 'NOT': return !next();
        case 'OR': { const [a, b] = [next(), next()]; return a || b; }
        case 'UID': return inSet(left.shift(), into.next - 1)(one.uid);
        case 'TEXT': return has(one.raw, left.shift());
        case 'BODY': return has(cutAt(one.raw)[1], left.shift());
        case 'SUBJECT': case 'FROM': case 'TO': case 'CC': return has(field(heads(), name.toLowerCase()) ?? '', left.shift());
        case 'HEADER': { const [own, word] = left.splice(0, 2); return heads().some(([title, value]) => title === own.toLowerCase() && has(value, word)); }
        case 'SINCE': return one.date >= new Date(`${left.shift()} UTC`);
        case 'BEFORE': return one.date < new Date(`${left.shift()} UTC`);
        default: throw new Error(`The pretend mail server does not know SEARCH ${name}`);
      }
    };
    let fits = true;
    while (left.length) { const now = next(); fits &&= now; } // Every key takes its words, also when one before it did not fit.
    return fits;
  }
  function fetched(one, items, seen) {
    const [head, body] = cutAt(one.raw), parts = [];
    for (const item of items) {
      const [, section, from, most] = /^BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)\.(\d+)>)?$/i.exec(item) ?? [];
      if (section !== undefined) {
        const wanted = /^HEADER\.FIELDS \((.*)\)$/i.exec(section)?.[1].toLowerCase().split(/\s+/);
        const kept = wanted ? `${head.split(/\r\n(?![ \t])/).filter((line) => wanted.includes(line.slice(0, line.indexOf(':')).trim().toLowerCase())).join('\r\n')}\r\n\r\n` : /^HEADER$/i.test(section) ? `${head}\r\n` : /^TEXT$/i.test(section) ? body : one.raw;
        const bytes = Buffer.from(kept, 'latin1'), cut = from === undefined ? bytes : bytes.subarray(Number(from), Number(from) + Number(most));
        parts.push(`BODY[${section}]${from === undefined ? '' : `<${from}>`} {${cut.length}}\r\n`, cut);
        if (!/PEEK/i.test(item) && seen) one.flags.add('\\Seen');
        continue;
      }
      const say = {
        UID: () => `UID ${one.uid}`, FLAGS: () => `FLAGS (${[...one.flags].join(' ')})`, INTERNALDATE: () => `INTERNALDATE "${day(one.date)} ${one.date.toISOString().slice(11, 19)} +0000"`,
        'RFC822.SIZE': () => `RFC822.SIZE ${one.raw.length}`, ENVELOPE: () => `ENVELOPE ${envelope(one.heads ??= headsOf(head))}`, BODYSTRUCTURE: () => `BODYSTRUCTURE ${structure(one.raw)}`,
      }[item.toUpperCase()] ?? (() => { throw new Error(`The pretend mail server does not know FETCH ${item}`); });
      parts.push(say());
    }
    return Buffer.concat(parts.flatMap((part, index) => [Buffer.from(index && !Buffer.isBuffer(part) ? ' ' : ''), Buffer.isBuffer(part) ? part : Buffer.from(part, 'latin1')]));
  }

  const listen = (talk) => new Promise((resolve) => { const server = createServer(talk).listen(0, '127.0.0.1', () => resolve(server)); });
  const imap = await listen((socket) => {
    const line = { socket, box: null, readOnly: false }; let waits = Buffer.alloc(0), text = '', literals = [], idle = null, step = null, known = false;
    lines.add(line); socket.on('close', () => lines.delete(line)).on('error', () => {});
    const send = (data) => { if (socket.destroyed) return; const bytes = Buffer.isBuffer(data) ? data : Buffer.from(`${data}\r\n`, 'latin1'); went += bytes.length; socket.write(bytes); };
    line.tell = (news) => { if (idle) send(news); else line.news = news; };
    const select = (name, readOnly) => {
      const into = boxes[name]; if (!into) return null;
      Object.assign(line, { box: into, readOnly, news: null });
      for (const news of ['* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)', `* ${into.all.length} EXISTS`, '* 0 RECENT', `* OK [UIDVALIDITY ${into.validity}] Ok`, `* OK [UIDNEXT ${into.next}] Ok`]) send(news);
      return `OK [READ-${readOnly ? 'ONLY' : 'WRITE'}] Done`;
    };
    const signIn = (user, password) => ((known = user === 'testuser' && password === box.config.password) ? 'OK Welcome' : box.says ?? 'NO [AUTHENTICATIONFAILED] Invalid credentials');
    /** @returns what the server says at the end */
    const act = {
      CAPABILITY: () => { send(`* CAPABILITY IMAP4rev1 AUTH=PLAIN ${plugins.join(' ')}`); return 'OK Done'; },
      NOOP: () => 'OK Done', ID: () => { send('* ID ("name" "post")'); return 'OK Done'; }, ENABLE: () => 'OK Done', NAMESPACE: () => { send('* NAMESPACE (("" "/")) NIL NIL'); return 'OK Done'; },
      LOGIN: ([user, password]) => signIn(user, password),
      LOGOUT: () => { send('* BYE'); return 'OK Bye'; },
      LIST: ([, name]) => { for (const own of Object.keys(boxes)) if (name === '*' || name === own) send(`* LIST (${special && uses[own] ? uses[own] : '\\HasNoChildren'}) "/" "${own}"`); return 'OK Done'; },
      LSUB: () => { for (const own of Object.keys(boxes)) send(`* LSUB () "/" "${own}"`); return 'OK Done'; },
      SELECT: ([name]) => select(name, false) ?? 'NO [NONEXISTENT] No such folder', EXAMINE: ([name]) => select(name, true) ?? 'NO [NONEXISTENT] No such folder',
      UNSELECT: () => { line.box = null; return 'OK Done'; },
      STATUS: ([name, items]) => { const into = boxes[name], say = { MESSAGES: into.all.length, UIDNEXT: into.next, UIDVALIDITY: into.validity, UNSEEN: into.all.filter(({ flags }) => !flags.has('\\Seen')).length, RECENT: 0 }; send(`* STATUS "${name}" (${items.filter((item) => item in say).map((item) => `${item} ${say[item]}`).join(' ')})`); return 'OK Done'; },
      APPEND: (all) => { const into = boxes[all[0]]; if (!into) return 'NO [TRYCREATE] No such folder'; put(all[0], { raw: all.at(-1), flags: all.slice(1, -1).find(Array.isArray) }); return `OK [APPENDUID ${into.validity} ${into.next - 1}] Done`; },
      SEARCH: (keys, byUid) => { const into = line.box, at = keys[0]?.toUpperCase?.() === 'CHARSET' ? 2 : 0; send(`* SEARCH ${into.all.flatMap((one, index) => (search(one, keys.slice(at), into) ? [byUid ? one.uid : index + 1] : [])).join(' ')}`); return 'OK Done'; },
      FETCH: ([set, items], byUid) => {
        const into = line.box, fits = inSet(set, byUid ? into.next - 1 : into.all.length), wanted = [items].flat();
        into.all.forEach((one, index) => { if (fits(byUid ? one.uid : index + 1)) send(Buffer.concat([Buffer.from(`* ${index + 1} FETCH (`), fetched(one, byUid && !wanted.includes('UID') ? ['UID', ...wanted] : wanted, !line.readOnly), Buffer.from(')\r\n')])); });
        return 'OK Done';
      },
      STORE: ([set, how, flags], byUid) => {
        if (line.readOnly) return 'NO [READ-ONLY] Not here';
        const into = line.box, fits = inSet(set, byUid ? into.next - 1 : into.all.length);
        into.all.forEach((one, index) => { if (!fits(byUid ? one.uid : index + 1)) return; for (const flag of [flags].flat()) one.flags[how.startsWith('+') ? 'add' : 'delete'](flag); if (!/SILENT/i.test(how)) send(`* ${index + 1} FETCH (UID ${one.uid} FLAGS (${[...one.flags].join(' ')}))`); });
        return 'OK Done';
      },
      MOVE: ([set, name], byUid) => {
        const from = line.box, to = boxes[name], fits = inSet(set, byUid ? from.next - 1 : from.all.length);
        if (!plugins.includes('MOVE')) return 'BAD Unknown command';
        if (line.readOnly) return 'NO [READ-ONLY] Not here';
        if (!to) return 'NO [TRYCREATE] No such folder';
        const going = from.all.filter((one, index) => fits(byUid ? one.uid : index + 1)), old = going.map(({ uid }) => uid), numbers = going.map((one) => from.all.indexOf(one) + 1);
        for (const one of going) { from.all.splice(from.all.indexOf(one), 1); put(name, { raw: one.raw, flags: one.flags, date: one.date }); }
        if (going.length) send(`* OK [COPYUID ${to.validity} ${old.join(',')} ${to.all.slice(-going.length).map(({ uid }) => uid).join(',')}] Done`);
        for (const number of numbers.toReversed()) send(`* ${number} EXPUNGE`);
        return 'OK Done';
      },
    };
    const run = (command) => {
      if (step) return step(command);
      if (idle) { if (/^done$/i.test(command.trim())) { send(`${idle} OK Done`); idle = null; } return; }
      const [tag, first, ...rest] = tokens(command, literals), byUid = /^uid$/i.test(first ?? ''), name = (byUid ? rest.shift() : first ?? '').toUpperCase();
      asked.push(/^(LOGIN|AUTHENTICATE)$/.test(name) ? name : `${byUid ? 'UID ' : ''}${name} ${JSON.stringify(rest).slice(0, 400)}`);
      const said = asked.at(-1);
      if (isCut(said, false)) return socket.destroy();
      if (box.hangs?.test(said)) return;
      if (name === 'IDLE') { idle = tag; return send('+ idling'); }
      if (name === 'AUTHENTICATE') { step = (key) => { step = null; send(`${tag} ${signIn(...Buffer.from(key, 'base64').toString().split('\0').slice(1))}`); }; return rest[1] ? step(rest[1]) : send('+ '); }
      let answer;
      if (!known && !['LOGIN', 'CAPABILITY', 'ID', 'NOOP', 'LOGOUT'].includes(name)) answer = 'NO Sign in first';
      else try { answer = Object.hasOwn(act, name) ? act[name](rest, byUid) : 'BAD Unknown command'; } catch (error) { console.error(error); answer = `BAD ${error.message}`; }
      if (isCut(said, true)) return socket.destroy();
      if (line.news) { send(line.news); line.news = null; }
      send(`${tag} ${answer}`);
      if (name === 'LOGOUT') socket.end();
    };
    socket.on('data', (data) => {
      waits = waits.length ? Buffer.concat([waits, data]) : data;
      for (;;) {
        const end = waits.indexOf('\r\n');
        if (end < 0) return;
        const piece = waits.subarray(0, end).toString('latin1'), [, size, plus] = /\{(\d+)(\+?)\}$/.exec(piece) ?? [];
        if (size !== undefined) {
          if (!plus && !line.asked) { line.asked = true; send('+ go on'); }
          if (waits.length < end + 2 + Number(size)) return;
          line.asked = false;
          literals.push(waits.subarray(end + 2, end + 2 + Number(size)).toString('latin1'));
          text += `${piece.replace(/\{\d+\+?\}$/, '')}\0${literals.length - 1}\0`;
          waits = waits.subarray(end + 2 + Number(size));
          continue;
        }
        waits = waits.subarray(end + 2);
        run(text + piece);
        text = ''; literals = [];
      }
    });
    send('* OK The pretend mail server is ready');
  });

  // ---- SMTP ----
  const smtp = await listen((socket) => {
    let waits = '', from, to = [], data = false, step = null, known = false;
    const line = { socket }; lines.add(line); socket.on('close', () => lines.delete(line)).on('error', () => {});
    const send = (text) => socket.write(`${text}\r\n`), signIn = (text) => { known = text === '\0testuser\0testpass'; send(known ? '235 Welcome' : '535 5.7.8 Wrong name or password'); };
    socket.setEncoding('latin1').on('data', (part) => {
      waits += part;
      for (;;) {
        const mark = data ? '\r\n.\r\n' : '\r\n', end = waits.indexOf(mark);
        if (end < 0) return;
        const said = waits.slice(0, end); waits = waits.slice(end + mark.length);
        if (data) {
          data = false;
          if (isCut('DATA', false)) return socket.destroy();
          out.push({ from, to, text: Buffer.from(said.replace(/^\.\./gm, '.'), 'latin1').toString() }); to = [];
          if (isCut('DATA', true)) return socket.destroy();
          send('250 2.0.0 Taken'); continue;
        }
        if (step) { step(said); step = null; continue; }
        if (isCut(said, false)) return socket.destroy();
        const [name] = said.toUpperCase().split(/[ :]/), address = /<([^>]*)>/.exec(said)?.[1];
        if (name === 'EHLO') { send('250-post'); send('250-8BITMIME'); send('250 AUTH PLAIN'); }
        else if (name === 'AUTH') { const [, , key] = said.split(' '); if (key) signIn(Buffer.from(key, 'base64').toString()); else { step = (text) => signIn(Buffer.from(text, 'base64').toString()); send('334 '); } }
        else if (name === 'QUIT') { send('221 Bye'); socket.end(); }
        else if (!known) send('530 Sign in first');
        else if (name === 'MAIL') { from = address; to = []; send('250 Ok'); }
        else if (name === 'RCPT') { if (refuses.includes(address)) send('550 5.1.1 There is no such person here'); else { to.push(address); send('250 Ok'); } }
        else if (name === 'DATA') { data = true; send('354 Go on'); } else send('250 Ok');
      }
    });
    send('220 The pretend mail server is ready');
  });
  Object.assign(box.config, { imap: { host: '127.0.0.1', port: imap.address().port }, smtp: { host: '127.0.0.1', port: smtp.address().port } });
  return box;
}
