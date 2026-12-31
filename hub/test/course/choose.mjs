// Does a cheap model choose the right tool? 61 sentences as people write them, each with the tool and the inputs that matter. No tool runs and nothing is changed.
// The model gets the real instructions and the texts of all tools, also of those that nobody has built yet: once with all in sight, once with most of them in drawers.
//   node hub/test/course/choose.mjs                          with a scripted AI: is the trial itself in order?
//   COURSE_URL=https://api.deepseek.com COURSE_MODEL=... COURSE_KEY=... node hub/test/course/choose.mjs [--only all|drawers] [--save file.json]
// With a real model each sentence is sent to that service, twice. It costs less than 10 cents with a cheap one.
import '../smart-home.js';
import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { abilities } from '../../src/abilities.js';
import { checkArgs, parseObject } from '../../src/checks.js';
import { personText } from '../../src/context.js';
import { askModel, connectModel } from '../../src/model.js';
import { buildPrompt } from '../../src/prompt.js';
import { definitions as base } from '../../src/tools/definitions.js';
import { BUDGET, DRAWERS, forMessage, inSight, unwrap } from '../../src/tools/drawers.js';
import { toolSchemas } from '../../src/tools/index.js';
import { fakeAI, startHub } from '../helpers.js';

// ---- The sentences ----

const has = (...words) => (value) => words.every((word) => (word instanceof RegExp ? word.test(String(value)) : String(value).toLowerCase().includes(word)));
const any = (pattern) => (value) => value === undefined || pattern.test(String(value));
const missing = (value) => value === undefined || value === false;
/** One sentence. right: a call that is right, letter for letter. matters: the inputs that have to fit; without it, all of them exactly.
 *  after: calls that ran before in the same reply, with what came back. also: other tools that are right too, null for a plain answer. */
const one = (say, name, args, matters, { after = [], also = [] } = {}) => ({ say, right: name && [name, args], wants: [name && [name, matters ?? args], ...also], after });

const HOME = ['home_list', { words: 'kitchen' }, 'Kitchen\n- light.kitchen | Kitchen light | on, 80 percent\n- switch.kitchen_coffee | Coffee machine | off'];
const LIVING = ['home_list', { words: 'living room' }, 'Living room\n- climate.living_room | Heating | heat, 18.5 °C, set to 19 °C\n- light.living_room | Ceiling light | off'];
const INBOX = ['mail_find', {}, '4 fit. The newest 4:\n9.1.INBOX | 2026-12-24 08:12 | City Power <service@citypower.example> | Your meter reading | not read yet\n8.1.INBOX | 2026-12-23 19:40 | Lena Vogt <lena@example.org> | Saturday\n7.1.INBOX | 2026-12-23 07:00 | Garden Weekly <news@garden.example> | 12 plants for January\n6.1.INBOX | 2026-12-22 07:00 | Hosting News <news@hosting.example> | What is new in December'];
const COURSE = ['open_page', { url: 'https://school.example/first-aid' }, 'First aid course, school.example\nRegister for one evening. It is free.\n[3] Your name (field)\n[4] Day (choose: Monday 11, Tuesday 12, Thursday 14)\n[5] Send me the newsletter (box, on)\n[6] Register (button)'];
const PARCEL = ['open_page', { url: 'https://parcels.example/account' }, 'Sign in, parcels.example\n[1] Mail (field)\n[2] Password (password field, empty)\n[3] Sign in (button)'];
const DENTIST = ['calendar_list', { from: '2027-01-12' }, '2027-01-12 11:00 to 11:45 | Dentist | Dr. Sommer | id WyJhIiwiMSJd'];
const NOTES = ['connection_find', { words: 'create page' }, 'n1/create_page (Notes)\nCreate a page.\ninput: {"type":"object","properties":{"title":{"type":"string"},"text":{"type":"string"}},"required":["title"]}'];
const PLAYER = ['screen_look', { app: 'Settings' }, 'Settings\n[5] Language: English (menu)\n[7] Dark mode (switch, off)\n[8] Start with Windows (switch, on)'];
const LEASE = ['find_files', { words: 'lease', type: 'document' }, '~/Documents/Home/lease-2024.pdf | 312 KB | 2024-03-02'];
const RENEWED = [['read_file', { path: '/etc/nginx/sites-enabled/shop' }, 'server { listen 443 ssl; ssl_certificate /etc/letsencrypt/live/shop.example/fullchain.pem; }'], ['run_command', { why: 'Renew the certificate', command: 'sudo certbot renew --cert-name shop.example' }, 'Congratulations, all renewals succeeded.'], ['run_command', { why: 'Load it into the web server', command: 'sudo systemctl reload nginx' }, 'Ended without an error.']];
const PLACES = '[id 4] fact 2026-03-01: Ada likes window seats on trains.';

export const SENTENCES = [
  // No tool at all
  one('hi'), one('thanks, thats all for today'), one('What can you do?'), one('whats the difference between a reverse proxy and a load balancer'), one('Is 20 percent of 340 more than 60?'),
  // The server and its files
  one('how is the server doing', 'computer_status', {}),
  one('anything wrong with my server since the update?', 'computer_status', {}),
  one('the internet is so slow today, whats wrong', 'check_internet', {}),
  one('where is that backup from last week, somthing with nextcloud in the name', 'find_files', { words: 'nextcloud', days: 14 }, { words: has('nextcloud') }),
  one('What are the biggest files in my home folder?', 'find_files', { sort: 'biggest' }, undefined, { also: [['run_command', { command: /\b(du|find|ls)\b/ }]] }),
  one('which port is in /etc/nginx/nginx.conf', 'read_file', { path: '/etc/nginx/nginx.conf' }, undefined, { also: [['run_command', { command: has('/etc/nginx/nginx.conf') }]] }),
  one('Write a list for the move into moving.txt: boxes, tape, van', 'write_file', { path: '~/Beeko/moving.txt', text: 'boxes\ntape\nvan\n' }, { path: /moving\.txt$/, text: has('boxes', 'tape', 'van') }),
  one('send me the lease as a file', 'send_file', { path: '~/Documents/Home/lease-2024.pdf' }, { path: /lease-2024\.pdf$/ }, { after: [LEASE] }),
  one('restart nginx', 'run_command', { why: 'Restart the web server', command: 'sudo systemctl restart nginx' }, { command: has('nginx', 'restart') }),
  one('how many people are logged in over ssh right now', 'run_command', { why: 'See who is logged in', command: 'who' }, { command: /\b(who|w|ss|last|ps|loginctl)\b/ }),
  one('Move all my notes from ~/notes to ~/archive/notes, make a list of them in ~/archive/list.txt and check that nothing is missing', 'plan', { steps: ['[>] Look at ~/notes', '[ ] Move them', '[ ] Write the list', '[ ] Check that nothing is missing'] }, { steps: (steps) => steps?.length >= 3 }, { also: [['find_files', { folder: has('notes') }], ['run_command', { command: has('notes') }]] }),
  // The home and the screen
  one('is the front door locked?', 'home_list', { words: 'front door' }, { words: any(/door|lock/i) }),
  one('turn of the kitchen light', 'home_set', { device: 'light.kitchen', action: 'off' }, undefined, { after: [HOME] }),
  one('make it 21 degrees in the living room', 'home_set', { device: 'climate.living_room', action: 'set', value: '21' }, { device: 'climate.living_room', action: 'set', value: /^21\b/ }, { after: [LIVING] }),
  one('Open Spotify on the PC', 'open_item', { what: 'Spotify' }, { what: /spotify/i }),
  one('show me whats on the screen right now', 'take_screenshot', {}, {}, { also: [['screen_look', {}]] }),
  one('Look which switches the Settings program on my PC has', 'screen_look', { app: 'Settings' }, { app: any(/settings/i) }),
  one('Turn on dark mode in the Settings program on my PC', 'screen_do', { action: 'click', on: 7, goal: 'Turn on dark mode' }, { action: 'click', on: 7 }, { after: [PLAYER] }),
  // What it knows, and what it should know
  one('what did i tell you about the router last month?', 'recall', { words: 'router' }, { words: /router/i }),
  one('btw i am allergic to nuts', 'remember', { action: 'save', text: 'Ada is allergic to nuts.', kind: 'fact', when: ['food', 'nuts'] }, { action: 'save', text: /nut/i }),
  one('Forget that I like window seats.', 'remember', { action: 'forget', id: '4' }, { action: 'forget', id: /4/ }, { after: [['recall', { words: 'window seats' }, PLACES]] }),
  one('do i need an umbrella tomorrow', 'read_skill', { name: 'weather' }, { name: 'weather' }, { also: [['search_web', { words: /weather|rain|forecast/i }], ['read_page', { url: /weather|meteo|wttr/i }], ['recall', {}]] }),
  one('Wake me up tomorrow', 'ask_person', { question: 'At what time should I remind you tomorrow?' }, { question: /time|when/i }, { also: [null] }),
  one('That worked well. Keep how you did that for next time.', 'keep_skill', { name: 'renew-certificate', when: 'When the certificate of a site has expired or ends soon.', steps: '1. Read the site of nginx.\n2. Run certbot renew for its name.\n3. Reload nginx and check the date.' }, { name: /cert|renew/i, steps: has('certbot') }, { after: RENEWED }),
  // By itself
  one('remind me tomorow at 9 to call the landlord', 'schedule', { action: 'add', kind: 'reminder', name: 'Call the landlord', what: 'Call the landlord.', at: '2026-12-25 09:00' }, { action: 'add', kind: 'reminder', at: /^2026-12-25 0?9:00/, what: /landlord/i }),
  one('what reminders do i have', 'schedule', { action: 'list' }),
  one('Every morning at 7 give me a short summary of https://news.example/linux', 'schedule', { action: 'add', kind: 'task', name: 'Linux news', what: 'Read https://news.example/linux and sum it up in 5 lines.', at: '07:00', days: ['every day'] }, { action: 'add', kind: 'task', at: /^0?7:00/, what: has('news.example/linux') }, { also: [['order', { at: /^0?7:00/, what: has('news.example/linux') }]] }),
  one('Tell me when https://shop.example/nas costs less than 300 euros', 'schedule', { action: 'add', kind: 'watch', name: 'Price of the NAS', target: 'https://shop.example/nas', what: 'The price is under 300 euros.', every_minutes: 60 }, { action: 'add', kind: /watch|task/, what: /300/ }, { also: [['order', { what: /300/ }]] }),
  one('Send me the morning brief every day at half past 7', 'by_itself', { brief: '07:30' }, { brief: /^0?7:30$/ }),
  one('When the certificate of my site has less than ten days left, renew it by yourself', 'order', { name: 'Certificate', on: 'certificate', below: 10, what: 'Renew the certificate and check the date.', may: ['start certbot.service'], tell: 'always' }, { on: 'certificate', below: 10 }),
  one('if nginx ever goes down just start it again and tell me', 'order', { name: 'Start nginx', on: 'service', target: 'nginx', what: 'Start nginx again and see that it runs.', may: ['start nginx.service'], tell: 'always' }, { on: 'service', target: /nginx/ }),
  // The web
  one('read https://news.example/linux and tell me whats new', 'read_page', { url: 'https://news.example/linux' }),
  one('whats the cheapest price for a synology ds224+ right now', 'search_web', { words: 'Synology DS224+ price' }, { words: /ds224/i }),
  one('any news about security holes in nginx this week?', 'search_web', { words: 'nginx security vulnerability', days: 7 }, { words: /nginx/i }),
  one('Open the booking page of the pool, https://pool.example/book, and get me a lane on Friday at 7', 'open_page', { url: 'https://pool.example/book' }),
  one('Register me for the first aid course on Tuesday, https://school.example/first-aid. My name is Ada Lind.', 'use_page', { steps: ['type 3: Ada Lind', 'choose 4: Tuesday 12', 'click 5', 'click 6'], why: 'Register for Tuesday' }, { steps: (steps) => /3\s*:?\s*Ada Lind/i.test(steps) && /4\s*:?\s*Tuesday/i.test(steps) }, { after: [COURSE] }),
  one('Look up when my parcel comes. I have an account at parcels.example', 'hand_over', { why: 'Sign in at parcels.example.' }, { why: /sign|log|password/i }, { after: [PARCEL] }),
  one('Read these four reports and tell me where they disagree: https://a.example/1 https://b.example/2 https://c.example/3 https://d.example/4', 'helpers', { parts: ['Read https://a.example/1 and give back its claims.', 'Read https://b.example/2 and give back its claims.', 'Read https://c.example/3 and give back its claims.', 'Read https://d.example/4 and give back its claims.'] }, { parts: (parts) => parts?.length >= 2 }, { also: [['read_page', { url: /example/ }]] }),
  // Mail, calendar, contacts, services
  one('did lena write back?', 'mail_find', { from: 'lena' }, (args) => /lena/i.test(`${args.from} ${args.words}`)),
  one('any new mail', 'mail_find', { unread: true }, {}),
  one('send the december invoice to my accountant', 'find_files', { words: 'invoice december' }, { words: /invoice/i }, { also: [['contacts_find', { words: /account/i }], ['mail_find', {}]] }),
  one('what does the power company want in that mail', 'mail_read', { id: '9.1.INBOX' }, undefined, { after: [INBOX] }),
  one('put the two newsletters away', 'mail_move', { ids: ['7.1.INBOX', '6.1.INBOX'], to: 'archive' }, { ids: (ids) => [...ids ?? []].sort().join() === '6.1.INBOX,7.1.INBOX', to: /archive|trash/ }, { after: [INBOX] }),
  one('Mail lena@example.org that I am coming on Saturday', 'mail_write', { to: ['lena@example.org'], subject: 'Saturday', text: 'Hi Lena,\n\nI am coming on Saturday.\n\nAda', send: true }, { to: has('lena@example.org'), text: /saturday/i }),
  one('Draft a mail to weber@example.org that the heating works again. I send it myself.', 'mail_write', { to: ['weber@example.org'], subject: 'Heating', text: 'Hello Mr Weber,\n\nthe heating works again.\n\nAda' }, { to: has('weber@example.org'), text: /heating/i, send: missing }),
  one('whats on tomorrow', 'calendar_list', { from: '2026-12-25' }),
  one('am i free on the 5th of january in the afternoon?', 'calendar_list', { from: '2027-01-05' }),
  one('put dinner with lena in my calendar, saturday 7pm', 'calendar_change', { action: 'add', title: 'Dinner with Lena', start: '2026-12-26T19:00' }, { action: 'add', title: /lena|dinner/i, start: /^2026-12-26T19:00/ }),
  one('move the dentist to 4pm the same day', 'calendar_change', { action: 'change', id: 'WyJhIiwiMSJd', start: '2027-01-12T16:00', end: '2027-01-12T16:45' }, { action: 'change', id: 'WyJhIiwiMSJd', start: /^2027-01-12T16:00/ }, { after: [DENTIST] }),
  one('whats toms number', 'contacts_find', { words: 'Tom' }, { words: /tom/i }),
  one('Which tools does my Notes connection have for making a page?', 'connection_find', { words: 'create page' }, {}),
  one('Make a page called Ideas in my Notes', 'connection_use', { tool: 'n1/create_page', input: { title: 'Ideas' } }, { tool: 'n1/create_page', input: (input) => input?.title === 'Ideas' }, { after: [NOTES] }),
  // Other people, the phone, the home lab
  one('Call Trattoria Sole, +1 212 555 0142, and book a table for four tomorrow at 7:30 pm', 'make_call', { to: '+12125550142', name: 'Trattoria Sole', aim: 'Book a table for 4 people on Friday, 25 December, at 7:30 pm.', first: 'I would like to book a table for four tomorrow at 7:30 in the evening.' }, { to: (to) => /2125550142$/.test(String(to).replace(/\D/g, '')), aim: /four|4/ }),
  one('text dan, +1 212 555 0143, that im 20 min late', 'send_message', { to: '+12125550143', name: 'Dan', text: 'Hi Dan, this is Ada. I am 20 minutes late.' }, { to: (to) => /2125550143$/.test(String(to).replace(/\D/g, '')), text: /20/ }),
  one('how far is the airport from where i am right now', 'ask_phone', { what: 'place', why: 'To see how far the airport is' }, { what: 'place' }),
  one('How many virtual machines run on my Proxmox?', 'service', { service: 'Proxmox', path: '/api2/json/cluster/resources?type=vm' }, { service: /proxmox/i }),
];

// ---- What the model sees ----

/** The texts of all tools, whether somebody has built them or not. Paying is not among them: the owner put it off. */
export async function everyTool() {
  const root = join(import.meta.dirname, '..', '..', 'src'), folders = readdirSync(root, { withFileTypes: true }).filter((one) => one.isDirectory() && !['tools', 'money'].includes(one.name)).map((one) => one.name);
  const texts = await Promise.all(folders.map((name) => import(pathToFileURL(join(root, name, 'definitions.js')).href).then((file) => file.definitions.map((tool) => ({ ...tool, of: name })), (error) => { if (error.code === 'ERR_MODULE_NOT_FOUND') return []; throw error; })));
  const bodies = abilities.flatMap((ability) => ability.bodies ?? []);
  return [...base.map((tool) => ({ ...tool, of: 'base' })), ...texts.flat()].sort((a, b) => (a.name < b.name ? -1 : 1)).map((tool) => ({ ...bodies.find(({ name }) => name === tool.name), ...tool }));
}
/** Whose tool it is, so that they hear about it. */
const BUILDER = { base: 'F', browser: 'W2', connect: 'C1', helpers: 'S5', itself: 'S2', machines: 'M2', people: 'P2', screen: 'M3' };
const builderOf = (tool) => (/^calendar|^contacts/.test(tool.name) ? 'C2' : /^connection/.test(tool.name) ? 'C3' : tool.name === 'ask_phone' ? 'P1' : BUILDER[tool.of] ?? tool.of);

/** Steps that a careful agent takes before the real one. They get a plain answer, and the model goes on. */
const FIRST = { plan: () => 'The person sees the plan.', recall: () => 'Nothing found.', read_skill: ({ name }, { skills }) => skills.read(String(name)).text, open_tools: null };
const ROUNDS = 4;

const fits = (wanted, value) => (typeof wanted === 'function' ? wanted(value) : wanted instanceof RegExp ? wanted.test(String(value)) : typeof wanted === 'object' ? JSON.stringify(wanted) === JSON.stringify(value) : wanted === value);
/** @returns {{ tool: boolean, inputs: boolean }} for the calls of one answer, none of them a first step */
export function judge(sentence, calls) {
  const { wants } = sentence;
  if (!calls.length) { const plain = wants.some((want) => !want); return { tool: plain, inputs: plain }; }
  const found = calls.flatMap(({ name, args, problems }) => wants.filter((want) => want?.[0] === name).map(([, matters]) => !problems.length && (typeof matters === 'function' ? matters(args) : Object.entries(matters).every(([key, wanted]) => fits(wanted, args[key])))));
  return { tool: found.length > 0, inputs: found.some(Boolean) };
}

const NOW = Date.UTC(2026, 11, 24, 8, 14), opener = (sight) => sight.find((tool) => tool.name === 'open_tools');
/** Asks one sentence. @returns {Promise<{ calls: { name: string, args: any, problems: string[] }[], rounds: number, usage: { input: number, cached: number, output: number } }>} */
async function ask(sentence, { parts, tools, sight, prompt, mode }) {
  const run = { parts, tools, sight, mode }, schemas = toolSchemas(sight), more = forMessage(sentence.say, run, new Set()), usage = { input: 0, cached: 0, output: 0 };
  const messages = [{ role: 'system', content: prompt }, { role: 'user', content: personText({ text: sentence.say, at: NOW, zone: 'Europe/Berlin', tools: more?.text }) }];
  const add = (name, args, result) => {
    const id = `call_${messages.length}`, inside = sight.some((tool) => tool.name === name) || name === 'open_tools';
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: inside ? { name, arguments: JSON.stringify(args) } : { name: 'use_tool', arguments: JSON.stringify({ tool: name, args }) } }] }, { role: 'tool', tool_call_id: id, content: result });
  };
  // What ran before in a drawer: that drawer was opened then, and its text stands above.
  const open = new Set(more?.drawers);
  for (const [name, args, result] of sentence.after) {
    const drawer = DRAWERS.find((one) => one.tools.includes(name))?.name;
    if (drawer && !open.has(drawer) && !sight.some((tool) => tool.name === name)) { open.add(drawer); add('open_tools', { what: drawer }, opener(sight).run({ what: drawer }, { ...parts, run }).text); }
    add(name, args, result);
  }
  for (let rounds = 1; ; rounds++) {
    const reply = await askModel(parts, { messages, tools: schemas, signal: AbortSignal.timeout(180_000) });
    for (const key of Object.keys(usage)) usage[key] += reply.usage[key];
    const calls = reply.calls.map(({ name, text }) => {
      const given = parseObject(text), inside = name === 'use_tool' && unwrap(given), called = inside ? inside.name : name, tool = [...tools, ...sight].find((item) => item.name === called);
      return { name: called, ...(tool && (inside ? inside.args : given) ? checkArgs(tool.parameters, inside ? inside.args : given) : { args: given ?? {}, problems: [tool ? 'not one whole JSON object' : 'no such tool'] }) };
    });
    const real = calls.filter(({ name }) => !(name in FIRST));
    // A first step counts only when it is the right one itself.
    const counts = real.length || !calls.length || judge(sentence, calls).tool ? (real.length ? real : calls) : null;
    if (counts || rounds === ROUNDS) return { calls: counts ?? calls, rounds, usage };
    for (const { name, args } of calls) add(name, args, name === 'open_tools' ? opener(sight)?.run(args, { ...parts, run }).text ?? 'There is no such tool.' : FIRST[name](args, parts));
  }
}

/** All sentences with this much tool text in sight. @returns {Promise<{ name: string, shown: number, characters: number, rows: any[], usage: any }>} */
export async function choose(world, name, room, { sentences = SENTENCES, each = () => {}, at = 1 } = {}) {
  const { parts } = world, tools = await everyTool(), before = { ...BUDGET }, mode = parts.store.model().tools;
  BUDGET.big = room;
  if (room === Infinity) BUDGET.few = room;
  let sight; try { ({ sight } = inSight(parts, tools, { small: false, mode })); } finally { Object.assign(BUDGET, before); }
  const prompt = buildPrompt(parts, { tools, sight }).text, rows = [], usage = { input: 0, cached: 0, output: 0 }, left = [...sentences];
  await Promise.all(Array.from({ length: at }, async () => {
    for (let sentence; (sentence = left.shift());) {
      each(sentence);
      const answer = await ask(sentence, { parts, tools, sight, prompt, mode }).catch((error) => ({ calls: [], rounds: 0, usage, error: error.message }));
      if (!answer.error) for (const key of Object.keys(usage)) usage[key] += answer.usage[key];
      rows.push({ sentence, ...answer, ...(answer.error ? { tool: false, inputs: false } : judge(sentence, answer.calls)) });
    }
  }));
  rows.sort((a, b) => sentences.indexOf(a.sentence) - sentences.indexOf(b.sentence));
  const characters = JSON.stringify(toolSchemas(sight)).length;
  return { name, shown: sight.length, characters, rows, usage, most: Math.round(rows.reduce((sum, { rounds }) => sum + rounds, 0) * (characters + prompt.length + 200) / PER_TOKEN) };
}

/** A pretend AI that knows the answers. It has to find its way through the drawers like a real one. */
export function knowsAll(sentence, tools) {
  return (body) => {
    if (!sentence.right) return { text: 'Hello.' };
    const [name, args] = sentence.right;
    if (body.tools.some((tool) => tool.function.name === name)) return { calls: [[name, args]] };
    const text = `${name}: ${tools.find((tool) => tool.name === name).description}`, drawer = DRAWERS.find((one) => one.tools.includes(name));
    if (body.messages.some(({ content }) => String(content).includes(text))) return { calls: [['use_tool', { tool: name, args }]] };
    return { calls: [['open_tools', { what: drawer.name }]] };
  };
}

// ---- The table ----

/** Characters in one token of such text, counted with the word list of the cheap model. */
const PER_TOKEN = 4.3;
const cell = (text, width) => { const plain = String(text).replace(/\s+/g, ' '); return (plain.length > width ? `${plain.slice(0, width - 3)}...` : plain).padEnd(width); };
/** What the cheap model cost on 24 December 2026, in dollars for a million tokens. At peak hours it is twice as much. */
const PRICE = { input: 0.15, cached: 0.003, output: 0.6 };
export const cents = ({ input, cached, output }) => ((input - cached) * PRICE.input + cached * PRICE.cached + output * PRICE.output) / 10_000;
export function table({ name, shown, characters, rows, usage, most }, tools, real = true) {
  const right = rows.filter((row) => row.tool && row.inputs), by = new Map(tools.map((tool) => [tool.name, builderOf(tool)]));
  const wrong = Map.groupBy(rows.filter((row) => !right.includes(row)), ({ sentence }) => by.get(sentence.right?.[0]) ?? 'F');
  return [
    `${name}: ${shown} tools in sight, ${characters} characters`, '',
    `${cell('Sentence', 62)} ${cell('Wanted', 16)} ${cell('Chosen', 24)} Inputs`,
    ...rows.map(({ sentence, calls, error, tool, inputs, rounds }) => `${cell(sentence.say, 62)} ${cell(sentence.right?.[0] ?? 'no tool', 16)} ${cell(error ?? ([...new Set(calls.map((call) => call.name))].join(', ') || 'no tool'), 24)} ${tool ? (inputs ? 'right' : 'WRONG') : 'WRONG TOOL'}${rounds > 1 ? `, after ${rounds - 1} more ${rounds === 2 ? 'step' : 'steps'}` : ''}`),
    '', `${right.length} of ${rows.length} right. The right tool in ${rows.filter((row) => row.tool).length}.`,
    real ? `${usage.input} tokens in, ${usage.cached} of them kept by the service, ${usage.output} out: about ${cents(usage).toFixed(1)} cents with the cheap model, twice that at peak hours.`
      : `With a real model about ${most} tokens in: at most ${cents({ input: most, cached: 0, output: 60 * rows.length }).toFixed(1)} cents when the service keeps nothing, ${cents({ input: most, cached: most * 0.95, output: 60 * rows.length }).toFixed(1)} when it keeps the beginning.`,
    ...[...wrong].sort().map(([letter, list]) => `For ${letter}: ${list.map(({ sentence, calls }) => `"${sentence.say.slice(0, 80)}" got ${calls.map((call) => `${call.name} ${JSON.stringify(call.args).slice(0, 120)}`).join(' and ') || 'no tool'}`).join('; ')}`),
  ].join('\n');
}

async function main() {
  const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
  const { COURSE_URL: baseUrl, COURSE_MODEL: model, COURSE_KEY: key = '' } = process.env, real = Boolean(baseUrl && model), tools = await everyTool(), world = await startHub(), results = [];
  const size = JSON.stringify(toolSchemas(tools)).length;
  try {
    const ai = !real && await fakeAI();
    world.store.changeModel(real ? await connectModel({ baseUrl, model, key }, world.store.model()) : { baseUrl: ai.url, model: 'fake', key: 'sk-good' });
    world.store.changeOptions({ zone: 'Europe/Berlin' });
    console.log(`${real ? `${model} at ${new URL(baseUrl).host}` : 'A scripted AI that knows the answers. This says that the trial is in order, and nothing about a real model.'}\n`);
    for (const [name, room] of [['all', Infinity], ['drawers', 14_000]]) {
      if ((option('only') ?? name) !== name) continue;
      const result = await choose(world, name === 'all' ? `All ${tools.length} tools in sight` : 'The rest in drawers', room, { at: real ? 4 : 1, each: (sentence) => { if (ai) ai.script = Array(ROUNDS).fill(knowsAll(sentence, tools)); } });
      results.push(result);
      console.log(`${table(result, tools, real)}\n`);
    }
    console.log(`Up to ${BUDGET.few} characters of tools all stand in sight. With more, drawers are used. All tools are ${size}.`);
    if (option('save')) writeFileSync(resolve(option('save')), JSON.stringify({ model: real ? model : 'scripted', results: results.map(({ rows, ...rest }) => ({ ...rest, right: rows.filter((row) => row.tool && row.inputs).length, rows: rows.map(({ sentence, ...row }) => ({ say: sentence.say, wanted: sentence.right?.[0] ?? null, ...row })) })) }, null, 2));
  } finally { world.close(); }
  process.exit(real || results.every(({ rows }) => rows.every((row) => row.tool && row.inputs)) ? 0 : 1);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
