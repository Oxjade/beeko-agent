// The made-up server: mail, calendar, files and services.
import { after } from '../../../look/motion.js';
import { dateWords } from '../../../shared/dates.js';
import { inClock } from '../parts.js';

const LENA = 'lena@example.org', ME = 'ada@example.org';
const NEWS = ['Garden World: Ten plants for a dark balcony', 'Rail Offers: Weekend tickets from 19 euros'];
const first = [
  { id: 'demo-mail', kind: 'mail', name: 'Mail', text: ME, may: 'send' },
  { id: 'demo-calendar', kind: 'calendar', name: 'Calendar and contacts', text: 'cloud.example.org', may: 'draft' },
  { id: 'demo-notes', kind: 'tools', name: 'Notes', text: 'mcp.notes.example', may: 'send', tools: [
    { name: 'search', title: 'Search notes', text: 'Finds notes by their words.\n- words (text, needed): What to look for', state: 'ok', reads: true, does: 'reads', on: true },
    { name: 'create_page', title: 'Create page', text: 'Writes a new page.\n- title (text)\n- text (text, needed)', state: 'ok', reads: false, does: 'changes', on: true },
    { name: 'share_page', title: 'Share page', text: 'Makes a link that anyone can open.\n- page (text, needed)', was: 'Makes a link for your team.\n- page (text, needed)', state: 'changed', reads: false, does: 'changes', on: true },
  ] },
];
const LETTER = { title: 'Dinner on Friday?', rows: [{ label: 'From', text: `Lena Berg <${LENA}>` }, { label: 'To', text: ME }, { label: 'Date', text: '08:41' }], text: 'Hi Ada,\n\ndoes Friday at 7 work for you? The Olive Tree has a table by the window.\n\nLena' };
const DENTIST = { title: 'Dentist', rows: [{ label: 'When', text: 'Today, 09:30 to 10:15' }, { label: 'Where', text: '12 Mill Lane' }], text: 'Bring the letter from Dr. Novak.' };
/** What the mail and the calendar add to the morning brief. */
export const inBrief = (demo) => [
  has(demo, 'mail') && { from: 'mail', text: 'Lena asks whether Friday at 7 works for dinner.', open: { mail: 'demo-mail/1.1.INBOX' } },
  has(demo, 'calendar') && { from: 'calendar', text: '09:30 Dentist, 12 Mill Lane', open: { event: '2026-12-24T09:30.0123456789abcdef' } },
].filter(Boolean);
const tested = [{ id: 'memory', name: 'Knowledge graph', text: 'Keeps people, things and how they belong together.' }];
const known = [
  { id: 'notion', name: 'Notion', text: 'Your pages and databases', way: 'signin' }, { id: 'github', name: 'GitHub', text: 'Your code, issues and pull requests', way: 'key', page: 'github.com/settings/personal-access-tokens' },
  { id: 'linear', name: 'Linear', text: 'Your issues and projects', way: 'signin' }, { id: 'sentry', name: 'Sentry', text: 'Errors in your programs', way: 'signin' },
];
const names = { mail: 'Mail', calendar: 'Calendar and contacts', files: 'Files' };
const hostOf = (address) => { try { return new URL(address).host; } catch { return address; } };

const of = (demo) => demo.world.connections ??= demo.world.facts?.length ? first : []; // A server that was just set up has none.
const has = (demo, kind) => of(demo).some((one) => one.kind === kind);
const list = (demo) => demo.tell({ type: 'connections', connections: of(demo), tested, known });
const no = (demo, error) => demo.tell({ type: 'settingsError', about: 'connection', error });

/** { [type]: (demo, message) => void }. demo.tell(message) sends to the phone, demo.world holds what it knows. */
export const hears = {
  getConnections: list,
  getThing(demo, { mail, event }) {
    after(500, () => demo.tell({ type: 'thing', ...(mail ? { mail, ...LETTER, answer: has(demo, 'mail') && of(demo).find((one) => one.kind === 'mail').may !== 'read' } : { event, ...DENTIST }) }));
  },
  findServers(demo, { kind, address }) {
    const domain = address.split('@').at(-1), found = kind === 'mail' ? { imap: `imap.${domain}:993`, smtp: `smtp.${domain}:465` } : { server: `https://dav.${domain}` };
    after(900, () => demo.tell({ type: 'servers', kind, address, way: 'found', ...found }));
  },
  setConnection(demo, { id, kind, address = '', password, may, accept, tool, on, remove, tested: from }) {
    const old = of(demo).find((one) => one.id === id);
    if (id && !old) return no(demo, 'That connection is already gone.');
    if (old) {
      const change = (one) => ({ ...one, ...(may && { may }), ...(one.tools && { tools: one.tools.map(({ was, ...item }) => ({ ...item, ...(was && !accept && { was }), ...(accept && { state: 'ok' }), ...(tool === item.name && { on }) })) }) });
      demo.world.connections = of(demo).flatMap((one) => (one !== old ? [one] : remove ? [] : [change(one)]));
      return list(demo);
    }
    after(1900, () => {
      if (kind !== 'tools' && !password) return no(demo, 'Enter the password.');
      const ours = tested.find((one) => one.id === from), theirs = known.find((one) => one.id === from), name = names[kind] ?? (ours ?? theirs)?.name ?? hostOf(address).replace(/^(mcp|www|api)\./, '');
      demo.world.connections = [...of(demo), {
        id: `demo-${kind}-${of(demo).length}`, kind, name, text: kind === 'mail' ? address : ours ? 'A program on atlas' : theirs ? `mcp.${from}.example` : hostOf(address), may: kind === 'tools' ? 'send' : 'draft',
        ...(kind === 'tools' && { tools: [{ name: 'search', title: 'Search', text: 'Finds things by their words.\n- words (text, needed)', state: 'new', reads: true, does: 'reads', on: true }, { name: 'add', title: 'Add', text: 'Saves something new.\n- text (text, needed)', state: 'new', reads: false, does: 'changes', on: true }] }),
      }];
      list(demo);
    });
  },
};

const day = (at, name) => { const then = new Date(at); do then.setDate(then.getDate() + 1); while (then.toLocaleDateString('en', { weekday: 'long' }) !== name); return dateWords(then); };
const MEALS = { lunch: { title: 'Lunch with Lena', on: 'Thursday', from: '12:30', to: '13:30' }, dinner: { title: 'Dinner with Lena', on: 'Friday', from: '19:00', to: '21:00', where: 'Olive Tree, 12 Mill Lane' } };
function* missing(me, kind) {
  yield* me.write(`Your ${kind} is not connected. You can do that in the menu, under Connections.`);
}
function* looked(me, ...lines) {
  yield 300;
  me.check('open', 'Looking at what I did.', []);
  me.check('open', 'Comparing it with what you asked.', lines);
  yield 2200;
  me.check('done', 'I compared it with what you asked and found nothing missing.');
}
const plain = (words) => new RegExp(`^(?!.*\\b(remind|every|each)\\b).*(${words})`, 'i'); // Reminders and schedules have a story of their own.

/** More stories for demo-stories.js: [words that fit, the story]. */
export const stories = [
  [plain('newsletter'), function* (me) {
    if (!has(me, 'mail')) return yield* missing(me, 'mail');
    let end = me.step('reading', 'Looking for newsletters in the mail', 'web');
    yield 1700;
    end('done', me.world.archived ? 'Looked at 9 mails' : 'Looked at 11 mails'); me.outside();
    if (me.world.archived) return yield* me.write('There are no newsletters in your inbox any more.');
    yield 260;
    const { yes } = yield { about: 'mail', title: 'Move 2 mails to Archive?', exact: NEWS.join('\n'), detail: 'You can move them back at any time.' };
    if (!yes) return yield* me.write('All right. Both newsletters stay in your inbox.');
    end = me.step('writing', 'Moving 2 mails to Archive', 'web');
    yield 1100;
    me.world.archived = true;
    end('done', 'Moved 2 mails to Archive');
    yield* me.write('Both newsletters are in the archive now: **Garden World** and **Rail Offers**. Nothing was deleted.');
    yield* looked(me, '2 mails are in Archive');
  }],
  [plain('^answer this mail|(answer|reply|write|mail|tell|say).*\\blena\\b|\\blena\\b.*(answer|reply|mail)'), function* (me, words) {
    const asked = /\bmatters\b|\bwhat('s| is) new\b/i.test(words), may = of(me).find((one) => one.kind === 'mail')?.may;
    if (!may) return yield* missing(me, 'mail');
    let end = me.step('reading', 'Reading a mail', 'web');
    yield 1500;
    end('done', 'Read a mail from Lena'); me.outside();
    if (may === 'read') return yield* me.write('Lena asks whether Friday at 7 works for dinner. I may only read your mail, so I cannot write to her. You can change that under Connections.');
    if (asked) yield* me.first('Two mails need you. Lena asks whether Friday at 7 works for dinner, and the landlord asks for a time on Wednesday.');
    let text = 'Hi Lena,\n\nFriday at 7 works. I will book a table at the Olive Tree.\n\nAda';
    if (may === 'draft') {
      end = me.step('writing', `Writing a draft to ${LENA}`, 'web');
      yield 1300;
      end('done', 'Wrote a draft');
      return yield* me.write(`The draft to Lena is in your mailbox. I did not send it:\n\n> ${text.replaceAll('\n', '\n> ')}`);
    }
    const ask = () => ({ about: 'mail', serious: true, title: `Send this mail to ${LENA}?`, exact: `To: ${LENA}\nSubject: Re: Dinner on Friday?\n\n${text}`, edit: text, detail: `It goes out from ${ME} and cannot be taken back.` });
    let answer = yield ask();
    while (answer.outcome === 'change') { text = answer.text.trim(); answer = yield ask(); }
    const { yes } = answer;
    if (!yes) return yield* me.write('All right. I did not send it.');
    end = me.step('sending', `Sending a mail to ${LENA}`, 'web');
    yield 1500;
    end('done', `Sent a mail to ${LENA}`);
    yield* me.write('Your answer to Lena is on its way. The mail server took it. I cannot see whether she read it.' + (asked ? '\n\n**The landlord** still waits. He wants to read the water meter on Wednesday and asks for a time.' : ''));
    yield* looked(me, 'The mail to Lena is among the sent ones');
  }],
  [plain('(add|put|make|enter).*(dinner|appointment|calendar|lunch|meeting)'), function* (me, words) {
    const may = of(me).find((one) => one.kind === 'calendar')?.may;
    if (!may) return yield* missing(me, 'calendar');
    if (may === 'read') return yield* me.write('I may only read your calendar. You can change that under Connections.');
    const kind = /\blunch\b/i.test(words) ? 'lunch' : 'dinner', { title, on, from, to, where } = MEALS[kind], when = day(me.at(), on);
    if (/\bfree\b/i.test(words)) {
      const look = me.step('reading', 'Looking at the calendar', 'web');
      yield 1500;
      look('done', `Looked at ${on}`); me.outside();
      yield* me.first(kind === 'lunch' ? `On Thursday you are free until ${inClock('18:00')}. Then there is Choir.` : 'On Friday you are free all day.');
    }
    const { yes } = yield { about: 'calendar', title: `Add "${title}" to your calendar?`, exact: `When: ${when}, ${from} to ${to}${where ? `\nWhere: ${where}` : ''}`, detail: 'It goes into Personal. Nobody is invited.' };
    if (!yes) return yield* me.write('All right. I did not add it.');
    const end = me.step('writing', `Adding "${title}"`, 'web');
    yield 1200;
    me.world[kind] = true;
    end('done', `Added "${title}"`);
    yield* me.write(`**${title}** is in your calendar: ${on} from ${inClock(from)} to ${inClock(to)}${where ? ', at the Olive Tree' : ''}.`);
    yield* looked(me, `"${title}" is on ${on} at ${inClock(from)}`);
  }],
  [plain('\\bnotes\\b|\\bpage in (?:our|my|the) wiki\\b'), function* (me, words) {
    if (!of(me).some((one) => one.name === 'Notes')) return yield* me.write('No service for notes is connected. You can do that in the menu, under Connections.');
    const wiki = /\bwiki\b/i.test(words), points = 'The backup stopped at 02:10\n    files.example.org expires in 9 days\n    18 updates are waiting', text = words.match(/:\s*(.+)$/)?.[1] ?? (wiki ? points : 'Dinner with Lena on Friday'), title = wiki && text === points ? 'Points for atlas' : text.slice(0, 60);
    const { yes } = yield { about: 'connection', title: 'Use "Create page" at Notes?', exact: `title: ${title}\ntext: ${text}`, detail: 'This goes to mcp.notes.example.' };
    if (!yes) return yield* me.write('All right. Nothing went to Notes.');
    const end = me.step('sending', 'Using Create page at Notes', 'web');
    yield 1400;
    end('done', 'Used Create page at Notes'); me.outside();
    yield* me.write(wiki ? `The page **${title}** is in Notes, the wiki that is connected in this demo.` : 'Notes says that the page is there.');
  }],
  [plain("\\bwhat('?s| is| are)?\\b.*\\b(new|in)\\b.*\\bmy files\\b|\\bnextcloud\\b"), function* (me) {
    if (!has(me, 'files')) return yield* missing(me, 'folder in the cloud');
    const end = me.step('reading', 'Looking at the files in the cloud', 'web');
    yield 1500;
    end('done', 'Looked at 42 files'); me.outside();
    yield* me.write('Three files are new since yesterday:\n\n- **meter-reading.jpg** in Home, 2.1 MB\n- **minutes-december.odt** in Choir, 38 KB\n- **network-plan.pdf** in Homelab, 410 KB');
  }],
  [plain('calendar|appointment|(this|next) week|\\bfree\\b.*\\b(\\w+day|evening|tomorrow)'), function* (me) {
    if (!has(me, 'calendar')) return yield* missing(me, 'calendar');
    const end = me.step('reading', 'Looking at the calendar', 'web');
    yield 1500;
    end('done', `Looked at ${3 + Boolean(me.world.lunch) + Boolean(me.world.dinner)} appointments`); me.outside();
    yield* me.write(inClock(`This is on this week:\n\n- **Tuesday, 09:30:** Dentist\n- **Wednesday, 14:00:** Call with the landlord${me.world.lunch ? '\n- **Thursday, 12:30:** Lunch with Lena' : ''}\n- **Thursday, 18:00:** Choir${me.world.dinner ? '\n- **Friday, 19:00:** Dinner with Lena' : '\n\nFriday evening is still free.'}`));
  }],
  [plain('\\be?-?mails?\\b|\\binbox\\b|\\bpost\\b'), function* (me) {
    if (!has(me, 'mail')) return yield* missing(me, 'mail');
    let end = me.step('reading', 'Looking at the mail', 'web');
    yield 1600;
    end('done', me.world.archived ? 'Looked at 9 mails' : 'Looked at 11 mails'); me.outside();
    end = me.step('reading', 'Reading a mail', 'web');
    yield 1300;
    end('done', 'Read a mail from Lena');
    yield* me.write(`Two mails need you:\n\n- **Lena** asks whether Friday at 7 works for dinner.\n- **The landlord** wants to read the water meter on Wednesday and asks for a time.\n\n${me.world.archived ? 'The rest can wait.' : 'Two more are newsletters. Shall I put them into the archive?'}`);
  }],
];
