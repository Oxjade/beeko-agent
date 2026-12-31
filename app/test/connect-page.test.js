// The pages for mail, calendar, files and services without a screen: what an address needs, which field an error is about, the words of the rows, and the made-up server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';
import { examples } from './examples/connect.js';
import { checkToPhone } from './shapes.js';

paper();
const { calendarNeeds, fieldFor, mailNeeds, needsNow, signInAt } = await import('../src/pages/connection.js');
const { isProgram, KINDS, kindOf, lineOf, linesOf, LOOK, named, needs, RIGHTS, sortOf, stateOf, waits } = await import('../src/pages/parts/connect.js');
const { saidBy } = await import('../src/pages/service.js');
const { hears, stories } = await import('../src/demo/connect.js');
const { checkFromPhone } = await import('../../shared/from-phone.js');

test('a mail address says what the page asks for next', () => {
  for (const [address, way, name] of [
    ['ada@gmail.com', 'known', 'Google'], [' Ada@GoogleMail.com ', 'known', 'Google'], ['ada@icloud.com', 'known', 'Apple'], ['ada@me.com', 'known', 'Apple'], ['ada@fastmail.fm', 'known', 'Fastmail'],
    ['ada@outlook.com', 'closed'], ['ada@hotmail.co.uk', 'closed'], ['ada@live.de', 'closed'],
    ['', 'open'], ['ada', 'open'], ['ada@', 'open'], ['ada@example', 'open'], ['ada@example.', 'open'], ['two words@example.org', 'open'], ['ada@b@example.org', 'open'],
    ['ada@example.org', 'own'], ['ada@notgmail.com', 'own'], ['ada@gmail.com.evil.test', 'own'], ['ada@myoutlook.com', 'own'],
  ]) { const found = mailNeeds(address); assert.deepEqual([found.way, found.name], [way, name], address); }
  assert.deepEqual(mailNeeds('Ada@Example.org'), { way: 'own', imap: 'imap.example.org', smtp: 'smtp.example.org' });
  assert.equal(mailNeeds('ada@live.com').why, 'Microsoft accepts no password here. Beeko cannot connect this mailbox yet.');
});

test('a calendar takes a mail address or the address of a server, and says at once what it cannot connect', () => {
  assert.deepEqual(calendarNeeds('ada@icloud.com'), { way: 'known', name: 'Apple', server: 'https://caldav.icloud.com', user: 'ada@icloud.com' });
  assert.deepEqual(calendarNeeds('ada@fastmail.com'), { way: 'known', name: 'Fastmail', server: 'https://caldav.fastmail.com', user: 'ada@fastmail.com' });
  assert.deepEqual(calendarNeeds('ada@example.org'), { way: 'own', server: 'https://example.org', user: 'ada@example.org' });
  for (const text of ['ada@gmail.com', 'https://calendar.google.com/calendar/u/0', 'google.com', 'apidata.googleusercontent.com.google.com']) assert.match(calendarNeeds(text).why ?? '', /^Google accepts no password for calendars/, text);
  for (const text of ['ada@outlook.com', 'https://outlook.office365.com/x', 'outlook.com']) assert.match(calendarNeeds(text).why ?? '', /^Microsoft accepts no password here/, text);
  for (const text of ['cloud.example.org', 'https://cloud.example.org/remote.php/dav', 'http://192.168.1.20:5232/ada/', 'notgoogle.com', 'https://cloud.example.org/dav/ada@example.org/']) assert.deepEqual(calendarNeeds(text), { way: 'own' }, text);
  for (const text of ['', '  ', 'ada@', 'ada@example']) assert.deepEqual(calendarNeeds(text), { way: 'open' }, text);
});

test('what the server found out takes the place of the guess, and only what nobody found has to come from the person', () => {
  const guess = mailNeeds('ada@shop.example'), found = { way: 'found', name: 'Gmail', says: 'Google wants an app password.', app: true, imap: 'imap.gmail.com:993', smtp: 'smtp.gmail.com:465' };
  assert.deepEqual(needsNow(guess, null), guess);
  const now = needsNow(guess, found); assert.deepEqual([now.way, now.imap, now.app, now.looked], ['known', 'imap.gmail.com:993', true, true]);
  const byHand = needsNow(guess, found, true); assert.deepEqual([byHand.way, byHand.imap, byHand.says, byHand.sure], ['own', 'imap.gmail.com:993', undefined, true]);
  const none = needsNow(guess, { way: 'none' }); assert.deepEqual([none.way, none.imap, none.sure], ['own', 'imap.shop.example', false]);
  assert.deepEqual(needsNow(guess, { way: 'closed', says: 'Proton gives mail only to its own apps.' }), { way: 'closed', why: 'Proton gives mail only to its own apps.' });
  assert.deepEqual(needsNow(mailNeeds('ada@gmail.com'), found).name, 'Google', 'what the phone knows itself needs no look');
});

test('an error stands at the field that is meant', () => {
  const servers = { imap: 'imap.example.org:993', smtp: 'smtp.example.org' }, one = { imap: 'mail.example.org', smtp: 'mail.example.org' };
  for (const [error, field, fields] of [
    ['imap.example.org did not accept this password.', 'password', servers], ['smtp.example.org did not accept this password.', 'password', servers], ['The mail server did not accept this name and password.', 'password', servers],
    ['imap.example.org did not answer.', 'imap', servers], ['The certificate of smtp.example.org is not valid.', 'smtp', servers], ['There is no mail server at Imap.Example.org.', 'imap', servers], ['mail.example.org did not answer.', 'imap', one],
    ['There is room for 20 connections.', 'address', servers], ['cloud.example.org did not answer.', 'address', undefined], ['This service did not say which tools it has.', 'address', undefined],
    ['This needs an address with HTTPS for your server. Set one up, or use a key instead.', 'password', undefined],
  ]) assert.equal(fieldFor(error, fields), field, error);
});

test('a service can only send the person to a web page to sign in', () => {
  assert.equal(signInAt('https://login.notes.example:8443/authorize?state=a'), 'login.notes.example:8443');
  assert.equal(signInAt('http://notes.local:3000/authorize'), 'notes.local:3000', 'a service at home');
  for (const url of ['http://notes.example/authorize', 'javascript:alert(1)', 'data:text/html,x', 'intent://x', 'beeko://pair', 'file:///etc/passwd', 'nothing', '']) assert.equal(signInAt(url), null, url);
  assert.equal(signInAt('https://notes.example@evil.test/authorize'), 'evil.test', 'the name before the @ is no address');
});

test('the rows say what is there, and what can be connected', () => {
  const [some, none, more] = examples.filter(({ type }) => type === 'connections').map(({ connections }) => linesOf(connections));
  assert.deepEqual(none.map(({ id, title, text, open }) => [id, title, text, open]), KINDS.map(([kind, title, text]) => [kind, title, text, { kind }]));
  assert.deepEqual(some.map(({ id, title, text, needs: what }) => [id, title, text, what]), [
    ['mail', 'Mail', 'ada@example.org, reads and drafts', ''], ['more-mail', 'Another mailbox', '', ''], ['calendar', 'Calendar and contacts', 'cloud.example.org, reads', 'The password was not accepted.'], ['more-calendar', 'Another calendar', '', ''], ['files', 'Files', 'A folder in Nextcloud or another WebDAV server', ''],
    ['c3', 'Notes', 'notes.example', '1 tool waits for your yes.'], ['tools', 'Another online service', 'Notion, GitHub and others with MCP. Not yet tried with a real account.', ''],
  ]);
  assert.deepEqual(some.map(({ open }) => open), [{ id: 'c1' }, { kind: 'mail' }, { id: 'c2' }, { kind: 'calendar' }, { kind: 'files' }, { id: 'c3' }, { kind: 'tools' }]);
  assert.deepEqual(more.slice(2, 5).map(({ text }) => text), ['cloud.example.org, reads and changes', '', 'A program on atlas, 1 tool']);
  assert.deepEqual(waits(examples[2].connections[1]).map(({ name }) => name), ['share'], 'nobody can agree to a tool with the name of one of Beeko\'s own');
  const three = linesOf([1, 2, 3].map((n) => ({ id: `m${n}`, kind: 'mail', name: 'Mail', text: `${n}@example.org`, may: 'read' }))); assert.equal(new Set(three.map(({ id }) => id)).size, 7, 'two mailboxes are two rows');
  assert.deepEqual([three[3].title, three[3].open], ['Another mailbox', { kind: 'mail' }], 'and there is a way to one more');
});
test('what can be added has a plus, next to what is there', () => {
  const signsOf = (connections) => linesOf(connections).map(({ icon }) => icon), service = { id: 's', kind: 'tools', name: 'Notes', text: 'notes.example', may: 'send' };
  assert.deepEqual([signsOf([]).at(-1), signsOf([service]).at(-1)], ['link', 'plus']);
});
test('the page of one says where it is', () => {
  const said = (kind, name, text) => stateOf({ kind, name, text });
  assert.equal(said('mail', 'Mail', 'ada@example.org'), 'Connected');
  assert.equal(said('tools', 'Notes', 'mcp.notes.example'), 'Connected, at mcp.notes.example'); assert.equal(said('tools', 'notes.example', 'notes.example'), 'Connected');
  assert.equal(said('tools', 'Knowledge graph', 'A program on atlas'), 'Connected, a program on atlas');
  for (const text of ['notes.example', 'localhost:3000', '[::1]:3000', '192.168.1.20:8123']) assert.equal(isProgram({ kind: 'tools', text }), false, text);
  assert.equal(isProgram({ kind: 'tools', text: 'A program on your\u00A0server' }), true);
});
test('a service at home stands with the machines, and not here too', () => {
  assert.deepEqual(linesOf([{ id: 'h', kind: 'home', name: 'Proxmox', text: 'pve.example', may: 'read' }]).map(({ id }) => id), ['mail', 'calendar', 'files', 'tools']);
});
test('a newer server may have a kind or a right that is not known here', () => {
  const one = { id: 'x', kind: 'fridge', name: 'Fridge', text: 'fridge.example', may: 'open' };
  assert.equal(lineOf(one), 'fridge.example'); assert.equal(kindOf('fridge')[0], 'tools'); assert.equal(linesOf([one]).length, 5); assert.equal(needs(one), ''); assert.deepEqual(waits(one), []);
  assert.equal(lineOf({ id: 'y', kind: 'mail', name: 'Mail', text: 'ada@example.org', may: 'all' }), 'ada@example.org');
});
test('each right has one sentence, and none promises more than the server keeps to', () => {
  for (const [kind, steps] of Object.entries(RIGHTS)) {
    assert.deepEqual(steps.map(([may]) => may), kind === 'files' ? ['read', 'draft'] : ['read', 'draft', 'send'], kind);
    for (const [, name, text] of steps) { assert.match(text, /^Beeko .+\.$/, name); assert.ok(text.length < 90, text); assert.match(named({ name: 'Toni' }, text), /^Toni (?!.*Beeko)/); }
  }
});

test('a service: what its tools do, what is left out, and what stands in its row while it is down', () => {
  const [one] = examples.filter(({ type }) => type === 'connections').at(-1).connections;
  assert.deepEqual(one.tools.map(sortOf), ['reads', 'changes', 'deletes', 'odd']); assert.equal(sortOf({ ...one.tools[3], on: true, state: 'ok' }), 'reads', 'the person switched it on'); assert.equal(sortOf({ reads: true }), 'reads'); assert.equal(sortOf({ does: 'flies' }), 'changes', 'an older or a newer server');
  assert.deepEqual(waits(one), [], 'what is left out waits for nobody'); assert.equal(needs(one), 'It does not answer right now.'); assert.equal(lineOf(one), 'api.githubcopilot.com, 1 tool', 'only what may be used counts'); assert.equal(lineOf({ ...one, may: 'send' }), 'api.githubcopilot.com, 3 tools');
  assert.deepEqual(LOOK.map(([may]) => may), ['read', 'send']); for (const [, , text] of LOOK) assert.ok(text.startsWith('Beeko ') && text.length < 90);
  const [, , , last] = KINDS; assert.match(last[2], /Not yet tried/, 'nobody is told that these work');
});
test('what a tool asks for is written in plain words, and no letter that the AI reads is lost', () => {
  const text = 'Writes an issue.\nUse it with care.\n- repo (text, needed): Repository name\n- state (one of open, closed)\n- labels (list of text): Names (as they are there)\n- more (as this schema: {"type":"object","a":"(b)"}, needed)';
  const { words, asks } = saidBy(text); assert.deepEqual(words, ['Writes an issue.', 'Use it with care.']);
  assert.deepEqual(asks.map(({ name, kind, needed, about }) => [name, kind, needed, about]), [['repo', 'text', true, 'Repository name'], ['state', 'one of open, closed', false, ''], ['labels', 'list of text', false, 'Names (as they are there)'], ['more', 'as this schema: {"type":"object","a":"(b)"}', true, '']]);
  for (const odd of ['', 'One line.', '- repo (text, needed)', 'Words.\n- half (text', 'Words.\n- x (something else)']) { const said = saidBy(odd); assert.equal(said.words.join('\n'), odd); assert.deepEqual(said.asks, []); }
});

// ---- The made-up server ----

/** What demo.js gives the files in demo/, with the strict check of every message. */
function server({ facts = [{}] } = {}) {
  const told = [];
  return { world: { facts }, told, at: () => Date.UTC(2026, 11, 24, 9), tell(message) { checkToPhone(message); told.push(message); }, last: () => told.at(-1) };
}
const say = (demo, message) => { const { message: checked, error } = checkFromPhone(message); assert.ok(checked, error); hears[message.type](demo, checked); };

test('the demo connects, changes and disconnects as a real server does', async () => {
  const demo = server();
  say(demo, { type: 'getConnections' });
  assert.deepEqual(demo.last().connections.map(({ kind }) => kind), ['mail', 'calendar', 'tools']);
  const before = JSON.stringify(demo.last());
  say(demo, { type: 'setConnection', id: 'demo-mail', may: 'draft' }); assert.equal(demo.last().connections[0].may, 'draft');
  say(demo, { type: 'setConnection', id: 'demo-notes', accept: true }); assert.deepEqual(waits(demo.last().connections[2]), []); assert.ok(!JSON.stringify(demo.last()).includes('"was"'));
  say(demo, { type: 'setConnection', id: 'demo-notes', tool: 'search', on: false }); assert.deepEqual(demo.last().connections[2].tools.map(({ on }) => on), [false, true, true]);
  say(demo, { type: 'setConnection', id: 'demo-mail', remove: true }); assert.equal(demo.last().connections.length, 2);
  say(demo, { type: 'setConnection', id: 'demo-mail', may: 'send' }); assert.equal(demo.last().error, 'That connection is already gone.');
  say(demo, { type: 'setConnection', id: undefined, kind: 'files', address: 'https://cloud.example.org/dav', user: 'ada', password: 'x' }); await pass(2000);
  assert.deepEqual(lineOf(demo.last().connections.at(-1)), 'cloud.example.org, reads and changes');
  say(demo, { type: 'setConnection', kind: 'mail', address: 'ada@example.org' }); await pass(2000); assert.equal(demo.last().error, 'Enter the password.');
  say(demo, { type: 'setConnection', kind: 'tools', tested: 'memory' }); await pass(2000); const graph = demo.last().connections.at(-1); assert.equal(graph.name, 'Knowledge graph'); assert.equal(waits(graph).length, 2, 'nothing is used before the person has looked at it');
  say(demo, { type: 'setConnection', id: graph.id, accept: true }); assert.deepEqual(waits(demo.last().connections.at(-1)), []);
  say(demo, { type: 'setConnection', kind: 'tools', address: 'https://mcp.tasks.example/mcp' }); await pass(2000); assert.equal(demo.last().connections.at(-1).name, 'tasks.example');
  say(demo, { type: 'setConnection', kind: 'tools', tested: 'notion' }); await pass(2000); assert.deepEqual([demo.last().connections.at(-1).name, demo.last().connections.at(-1).text], ['Notion', 'mcp.notion.example']);
  const again = server(); say(again, { type: 'getConnections' }); assert.equal(JSON.stringify(again.last()), before, 'another start of the demo begins anew');
  const fresh = server({ facts: [] }); say(fresh, { type: 'getConnections' }); assert.deepEqual(fresh.last().connections, []);
});

/** Plays a story and writes down what the person would see. yes: to each card. change: the words they put on the first one. */
function play(words, { yes = true, change, demo = server() } = {}) {
  const seen = { cards: [], steps: [], text: '', outside: false }, story = stories.find(([fits]) => fits.test(words))?.[1];
  assert.ok(story, words);
  const me = {
    world: demo.world, at: demo.at, tell: demo.tell, outside: () => { seen.outside = true; }, check: () => {}, plan: () => () => {},
    step: (verb, text) => { checkToPhone({ type: 'step', id: 'm', step: { id: 's', verb, text, state: 'open', at: 1, where: 'web' } }); seen.steps.push(text); return (state, done) => seen.steps.splice(seen.steps.lastIndexOf(text), 1, done); },
    * write(text) { seen.text += text; yield 1; },
  }, run = story(me, words);
  for (let next = run.next(), n = 0; !next.done; n++) {
    assert.ok(n < 100, 'it does not end');
    if (typeof next.value === 'number') { next = run.next(); continue; }
    const card = { id: 'k', kind: 'allow', at: 1, expires: 9, ...next.value }; checkToPhone({ type: 'ask', card }); seen.cards.push(card);
    next = run.next(change && seen.cards.length === 1 ? { yes: false, outcome: 'change', text: change } : { yes, outcome: yes ? 'once' : 'no' });
  }
  return seen;
}
test('the demo shows the mail, the newsletters, an answer and an appointment', () => {
  const demo = server(), ask = (words, more) => play(words, { demo, ...more });
  const mail = ask('What matters in my mail today?'); assert.match(mail.text, /Lena/); assert.equal(mail.outside, true); assert.deepEqual(mail.cards, []);
  assert.match(ask('Put the newsletters into the archive', { yes: false }).text, /stay in your inbox/);
  const news = ask('Put the newsletters into the archive'); assert.equal(news.cards[0].title, 'Move 2 mails to Archive?'); assert.equal(news.cards[0].exact.split('\n').length, 2); assert.match(news.text, /in the archive now/);
  assert.deepEqual(ask('Put the newsletters into the archive').cards, [], 'they are gone now');
  const [card] = ask('Answer Lena that Friday at 7 works').cards;
  assert.deepEqual([card.title, card.serious, card.detail], ['Send this mail to lena@example.org?', true, 'It goes out from ada@example.org and cannot be taken back.']); assert.match(card.exact, /^To: lena@example\.org\nSubject: .+\n\n[^]+Ada$/);
  assert.match(ask('Answer Lena', { yes: false }).text, /did not send it/);
  const [first, second] = play('Answer Lena', { demo, change: 'Only the first word is wrong.' }).cards; assert.ok(first.exact.endsWith(first.edit)); assert.match(second.exact, /\n\nOnly the first word is wrong\.$/); assert.equal(second.edit, 'Only the first word is wrong.');
  assert.doesNotMatch(ask('What is on this week?').text, /Dinner/);
  assert.equal(ask('Add dinner with Lena on Friday at 7').cards[0].title, 'Add "Dinner with Lena" to your calendar?');
  assert.match(ask('What is on this week?').text, /Dinner with Lena/);
  assert.equal(ask('Write into my notes: buy flowers').cards[0].exact, 'title: buy flowers\ntext: buy flowers');
  assert.match(ask('What is new in my files?').text, /not connected/); demo.world.connections = [...demo.world.connections, { id: 'f', kind: 'files', name: 'Files', text: 'cloud.example.org', may: 'draft' }]; assert.match(ask('What is new in my files?').text, /Three files are new/);
});
test('the demo keeps to the rights the person gave, and says what is missing', () => {
  const demo = server(), ask = (words) => play(words, { demo });
  say(demo, { type: 'setConnection', id: 'demo-mail', may: 'draft' }); let seen = ask('Answer Lena'); assert.deepEqual(seen.cards, []); assert.match(seen.text, /I did not send it/);
  say(demo, { type: 'setConnection', id: 'demo-mail', may: 'read' }); assert.match(ask('Answer Lena').text, /may only read/);
  say(demo, { type: 'setConnection', id: 'demo-mail', remove: true }); say(demo, { type: 'setConnection', id: 'demo-calendar', remove: true });
  for (const words of ['What matters in my mail today?', 'Put the newsletters into the archive', 'Answer Lena', 'What is on this week?', 'Add dinner with Lena on Friday at 7']) { seen = ask(words); assert.match(seen.text, /not connected.*under Connections/, words); assert.deepEqual([seen.cards, seen.steps], [[], []], words); }
});
test('what the demo already could is not taken by these stories', () => {
  for (const words of ['Remind me every Friday to answer my mail', 'Every morning, look at my inbox', 'Server status', 'Delete the old backups', 'Show me the logs', 'Restart nginx', 'What do you remember?', 'Turn off the lights', 'Draw me a map of my network', 'Find the backup report', 'Which files take the most room?']) assert.equal(stories.find(([fits]) => fits.test(words)), undefined, words);
});
