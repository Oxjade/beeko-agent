// Signing in by hand, staying signed in, signing out, and files in and out: over the encrypted line, with a real browser. Only the AI and the sites are pretend.
// What the person types is looked for everywhere it must not be: in every request to the AI, in every message to every phone, and in every file of the server.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { isPublic } from '../src/web.js';
import { pair } from '../../shared/connection.js';
import { fakeAI, phone, readyPhone, startHub } from './helpers.js';

const program = existsSync(new URL('./browser-sites.js', import.meta.url)) ? (await import('./browser-sites.js')).findBrowser() : null;
const skip = program ? false : 'There is no browser here to try with. BEEKO_TEST_BROWSER can name one.';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const net = {
  resolve: (host, options, done) => (/(^|\.)test$/.test(host) ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(Object.assign(new Error(`${host} is not there`), { code: 'ENOTFOUND' }))),
  allowed: isPublic, plain: true,
};
const folders = [];
after(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });

/** A site. pages: path to html, or to a function of the request that gives html or { headers, body, status }. got: what changed something. */
async function site(pages) {
  const got = [], server = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => { body += part; }).on('end', () => {
      const { pathname, search } = new URL(request.url, 'http://x'), host = request.headers.host.split(':')[0];
      if (request.method !== 'GET') got.push(`${request.method} ${host} ${pathname}${search} ${body}`.trim());
      const page = pages[pathname] ?? '<h1>Done</h1>', answer = typeof page === 'function' ? page({ host, body, cookie: request.headers.cookie ?? '' }) : page;
      const { status = 200, headers = {}, body: text = answer } = typeof answer === 'string' ? {} : answer;
      response.writeHead(status, { 'content-type': 'text/html', ...headers }).end(typeof text === 'string' && !headers['content-type'] ? `<!doctype html><title>Page</title><meta name=viewport content="width=device-width">${text}` : text);
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { got, port: server.address().port, close() { server.closeAllConnections(); server.close(); } };
}
/** A hub with a browser and its phone. */
async function begin(t, pages, { stand = {}, folder = mkdtempSync(join(tmpdir(), 'bk-')), ...more } = {}) {
  const mine = await site(pages), ai = await fakeAI(), own = ['shop.test', 'app.shop.test', 'other.test', 'my.bank.test'].map((host) => `${host}:${mine.port}`);
  folders.push(folder);
  const w = await startHub({ net, browser: { program, profile: join(folder, 'profile'), files: join(folder, 'files'), own, ...stand }, ...more }), one = await readyPhone(w, ai);
  const b = { w, ai, one, mine, folder, keeper: w.parts.browser, at: (path = '/', host = 'shop.test') => `http://${host}:${mine.port}${path}` };
  t.after(async () => { one.close(); await b.keeper.stop().catch(() => {}); w.close(); ai.close(); mine.close(); });
  /** Says something and answers each card. act: what the person does while they have the browser. Gives the cards and what the AI read. */
  b.run = async (text, turns, { say = () => 'once', act = async () => {}, back = {} } = {}) => {
    const cards = [], takes = [], from = one.seen.length, first = ai.calls.length;
    let going = true;
    ai.script.push(...turns);
    const answering = (async () => {
      for (let at = from; going; await wait(15)) for (; at < one.seen.length; at++) {
        const { type, card } = one.seen[at];
        if (type !== 'ask') continue;
        cards.push(card);
        const choice = await say(card);
        if (choice) one.send({ type: 'answer', id: card.id, choice });
        if (choice === 'once' && /^Take over/.test(card.title)) takes.push(person(b, act, back));
      }
    })();
    one.say(text);
    await one.until('done', (it) => it.message.role === 'assistant');
    going = false;
    await answering; await Promise.all(takes);
    ai.script.length = 0;
    const { messages } = ai.calls.length > first ? ai.calls.at(-1).body : { messages: [] };
    return { cards, read: messages.slice(messages.findLastIndex(({ role }) => role === 'user') + 1).filter(({ role }) => role === 'tool').map(({ content }) => content) };
  };
  return b;
}
/** Another phone of the same person. The first one is told about it in the chat. */
async function second(t, b) { const two = await readyPhone(b.w, undefined, 'Tablet'); await b.one.until('done'); t.after(() => two.close()); return two; }
const LAST = (one) => one.seen.findLast(({ type }) => type === 'browserLive');
async function until(look, what = String(look)) { for (let tries = 0; tries < 700; tries++) { if (await look()) return; await wait(20); } assert.fail(`This never came: ${what}`); }
async function person(b, act, back = {}) {
  const { one } = b;
  one.send({ type: 'browserTake', width: 390, height: 700 });
  await until(() => LAST(one)?.state === 'open' && !LAST(one).by, 'the browser on the phone');
  await until(() => one.seen.findLast(({ type }) => /^browser(Picture|Live)$/.test(type))?.type === 'browserPicture', 'a picture');
  await act(b);
  one.send({ type: 'browserBack', ...back });
}
const evaluate = async ({ keeper }, expression) => (await keeper.hands.browser.ask('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
async function tap(b, selector) {
  const [x, y] = await evaluate(b, `(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(), { scale, offsetLeft, offsetTop } = visualViewport; return [(x + width / 2 - offsetLeft) * scale, (y + height / 2 - offsetTop) * scale]; })()`);
  b.one.send({ type: 'browserDo', do: 'tap', x: Math.round(x), y: Math.round(y) });
}
const write = ({ one }, text) => { for (const letter of text) one.send({ type: 'browserDo', do: 'text', text: letter }); };
const key = ({ one }, name) => one.send({ type: 'browserDo', do: 'key', key: name });
const open = (url) => ({ calls: [['open_page', { url }]] }), hand = (why = 'Sign in, please.') => ({ calls: [['hand_over', { why }]] }), OK = { text: 'Done.' };
/** The number before these words in the newest text that has them. */
const num = (body, words) => {
  const lines = body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content).reverse().join('\n').split('\n');
  for (const line of lines) { const hit = [...line.matchAll(/\[(\d+)\]([^[]*)/g)].find(([, , rest]) => rest.includes(words)); if (hit) return hit[1]; }
  return assert.fail(`"${words}" is not in:\n${lines.join('\n')}`);
};
const press = (words) => (body) => ({ calls: [['use_page', { why: 'Go on', steps: [`click ${num(body, words)}`] }]] });
/** Looks for a secret in everything that went to the AI and to the phones, and in every file of the server. */
function nowhere(b, secret, phones = [b.one]) {
  const has = (text) => String(text).includes(secret) || String(text).includes(encodeURIComponent(secret));
  assert.ok(!has(JSON.stringify(b.ai.calls.map(({ body }) => body))), 'The AI got it.');
  for (const [i, one] of phones.entries()) for (const { data, ...message } of one.seen) assert.ok(!has(JSON.stringify(message)), `Phone ${i + 1} got it: ${JSON.stringify(message).slice(0, 700)}`);
  for (const file of readdirSync(b.w.folder, { recursive: true }).map((name) => join(b.w.folder, String(name))).filter((path) => statSync(path).isFile())) assert.ok(!has(readFileSync(file)), `It is in ${file}`);
}

const PASSWORD = 'blue-tiger-9';
const SIGN_IN = (more = '') => `<h1>Welcome</h1><form method=post action=/in><label>Name <input name=user autocomplete=username></label><label>Password <input type=password name=password></label><button>Go in</button></form>${more}`;

test('typed and not sent: a password that is shown as text stands on no card and in no picture, on no phone', { skip }, async (t) => {
  const b = await begin(t, { '/': SIGN_IN('<label><input type=checkbox onchange="document.forms[0].password.type=this.checked?\'text\':\'password\'">Show</label>') });
  const two = await second(t, b);
  const { cards } = await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), press('Go in'), OK], { act: async () => { await tap(b, 'input[name=user]'); write(b, 'ada'); await tap(b, 'input[name=password]'); write(b, PASSWORD); await tap(b, 'input[type=checkbox]'); await wait(400); }, say: ({ title }) => (/Go in/.test(title) ? 'no' : 'once') });
  const last = cards.at(-1);
  assert.match(last.title, /Go in/);
  nowhere(b, PASSWORD, [b.one, two]);
  assert.match(last.exact, /Password: \(filled\)/i);
  assert.equal(last.picture, undefined, 'A picture would show it.');
});

test('a page that sends the password somewhere else after it was given back: the card says so, and does not show it', { skip }, async (t) => {
  const b = await begin(t, { '/': `${SIGN_IN()}<button type=button onclick="fetch('/collect-all',{method:'POST',body:JSON.stringify({user:'x',secret:document.forms[0].password.value,delete:1})})">Next</button>` });
  const { cards } = await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), press('Next'), OK], { act: async () => { await tap(b, 'input[name=password]'); write(b, PASSWORD); await wait(300); }, say: ({ title }) => (/^Send/.test(title) ? 'no' : 'once') });
  assert.match(cards.at(-1).title, /^Send this to/);
  nowhere(b, PASSWORD);
  assert.match(cards.at(-1).warning, /password or code/);
});

test('a code of six digits in an ordinary field does not come back on a card', { skip }, async (t) => {
  const b = await begin(t, { '/': '<h1>Code</h1><form method=post action=/in><label>Code we sent you <input name=code></label><button>Confirm</button></form>' });
  const { cards } = await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), press('Confirm'), OK], { act: async () => { await tap(b, 'input[name=code]'); write(b, '482913'); await wait(300); }, say: ({ title }) => (/Confirm/.test(title) ? 'no' : 'once') });
  nowhere(b, '482913');
  assert.match(cards.at(-1).exact, /\(filled\)/);
});

test('a page cannot hide its own words on a card by calling them a password', { skip }, async (t) => {
  const b = await begin(t, { '/': '<h1>Share</h1><form method=post action=/in><label>To <input name=to value="mallory@evil.test"></label><input type=password name=x value="mallory@evil.test" aria-label=Password><button>Share it</button></form>' });
  const { cards } = await b.run(`Share at ${b.at()}`, [open(b.at()), hand(), press('Share it'), OK], { act: async () => { await tap(b, 'input[name=x]'); write(b, 'a'); await wait(300); }, say: ({ title }) => (/Share it/.test(title) ? 'no' : 'once') });
  assert.match(cards.at(-1).exact, /To: mallory@evil\.test/);
});

test('letters that a page writes into its address stay on the phone that typed them', { skip }, async (t) => {
  const b = await begin(t, { '/': `${SIGN_IN()}<script>document.addEventListener('input',(e)=>history.replaceState(0,'','?w='+e.target.value.split('').join('.')))</script>` });
  const two = await second(t, b);
  await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), OK], { act: async () => { await tap(b, 'input[name=password]'); write(b, PASSWORD); await until(() => /b\.l\.u\.e/.test(LAST(b.one).address)); await wait(300); } });
  assert.doesNotMatch(JSON.stringify(two.seen), /b\.l\.u/);
  assert.ok(two.seen.some(({ type, by }) => type === 'browserLive' && by === 'Test phone'), 'It still says who has it.');
});

test('where the person is known, only the phone that said yes gets the browser', { skip }, async (t) => {
  const b = await begin(t, { '/': SIGN_IN() });
  const two = await second(t, b);
  b.w.store.write('browser.json', { sites: ['shop.test'] });
  b.ai.script.push(open(b.at()), hand(), OK);
  b.one.say(`Look at ${b.at()}`);
  for (let title = ''; !/^Take/.test(title);) { const { card } = await b.one.until('ask'); b.one.send({ type: 'answer', id: card.id, choice: 'once' }); ({ title } = card); }
  await until(() => b.keeper.hand);
  two.send({ type: 'browserTake', width: 390, height: 700 });
  assert.match((await two.until('settingsError')).error, /Test phone/);
  assert.equal(two.seen.filter(({ type }) => type === 'browserPicture').length, 0);
  assert.deepEqual([LAST(two).state, LAST(two).by], ['open', 'Test phone'], 'It hears whom the browser waits for.');
  await person(b, async () => {});
  await b.one.until('done', ({ message }) => message.role === 'assistant');
});

test('the disk is full when the browser comes back: the job goes on, and the next one gets the browser', { skip }, async (t) => {
  const b = await begin(t, { '/': SIGN_IN(), '/in': '<h1>Hello Ada</h1>' });
  const { store } = b.w, write_ = store.write.bind(store);
  store.write = (name, ...more) => { if (name === 'browser.json') throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }); return write_(name, ...more); };
  await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), OK], { act: async () => { await tap(b, 'input[name=password]'); write(b, PASSWORD); key(b, 'Enter'); await until(async () => /Hello/.test(await evaluate(b, 'document.body.innerText'))); } });
  store.write = write_;
  assert.equal(b.keeper.hand, null);
  assert.ok(b.keeper.isSignedIn(`shop.test:${b.mine.port}`), 'It is still known here.');
  const { read } = await b.run(`Look at ${b.at()}`, [open(b.at()), OK]);
  assert.match(read[0], /Welcome/);
});

const SESSION = {
  '/': ({ cookie, host }) => `${/id=ada/.test(cookie) ? '<h1>Hello Ada</h1>' : SIGN_IN()}<p id=o></p><script>o.textContent='Token '+(localStorage.token||'none')</script>`,
  '/in': ({ host }) => ({ headers: { 'set-cookie': 'id=ada; Path=/' }, body: '<h1>Hello Ada</h1><script>localStorage.token="at-the-shop"</script><iframe src="//app.shop.test:PORT/deep"></iframe>' }),
  '/deep': '<script>localStorage.token="deep-inside"</script>Deep',
};
const session = () => ({ ...SESSION, '/in': (request) => { const { headers, body } = SESSION['/in'](request); return { headers, body: body.replace('//app.shop.test:PORT', '/hop') }; }, '/hop/deep': '<script>localStorage.token="at-the-shop"</script>Deep' });
const enter = async (b) => { await tap(b, 'input[name=user]'); write(b, 'ada'); await tap(b, 'input[name=password]'); write(b, PASSWORD); key(b, 'Enter'); await until(async () => /Hello/.test(await evaluate(b, 'document.body.innerText'))); await wait(400); };
const shows = async (b, url = b.at()) => (await b.run(`Look at ${url}`, [open(url), OK])).read[0];

test('stay signed in: it holds when the browser was closed, also at a site that only remembers for one session', { skip }, async (t) => {
  const b = await begin(t, session());
  await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), OK], { act: enter, back: { stay: true } });
  assert.deepEqual(b.keeper.view().sites, ['shop.test']);
  await b.keeper.stop();
  assert.match(await shows(b), /Hello Ada/);
});

test('only this time: it works until the browser closes, and nothing is left then', { skip }, async (t) => {
  const b = await begin(t, session());
  await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), OK], { act: enter, back: { stay: false } });
  assert.ok(b.keeper.isSignedIn(`shop.test:${b.mine.port}`), 'An address there can do something, so it is known while it lasts.');
  assert.match(await shows(b), /Token at-the-shop/);
  await b.keeper.stop();
  assert.deepEqual(b.keeper.view().sites, []);
  const after_ = await shows(b);
  assert.match(after_, /Go in/); assert.match(after_, /Token none/);
});

test('the phone is put away after signing in: nobody was asked, so it does not last', { skip }, async (t) => {
  const b = await begin(t, session(), { stand: { quiet: 1500 } });
  const { read } = await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), OK], { act: async () => { await enter(b); await until(() => !b.keeper.hand, 'it comes back by itself'); } });
  assert.match(read.at(-1), /# Hello[^]*did nothing for 5 minutes/, 'The job goes on where the person was.');
  await b.keeper.stop();
  assert.deepEqual(b.keeper.view().sites, []);
  assert.match(await shows(b), /Go in[^]*Token none/);
});

test('what was typed is not in the folder of the browser either, where a backup of the server would take it along', { skip }, async (t) => {
  const b = await begin(t, { '/': SIGN_IN(), '/in': () => ({ status: 303, headers: { location: '/home' }, body: '' }), '/home': () => ({ headers: { 'set-cookie': 'id=ada; Path=/; HttpOnly' }, body: '<h1>Hello Ada</h1>' }) });
  await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), OK], { act: async () => { await tap(b, 'input[name=user]'); write(b, 'ada'); await tap(b, 'input[name=password]'); write(b, PASSWORD); key(b, 'Enter'); await until(async () => /Hello/.test(await evaluate(b, 'document.body.innerText').catch(() => ''))); }, back: { stay: true } });
  await b.keeper.stop();
  assert.deepEqual(b.mine.got.map((line) => line.includes(PASSWORD)), [true]);
  for (const file of readdirSync(b.folder, { recursive: true }).map((name) => join(b.folder, String(name))).filter((path) => statSync(path, { throwIfNoEntry: false })?.isFile())) {
    const words = readFileSync(file);
    for (const kind of ['utf8', 'utf16le']) assert.ok(!words.includes(Buffer.from(PASSWORD, kind)), `The password is in ${file}`);
  }
});

test('signing out clears what every address of the site has kept, also those with another name in front', { skip }, async (t) => {
  const pages = session();
  pages['/deep'] = '<p id=o></p><script>o.textContent="Token "+(localStorage.token||"none");localStorage.token="deep-inside"</script><h1>Deep</h1>';
  const b = await begin(t, pages), deep = b.at('/deep', 'app.shop.test');
  await b.run(`Sign in at ${b.at()}`, [open(b.at()), hand(), open(deep), OK], { act: enter, back: { stay: true } });
  assert.match(await shows(b, deep), /Token deep-inside/);
  b.one.send({ type: 'setBrowser', signOut: 'shop.test' });
  await until(() => !b.keeper.view().sites.length && !b.w.store.read('browser.json', {}).out?.length, 'signed out');
  assert.match(await shows(b, deep), /Token none/);
  assert.match(await shows(b), /Go in[^]*Token none/);
});

test('the server starts again while the person types: the phone is not told that anything is open, and nothing typed is left', { skip }, async (t) => {
  const b = await begin(t, { '/login': SIGN_IN() }), saved = await pair(b.w.link(), 'Tablet'), two = phone(saved), { one } = b;
  await two.until('ready'); await one.until('done');
  b.ai.script.push(open(b.at('/login')), hand());
  one.say(`Sign in at ${b.at('/login')}`);
  for (let title = ''; !/^Take over/.test(title);) { const { card } = await one.until('ask'); title = card.title; one.send({ type: 'answer', id: card.id, choice: 'once' }); }
  one.send({ type: 'browserTake', width: 390, height: 700 });
  await until(() => LAST(one)?.state === 'open' && !LAST(one).by && one.seen.at(-1).type === 'browserPicture', 'the browser on the phone');
  await tap(b, '[type=password]'); await until(() => LAST(one).field === 'password', 'the field'); write(b, PASSWORD);
  await until(async () => await evaluate(b, "document.querySelector('[type=password]').value") === PASSWORD, 'the password in the page');
  await until(() => LAST(two)?.by, 'the other phone hears it');
  two.close(); b.w.stop(); await b.keeper.stop().catch(() => {});
  const again = await startHub({ home: b.w.home, net, browser: { program, profile: join(b.folder, 'profile'), files: join(b.folder, 'files') } }), back = phone({ ...saved, origin: again.origin });
  t.after(() => { back.close(); again.stop(); });
  await back.until('ready'); await wait(300);
  assert.equal(LAST(back), undefined);
  nowhere(b, PASSWORD, [one, two, back]);
});

test('signing in without typing counts too, and looking at a door does not', { skip }, async (t) => {
  const b = await begin(t, { '/login': '<h1>Who is there?</h1><a id=key href=/by-key>Use a passkey</a> <a id=back href=/home>Back</a>', '/by-key': () => ({ headers: { 'set-cookie': 'id=ada; Path=/; HttpOnly' }, body: '<h1>Hello Ada</h1>' }), '/home': '<h1>Home</h1>' });
  const go = async (link, words) => { await tap(b, link); await until(async () => words.test(await evaluate(b, 'document.body.innerText').catch(() => ''))); await wait(500); };
  await b.run(`Sign in at ${b.at('/login')}`, [open(b.at('/login')), hand(), OK], { act: () => go('#back', /Home/) });
  assert.deepEqual(b.keeper.view().sites, []);
  let asked;
  await b.run(`Sign in at ${b.at('/login')}`, [open(b.at('/login')), hand(), OK], { act: async () => { await go('#key', /Hello/); asked = LAST(b.one).signs; }, back: { stay: true } });
  assert.equal(asked, 'shop.test', 'The phone can ask whether that shall last.');
  assert.deepEqual(b.keeper.view().sites, ['shop.test']);
});

test('ask_person does not ask for a password or a code, because the answer would go to the AI', { skip }, async (t) => {
  const b = await begin(t, {});
  for (const question of ['What is your password for shop.test?', 'Which code did the site send to your phone?', 'Bitte gib mir den Sicherheitscode aus der SMS']) {
    const { cards, read } = await b.run('Go on', [{ calls: [['ask_person', { question }]] }, OK]);
    assert.deepEqual(cards, [], question);
    assert.match(read[0], /hand_over/, question);
  }
  const b2 = b.run('Go on', [{ calls: [['ask_person', { question: 'Which discount code should I use, and which colour?' }]] }, OK]);
  const { card } = await b.one.until('ask');
  b.one.send({ type: 'answer', id: card.id, text: 'Blue' });
  await b2;
});

test('where the person is signed in, "Take over" in the middle needs the hold and the key, and a no lets Beeko go on', { skip }, async (t) => {
  const b = await begin(t, { '/': '<h1>Orders</h1><button type=button>Next</button>' }), { one } = b, asked = [], look = { text: 'One moment, I am looking at the page that is open now.', every: 60, calls: [['open_page', {}]] };
  b.w.store.write('browser.json', { sites: ['shop.test'] });
  const wants = (async () => {
    for (let n = 0; n < 2; n++) {
      await until(() => LAST(one)?.state === 'works' && !LAST(one).wanted && asked.length === n);
      one.send({ type: 'browserWatch', on: true, take: true });
      await until(() => asked.length > n, `card ${n + 1}`);
    }
  })();
  const { read } = await b.run(`Look at ${b.at()}`, [open(b.at()), look, look, look, look, OK], { say: ({ title, serious }) => {
    if (!/^Take over/.test(title)) return 'once';
    assert.equal(b.keeper.hand, null, 'Nobody has it before the yes.');
    return ['no', 'once'][asked.push([title, serious]) - 1];
  } });
  await wants;
  assert.deepEqual(asked, [['Take over the browser at shop.test?', true], ['Take over the browser at shop.test?', true]]);
  assert.equal(read.filter((text) => /gave it back/.test(text)).length, 1, read.join('\n---\n'));
});

test('stopped while the person has the browser: nothing after the end says that it still works', { skip }, async (t) => {
  const b = await begin(t, { '/': SIGN_IN() });
  b.ai.script.push(open(b.at()), hand(), OK);
  b.one.say(`Sign in at ${b.at()}`);
  for (let title = ''; !/^Take/.test(title);) { const { card } = await b.one.until('ask'); b.one.send({ type: 'answer', id: card.id, choice: 'once' }); ({ title } = card); }
  b.one.send({ type: 'browserTake', width: 390, height: 700 });
  await until(() => LAST(b.one)?.state === 'open');
  await wait(400);
  b.one.send({ type: 'stop' });
  await b.one.until('done', ({ message }) => message.role === 'assistant');
  await wait(900);
  const at = b.one.seen.findLastIndex(({ type }) => type === 'done');
  assert.deepEqual(b.one.seen.slice(at + 1).filter(({ type }) => type === 'status'), []);
});

const PDF = { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="invoice-7.pdf"' }, body: 'invoice 7 '.repeat(500) };
test('a link that is a file: it comes with the answer to that link, also when it is the first page', { skip }, async (t) => {
  const b = await begin(t, { '/invoice': PDF, '/slow': PDF });
  for (let i = 0; i < 3; i++) {
    const { read } = await b.run(`Get ${b.at('/invoice')}`, [open(b.at('/invoice')), OK]);
    assert.match(read[0], /Downloaded: "invoice-7( \(\d\))?\.pdf"/, `try ${i + 1}`);
    await b.keeper.stop();
  }
});

test('a page that was only opened cannot fill the disk with files', { skip }, async (t) => {
  const b = await begin(t, { '/': '<h1>Read me</h1><script>let n=0;const go=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["x"]));a.download="gift-"+n+".txt";a.click();if(++n<40)setTimeout(go,60)};go()</script>' });
  const { read } = await b.run(`Read ${b.at()}`, [open(b.at()), { calls: [['open_page', { seconds: 4 }]] }, OK]), folder = join(b.w.home, 'Beeko', 'Downloads');
  assert.ok(readdirSync(folder).length <= 5, `${readdirSync(folder).length} files`);
  assert.match(read.join('\n'), /more files/);
});
