// Every example sentence that the website shows gets a fitting answer in the website's own demo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pass } from './still.js';
import { checkToPhone } from './shapes.js';
import { abilities } from '../../site/src/abilities.js';
import { cardOf } from '../../hub/src/itself/orders.js';
import { later } from '../../shared/later.js';

const { Pretend } = await import('../src/demo.js');
const { createHub } = await import('../src/hub.js');

async function ask(words, yes = true, act = null) {
  const hub = createHub({ lang: 'en' }), cards = [];
  let pretend;
  hub.connect((onLink, onMessage) => (pretend = new Pretend({ scene: 'chat' }, onLink, (message) => { checkToPhone(message); onMessage(message); })));
  await pass(50);
  hub.say(words);
  for (let i = 0; i < 900; i++) {
    await pass(200);
    const [card] = hub.state.cards;
    if (card) { cards.push(card); await hub.answer(card.id, card.kind === 'question' ? { text: card.options[0] } : { choice: yes ? 'once' : 'no' }); } else if (!hub.state.busy && !hub.state.messages.some((message) => message.state)) break;
    if (hub.state.last.browserLive?.state === 'asks' && act) { await act(hub); act = null; }
  }
  const last = hub.state.messages.at(-1);
  pretend.close();
  if (process.env.SHOW) console.log(`${words}\n  card: ${cards.map(({ title, exact, detail }) => [title, exact, detail].join(' | ')).join(' + ') || '-'}\n  answer: ${last.text.replace(/\n+/g, ' / ')}\n  file: ${last.files?.map(({ name, size }) => `${name} ${size}`) ?? '-'}\n  job: ${hub.state.jobs.length > 3 ? JSON.stringify(hub.state.jobs.at(-1)) : '-'}`);
  return { cards, last, text: last.text, job: hub.state.jobs.at(-1) };
}

test('a file from the guide', async () => {
  const { cards, last } = await ask('Find the backup report.');
  assert.equal(cards.length, 1);
  assert.match(cards[0].title, /to your phone\?$/);
  assert.equal(last.files.length, 1);
});
test('a daily job from the guide', async () => {
  const { text, job } = await ask('Every morning at eight, tell me how my server is doing.');
  assert.match(text, /^I will tell you how your server is doing every day at 8:00\sAM\.$/);
  assert.deepEqual([job.kind, job.name, job.words], ['task', 'How my server is doing', 'Every day at 08:00']);
});
test('the other sentences', async () => {
  assert.match((await ask('Why is my internet slow?')).text, /^Fault found: a slow DNS server\./);
  assert.match((await ask('How much disk space is left?')).text, /GB/);
  assert.match((await ask('Remind me at six to check the backup.')).text, /at 6:00\sPM to check the backup\.$/);
});
test('a word that only begins like the lights brings no lights', async () => {
  for (const words of ['What are the highlights of this week?', 'Find a lightweight editor', 'Turn on light mode']) assert.doesNotMatch((await ask(words)).text, /living room|kitchen/i, words);
});
// The smart home comes with a later version. Its stories stay ready for it, see shared/later.js. app/test/later.test.js looks at what the demo says until then.
const withHome = (name, run) => test(name, async (t) => { t.after(() => { later.smartHome = false; }); later.smartHome = true; await run(); });
withHome('with the smart home, the lights go off', async () => assert.match((await ask('Turn off the ground floor lights')).text, /are off/));
withHome('with the smart home, a door asks every time, and no is respected', async () => {
  const yes = await ask('Unlock the front door'), no = await ask('Unlock the front door', false);
  assert.deepEqual([yes.cards[0].title, yes.cards[0].serious, yes.cards[0].always], ['Unlock Front door?', true, undefined]);
  assert.match(yes.text, /is unlocked/);
  assert.match(no.text, /stays locked/);
});
test('an honest answer to a job it does not know', async () => assert.match((await ask('What can you do?')).text, /^This demo has fixed answers, and that is not one of them\./));

/** Types a name and a password on the drawn page and gives the browser back. */
async function signIn(hub) {
  const deed = (more) => hub.tell({ type: 'browserDo', ...more });
  hub.tell({ type: 'browserTake', width: 390, height: 640 }); await pass(1200);
  deed({ do: 'tap', x: 200, y: 210 }); deed({ do: 'text', text: 'ada@example.org' }); deed({ do: 'key', key: 'Tab' }); deed({ do: 'text', text: 'secret' }); deed({ do: 'key', key: 'Enter' }); await pass(400);
  hub.tell({ type: 'browserBack' });
}
/** For each ability of the front page: the cards that come, and what the answer has to be about. */
const ANSWERS = {
  search: [[], /Fernhost[^]*Pebble Cloud[^]*Northbeam/], browser: [['Fill in and press "Send" on pebblecloud.example?'], /The page says/], signin: [['Take over the browser at pebblecloud.example?'], /bill for November/],
  mail: [['Send this mail to lena@example.org?'], /Your answer to Lena[^]*landlord/], calendar: [['Add "Lunch with Lena" to your calendar?'], /Lunch with Lena[^]*Thursday/], apps: [['Use "Create page" at Notes?'], /The page \*\*Points for atlas\*\*/],
  itself: [[], /^You get your morning brief every day at 8:00\sAM: what your server, your mail and your calendar have/], orders: [['Let Beeko do this by itself?'], /restart nginx when it fails/], helpers: [[], /Nightcopy[^]*Vaultrow[^]*Driftback[^]*Boxkeep[^]*Twinfold/],
  machines: [[], /line at home is slow since yesterday/], homelab: [['Run a command on atlas?'], /immich-ml is running again[^]*use the most memory/], screen: [['Use Mousepad on studio-pc?'], /is dark now/],
  people: [['Call Trattoria Sole'], /outside on \*\*Friday/], ring: [['Run a command on atlas?'], /up to date/],
};
test('asked for what matters each morning, the demo switches the morning brief on and sets nothing new', async () => {
  const { text, job } = await ask('Every morning at eight, tell me what matters today.');
  assert.match(text, /morning brief/); assert.notEqual(job.words, 'Every day at 08:00');
  for (const words of ['Every morning at eight, tell me how my server is doing.', 'Every day at 9, tell me what is new on atlas']) assert.match((await ask(words)).job.words, /^Every day at 0[89]:00$/, words);
});
test('the demo answers every example of the front page', async () => {
  assert.deepEqual(Object.keys(ANSWERS), abilities.map(({ id }) => id), 'a new ability needs an answer here');
  for (const { id, say } of abilities) {
    const { cards, text, last } = await ask(say, true, id === 'signin' ? signIn : null), [titles, about] = ANSWERS[id];
    assert.deepEqual(cards.map(({ title }) => title), titles, say); assert.match(text, about, say); assert.doesNotMatch(text, /fixed answers/, say);
    if (id === 'signin') assert.deepEqual(last.files.map(({ name }) => name), ['bill-november.pdf']);
  }
});
test('the demo answers the examples that only the README and the guide have', async () => {
  const wiki = await ask('Restart the wiki on the server at home.'), mia = await ask('Tell Mia that I am ten minutes late.');
  assert.deepEqual([wiki.cards[0].machine, wiki.cards[0].serious, wiki.text], ['pi', true, 'wiki is running again on **pi**, your server at home.']);
  assert.deepEqual([mia.cards[0].title, mia.cards[0].exact.split('\n\n')[1]], ['Text Mia yourself', 'Hi Mia, I am ten minutes late.']);
  for (const [words, about] of [['Server status', /atlas/], ['Which services failed?', /backup/], ['What fills the disk?', /GB are free/], ['Which certificates expire soon?', /files\.example\.org/], ['Why is the internet at home slow?', /line at home/], ['Every morning at eight, check the server. Write only when something is wrong.', /only when something is wrong/]]) assert.match((await ask(words)).text, about, words);
});
test('the cards of the demo are those of a real server', async () => {
  const [card] = (await ask('When nginx fails, restart it and tell me.')).cards;
  const real = (order, what) => cardOf({ what, words: '', time: {}, order: { tell: 'always', ...order } }, [], { name: 'atlas', store: { agentName: () => 'Beeko' }, orders: { when: ({ order: { on } }) => (on ? 'nginx.service fails' : 'every Friday at 17:00') } });
  const same = ({ about, title, exact }) => ({ about, title, exact: exact.toLowerCase() });
  assert.deepEqual(same(card), same(real({ on: { what: 'service' }, rights: [{ says: 'Restart nginx.service', act: { kind: 'service' } }] }, 'Restart nginx.'))); assert.equal(card.serious, true, 'held, because it may do something without asking');
  const [timed] = (await ask('Every Friday at 17:00 tell me which updates wait')).cards;
  assert.deepEqual(same(timed), same(real({ rights: [] }, 'Tell you which updates are waiting.'))); assert.equal(timed.serious, undefined);
  const [screen] = (await ask('Turn on dark mode in the text editor.')).cards;
  assert.equal(screen.exact, 'Look at its window'); assert.match(screen.detail, /asks again before it sends, deletes or closes without saving\. Buying stays yours\.$/);
  const [file] = (await ask('Raise the limit of immich-ml in compose.yaml')).cards; assert.equal(file.always, undefined, 'a file that is there is never changed without asking');
  assert.match((await ask('Find the backup report.')).cards[0].detail, /With "Always allow" Beeko may also read everything in ~\/reports\./);
});
