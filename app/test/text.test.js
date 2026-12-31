// Beeko's words: Markdown whole, broken and still being written, other directions of writing, and links that lie.
import assert from 'node:assert/strict';
import test from 'node:test';
import './still.js';
import { html, paper } from './paper.js';

paper();
const { inline, lies, parse, readAddress, wordsOf } = await import('../src/markdown.js');
const { saysOf } = await import('../src/chat-follow.js');
const { grow, settle } = await import('../src/text.js'), { toSpeech } = await import('../src/aloud.js');
const { el } = await import('../src/dom.js');
const toElements = (text, options) => { const all = document.createDocumentFragment(); grow(all, text, options); return all; };
const show = (text, options) => html(toElements(text, options));
const shape = (blocks) => blocks.map(({ t, kids = [] }) => (kids.some((kid) => ['li', 'row'].includes(kid.t)) ? `${t}(${kids.length})` : t)).join(' ');

test('what an AI usually writes', () => {
  assert.equal(show('**Bold** and *thin* and `code` and ~~gone~~.'), '<p><strong>Bold</strong> and <em>thin</em> and <code>code</code> and <s>gone</s>.</p>');
  assert.equal(show('# Title ##\nWords\nmore'), '<p head>Title</p><p>Words<br></br>more</p>');
  assert.equal(show('- one\n- two **b**'), '<ul list><li><i dot></i>one</li><li><i dot></i>two <strong>b</strong></li></ul>');
  assert.equal(shape(parse('Text\n\n1. a\n2. b\n\n   more of b\n3. c\n\n> said\n\n---\n\n```js\n- no list\n```')), 'p list(3) quote rule pre');
  assert.deepEqual(parse('- a\n  - b\n    - c\n- d')[0].kids.map((item) => item.depth), [0, 1, 2, 0]);
  assert.deepEqual(parse('- [x] a\n- [ ] b\n- c')[0].kids.map((item) => item.ticked), [true, false, undefined]);
  assert.equal(show('```bash\nrm -rf <b>*x*</b>\n```'), '<div code><div code-top><span>bash</span></div><pre><code>rm -rf &lt;b&gt;*x*&lt;/b&gt;</code></pre></div>');
  assert.equal(show('| a | b |\n|---|--:|\n| 1 | 2 | 3 |\n| \\| |'), '<div table><table><tbody><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr><tr><td>|</td></tr></tbody></table></div>');
  assert.equal(wordsOf(parse('***both***')), 'both');
});

test('signs that are not Markdown stay as they are', () => {
  for (const text of ['5 * 3 * 2 = 30', 'snake_case_name and __', '2*3*4', '~/Downloads and ~5 minutes', 'a ** b ** c', '#hashtag', '1.5 GB is free', '-5 degrees', 'a | b', '[1] and [see below]', 'It costs 5* or 6*', '100% *', 'C:\\Users\\me', '<b>bold</b>', '&lt;', 'What?!', '* ', '- ', '`', '```'.slice(0, 2)]) assert.equal(wordsOf(parse(text)).trim(), text.trim(), text);
});

test('Markdown that never ends', () => {
  assert.equal(show('**open and `more *of it'), '<p>**open and `more *of it</p>');
  assert.equal(show('```\ncode without an end'), '<div code><div code-top><span>Code</span></div><pre><code>code without an end</code></pre></div>');
  assert.equal(show('[words](https://a.example'), '<p>[words](<a https://a.example/>a.example</a></p>');
  assert.equal(show('**a *b** c*'), '<p><strong>a *b</strong> c*</p>');
  assert.equal(show(''), '');
  assert.equal(show('\n \n\t\n'), '');
});

test('nothing in a text becomes HTML or a script', () => {
  const nasty = '<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](data:text/html,x) [c](//evil.example) [d](file:///etc/passwd) <a href="x">y</a> ![pixel](https://spy.example/x.png)';
  const page = toElements(nasty), links = page.querySelectorAll('a');
  assert.deepEqual(links.map((link) => link.getAttribute('href')), ['https://spy.example/x.png'], 'a picture is a link, because loading it would tell its owner');
  assert.equal(page.querySelectorAll('img').length, 0);
  assert.match(page.textContent, /<img src=x onerror=alert\(1\)>/);
  for (const link of links) assert.deepEqual([link.getAttribute('rel'), link.getAttribute('target')], ['noopener noreferrer', '_blank']);
});

test('a link says where it really leads', () => {
  const site = (text) => { const link = toElements(text).querySelector('a'); return [link.getAttribute('href'), link.querySelector('.site')?.textContent ?? link.textContent]; };
  assert.deepEqual(site('[your bank](https://evil.example/bank.com)'), ['https://evil.example/bank.com', 'evil.example']);
  assert.deepEqual(site('https://bank.com@evil.example/login'), ['https://bank.com@evil.example/login', 'evil.example/login']);
  assert.match(site('[bank](https://bаnk.com)')[1], /^xn--/, 'a letter from another alphabet shows');
  assert.equal(site('[x](https://good.example:8443/a)')[1], 'good.example:8443');
  assert.equal(site('See www.example.org/a_(b)).')[0], 'https://www.example.org/a_(b)');
  assert.equal(site('https://example.org/\u202Egnp.exe')[0], 'https://example.org/gnp.exe', 'marks that turn text round are taken out');
  const lie = (words, address) => lies(words, readAddress(address));
  assert.equal(lie('https://mybank.com', 'https://evil.example'), true);
  assert.equal(lie('mybank.com', 'https://mybank.com.evil.example'), true);
  assert.equal(lie('mybank.com', 'https://login.mybank.com/x'), false);
  assert.equal(lie('www.mybank.com', 'https://mybank.com'), false);
  assert.equal(lie('the page', 'https://user:pw@evil.example'), true);
  assert.equal(lie('the timetable', 'https://trains.example'), false);
  for (const [words, address] of [
    ['paypal\u2024com', 'https://evil.test'], ['paypal\u3002com', 'https://evil.test'], ['ｐａｙｐａｌ．ｃｏｍ', 'https://evil.test'], ['paypal\u200C.com', 'https://evil.test'], ['pay\u00ADpal.com', 'https://evil.test'],
    ['192.168.1.1', 'https://evil.test'], ['http://192.168.1.1/admin', 'http://203.0.113.9'], ['http://localhost:4747', 'https://evil.test'], ['localhost', 'https://evil.test'], ['Log in at bank.com now', 'https://evil.test'],
  ]) assert.equal(lie(words, address), true, `${words} for ${address}`);
  for (const [words, address] of [
    ['192.168.1.1', 'http://192.168.1.1/admin'], ['http://localhost:4747', 'http://localhost:4747/x'], ['paypal\u2024com', 'https://www.paypal.com/x'], ['version 1.2.3', 'https://trains.example'], ['e.g. this one', 'https://trains.example'], ['12.30 to 14.15', 'https://trains.example'],
  ]) assert.equal(lie(words, address), false, `${words} for ${address}`);
  for (const bad of ['javascript:alert(1)', 'https://', 'ftp://a.example', 'mailto:a@b.example', `https://a.example/${'x'.repeat(3000)}`]) assert.equal(readAddress(bad), null, bad.slice(0, 30));
});

test('tapping a link tells what it is', () => {
  const heard = [], page = toElements('[https://mybank.com](https://evil.example/x)', { onlink: (...all) => heard.push(all) });
  let stopped = false;
  page.querySelector('a').heard.click({ preventDefault() { stopped = true; } });
  assert.equal(stopped, true);
  const [[address, { node, ...more }]] = heard;
  assert.deepEqual([heard.length, address, more, saysOf(node)], [1, 'https://evil.example/x', { lies: true, site: 'evil.example' }, 'https://mybank.com']);
});

test('every direction of writing', () => {
  const page = toElements('שלום **עולם**\n\n- مرحبا\n\nHello');
  assert.deepEqual([...page.querySelectorAll('p'), ...page.querySelectorAll('li')].map((node) => node.getAttribute('dir')), ['auto', 'auto', 'auto']);
  assert.equal(page.querySelector('strong').textContent, 'עולם');
  assert.equal(show('这是**重点**内容'), '<p>这是<strong>重点</strong>内容</p>');
  assert.equal(toElements('safe\u202Etxt.exe\u2066').textContent, 'safetxt.exe');
  assert.equal(toElements('```\na\n```').querySelector('.code').getAttribute('dir'), 'ltr');
});

test('hostile texts take no time', () => {
  const many = { stars: '*a '.repeat(7000), star: '*'.repeat(20000), open: '['.repeat(20000), links: '[a]('.repeat(5000), ticks: '`a``b'.repeat(4000), hash: '# '.repeat(9000), pipes: `${'|a'.repeat(9000)}\n${'|-'.repeat(9000)}`, quote: '>'.repeat(20000), items: '- a\n\n\n'.repeat(5000), http: 'http://'.repeat(2800), long: 'a'.repeat(20000), nest: '**a *b '.repeat(3000), fence: '```\n'.repeat(5000), brackets: `https://a.b/${'('.repeat(9000)}${')'.repeat(9000)}`, rule: '- '.repeat(9000) };
  for (const [name, text] of Object.entries(many)) for (const open of [false, true]) {
    const start = process.cpuUsage(); // Not the time on the wall, which also passes while other programs work.
    parse(text, { open });
    const took = process.cpuUsage(start).user / 1000;
    assert.ok(took < 250, `${name} took ${took.toFixed(0)} ms`);
  }
});

const story = 'Your **internet is fine**, see [the test](https://speed.example/a_(b)) or https://example.org/x.\n\n- **Download:** 212 Mbit/s\n- *Upload:* `41 Mbit/s`\n  1. deep\n  2. deeper **still**\n\n### Next\nText with 5 * 3 and snake_case.\n\n| Name | Size |\n|---|---|\n| a | 1 |\n| b **c** | 2 |\n\n> quoted *words*\n> - in a list\n\n```js\nconst a = `x`;\n**no**\n```\nThe end, ~~almost~~ ***really***.\n\n---\n\n1. one\n2. two';

test('a text that grows ends up the same as one that came whole', () => {
  for (const size of [1, 2, 3, 7, 19]) {
    const host = el('div');
    for (let at = size; at < story.length; at += size) grow(host, story.slice(0, at), { open: true, fresh: true });
    grow(host, story, { fresh: true });
    assert.equal(html(host), `<div>${show(story)}</div>`, `in steps of ${size}`);
    settle(host);
    assert.equal(html(host), `<div>${show(story)}</div>`);
    assert.equal(host.querySelectorAll('span').filter((node) => node.className === 'fresh').length, 0);
  }
});

test('a long answer does not become thousands of pieces while it is written', () => {
  const host = el('div'), long = Array.from({ length: 30 }, () => `${story}\n\nAnd some more words that go on for a while.`).join('\n\n');
  let most = 0, late = 0;
  for (let at = 40; at < long.length; at += 40) {
    grow(host, long.slice(0, at), { open: true, fresh: true });
    settle(host, 1.2);
    window.step(90);
    const count = host.querySelectorAll('span').filter((node) => node.className === 'fresh').length;
    most = Math.max(most, count); late = count;
  }
  assert.ok(most < 220 && late < 220, `${most} pieces at most, ${late} at the end`); // The words of the last seconds.
  grow(host, long, { fresh: true });
  assert.equal(html(host), `<div>${show(long)}</div>`);
});

test('a block that is made anew after it was put together keeps growing', () => {
  const host = el('div');
  for (const [text, more] of [['One two\n\nthree four', 2000], ['One two\n\nthree four five\n\nsix', 2000]]) { grow(host, text, { open: true, fresh: true }); window.step(more); settle(host, 1.2); }
  grow(host, '- One two\n\nthree four five\n\nsix seven', { open: true, fresh: true }); settle(host, 1.2); // The beginning became a list, so everything after it is made again.
  assert.equal(html(host), `<div>${show('- One two\n\nthree four five\n\nsix seven')}</div>`);
  window.step(2000); settle(host, 1.2);
  assert.equal(host.querySelectorAll('span').filter((node) => node.className === 'fresh').length, 0);
  grow(host, '- One two\n\nthree four five\n\nsix seven eight', { fresh: true });
  assert.equal(html(host), `<div>${show('- One two\n\nthree four five\n\nsix seven eight')}</div>`);
});

test('while a text grows, no half signs show and nothing that was read is made anew', () => {
  const host = el('div'), first = [];
  const half = [];
  for (let at = 1; at <= story.length; at++) {
    const kept = [...host.childNodes].slice(0, -1);
    grow(host, story.slice(0, at), { open: at < story.length, fresh: true });
    assert.ok(kept.every((node, i) => host.childNodes[i] === node), `a finished block was made again at ${at}: ${story.slice(at - 20, at)}`);
    if (host.childNodes[0]) first.push(host.childNodes[0]);
    const words = [...host.childNodes].filter((node) => !node.classList.contains('code')).map((node) => node.textContent).join('\n');
    if (/\*\*|\]\(|```|\|--|###|~~/.test(words)) half.push(words.slice(-40));
  }
  assert.deepEqual(half, []);
  assert.equal(new Set(first).size, 1);
});

test('bold is bold before its end has come, and words never go back', () => {
  const at = (text) => html(((host) => { grow(host, text, { open: true }); return host; })(el('div')));
  assert.equal(at('This is **very im'), '<div><p>This is <strong>very im</strong></p></div>');
  assert.equal(at('See [the tim'), '<div><p>See </p></div>');
  assert.equal(at('Look\n-'), '<div><p>Look</p></div>');
  assert.equal(at('| a | b |'), '<div></div>');
  const { length } = wordsOf(inline('5 * 3 is 15 and that goes on for a long time '.repeat(9), true));
  assert.ok(length > 390);
});

test('what is read aloud comes from the voice', () => {
  assert.deepEqual(toSpeech('Hello there. See [it](https://a.example). And', false).sentences[0], 'Hello there.');
  assert.equal(toSpeech('**Done.**', true).rest, '');
});
