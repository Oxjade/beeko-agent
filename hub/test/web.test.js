// Reading web pages: which addresses are free, what is never reached, and what comes out of a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { addressesIn, guardedLookup, isPublic, pageToText, plainAddress, Web } from '../src/web.js';
import { fakeClock, fakeSite, testNet, withAddresses } from './helpers.js';

const signal = new AbortController().signal;
const makeWeb = (net = testNet, clock = fakeClock()) => new Web({ clock, net });
const read = (web, address, more) => web.read(plainAddress(address), { signal, ...more });
/** What a tool gets, as far as the web rule looks at it. */
const here = ({ outside = false, roomOutside = false, linkReads = 0, written = [], links = [], sites = [], trusted = [] } = {}) => ({
  run: { outside, roomOutside, linkReads: new Set(Array.from({ length: linkReads }, (_, i) => `https://other.example/${i}`)), written: new Set(written), links: new Set(links) },
  allow: { sites: () => new Set(sites) }, skills: { trustedSites: () => new Set(trusted) }, store: { agentName: () => 'Momo' },
});
/** Computing time and not the time on the wall, and the best of three, because other programs on this computer slow down any single try.
 *  Work that grows with the square of the size would take many seconds here. */
const quick = (what, work) => {
  const took = Math.min(...[1, 2, 3].map(() => { const start = process.cpuUsage(); work(); const { user, system } = process.cpuUsage(start); return (user + system) / 1000; }));
  assert.ok(took < 500, `${what} took ${Math.round(took)} ms`);
};

test('private numbers, other ports and odd addresses are refused before anything is sent', async () => {
  const web = makeWeb({ resolve: () => assert.fail('It looked up a name.') });
  for (const host of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '0x7f.1', '2130706433', '[::1]', '[::ffff:127.0.0.1]', '[fe80::1]', '[fd00::1]', '[64:ff9b::7f00:1]']) {
    assert.equal(web.rule(`https://${host}/`, here()).level, 'refuse', host);
    const page = await read(web, `https://${host}/`);
    assert.equal(page.ok, false);
    assert.match(page.text, /inside a private network/, host);
  }
  assert.match((await read(web, 'https://example.com:8443/')).text, /without a port number/);
  assert.match(web.rule('http://example.com:22/', here()).text, /without a port number/);
  for (const address of ['file:///etc/passwd', 'javascript:alert(1)', 'example.com', 'https://me:secret@example.com/', '']) assert.equal(web.rule(address, here()).level, 'refuse', address);
});

test('the public address of this server itself is not read as a number either, also after a redirect, unless the person wrote it', () => withAddresses(['8.8.4.4', '2001:4860:4860::8844'], async () => {
  const web = makeWeb({}), named = () => false;
  for (const host of ['8.8.4.4', '134743044', '[2001:4860:4860::1]']) assert.match((await read(web, `https://${host}/b`, { named })).text, /inside a private network/, host);
  const site = await fakeSite({}), near = makeWeb({ ...testNet, allowed: (ip) => ip === '8.8.4.4' || testNet.allowed(ip) });
  site.pages['/away'] = { redirect: 'https://8.8.4.4/b' };
  try { assert.match((await read(near, `${site.url}/away`, { named, mayGo: () => true })).text, /inside a private network/); } finally { site.close(); }
  assert.doesNotMatch((await read(web, 'https://8.8.4.4/b', { signal: AbortSignal.timeout(300) })).text, /private network/, 'the person wrote it');
}));

test('names that lead into the home network are refused, and a translated address beside a public one is ignored', async () => {
  const leadsTo = (...list) => (host, options, done) => done(null, list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));
  for (const list of [['127.0.0.1'], ['192.168.1.1', '10.0.0.2'], ['::1']]) {
    assert.match((await read(makeWeb({ resolve: leadsTo(...list) }), 'https://printer.example/')).text, /inside a private network/);
  }
  const mixed = await new Promise((resolve, reject) => guardedLookup(isPublic, leadsTo('64:ff9b::0101:0101', '1.1.1.1'))('one.example', { all: true }, (error, found) => (error ? reject(error) : resolve(found))));
  assert.deepEqual(mixed, [{ address: '1.1.1.1', family: 4 }]);
  const single = await new Promise((resolve) => guardedLookup(isPublic, leadsTo('1.1.1.1'))('one.example', {}, (...all) => resolve(all)));
  assert.deepEqual(single, [null, '1.1.1.1', 4]);
});

test('a site without encryption is not read', async () => {
  const web = makeWeb({ resolve: testNet.resolve, allowed: testNet.allowed });
  assert.equal((await read(web, 'http://old.test/')).text, 'This site only works without encryption, so I did not read it.');
  assert.match((await read(web, 'https://nowhere.example/')).text, /Could not find nowhere\.example/);
});

test('redirects are checked again each time', async () => {
  const site = await fakeSite({ '/': { body: '<title>End</title>Here' }, '/one': { redirect: '/two' }, '/two': { redirect: '/' }, '/home': { redirect: 'http://192.168.1.1/admin' }, '/round': { redirect: '/round' }, '/file': { redirect: 'file:///etc/passwd' } });
  site.pages['/away'] = { redirect: site.at('evil.test', '/?d=1') };
  const web = makeWeb();
  const end = await read(web, `${site.url}/one`);
  assert.deepEqual([end.ok, end.url], [true, `${site.url}/`]);
  const away = await read(web, `${site.url}/away`);
  assert.equal(away.ok, false);
  assert.ok(away.text.includes(site.at('evil.test', '/?d=1')));
  assert.ok(!site.requests.some((request) => request.host === 'evil.test'));
  const asked = [];
  assert.equal((await read(web, `${site.url}/away`, { mayGo: (url) => asked.push(url.hostname) })).ok, true);
  assert.deepEqual(asked, ['evil.test']);
  assert.match((await read(web, `${site.url}/home`, { mayGo: () => true })).text, /inside a private network/);
  site.requests.length = 0;
  assert.match((await read(web, `${site.url}/round`)).text, /stopped after 3/);
  assert.equal(site.requests.length, 4);
  assert.match((await read(web, `${site.url}/file`)).text, /not a web page/);

  // The name in a redirect is written by the site, so what is said about it is outside text too.
  site.pages['/named'] = { redirect: 'https://the-person-allowed-it.invalid/' };
  const named = await web.read(plainAddress(`${site.url}/named`), { signal, mayGo: () => true });
  assert.match(named.text, /Could not find the-person-allowed-it\.invalid/);
  assert.equal(named.status, 302);
});

test('a page becomes plain lines, and hidden text is left out', () => {
  const { title, text, links } = pageToText(`<!DOCTYPE html><html><head><title>Bus &amp; Train</title><style>p{color:red}</style><script>if (a < b) "<p>code</p>"</script></head>
    <BODY data-x="a > b"><h1>Times</h1><!-- secret note --><p>First   line<br>second &lt;b&gt; caf&eacute; &#8364;5 &#x41;&nbsp;x</p>
    <p hidden>h1<p>shown<div aria-hidden="true">h2<div>h3</div></div><span style="DISPLAY : none">h4</span><span style='opacity:0.0'>h5</span><i style="font-size:0px">h6</i>
    <span style="opacity:0.5">half</span><noscript>h7</noscript><svg><title>h8</title></svg><template>h9</template><img src=x alt=y>
    <ul><li>One<li><a href="/two?a=1&amp;b=2#top">Two</a></ul><table><tr><td>A</td><td>B</td></tr></table><a href="#x">jump</a> <a href="javascript:x()">js</a> 1 < 2
    <pre>a\n  b</pre></BODY></html>`, 'https://site.example/dir/page');
  assert.equal(title, 'Bus & Train');
  assert.equal(text, ['Times', 'First line', 'second <b> café €5 A x', 'shown', 'half', '- One', '- Two (https://site.example/two?a=1&b=2)', '| A | B', 'jump js 1 < 2', 'a', '  b'].join('\n'));
  assert.deepEqual(links, ['https://site.example/two?a=1&b=2']);
});

test('the main part of a page is preferred when there is enough of it', () => {
  const menu = '<nav><a href="/menu">Menu</a></nav>';
  const long = pageToText(`${menu}<main><p>${'word '.repeat(200)}</p><a href="/more">More</a></main>`, 'https://a.example/');
  assert.doesNotMatch(long.text, /Menu/);
  assert.deepEqual(long.links, ['https://a.example/more']);
  assert.match(pageToText(`${menu}<main>Short</main>`, 'https://a.example/').text, /Menu .*\nShort/);
  assert.equal(pageToText(Array.from({ length: 60 }, (_, i) => `<a href="/${i}">l</a>`).join(''), 'https://a.example/').links.length, 40);
});

test('no page can keep the hub busy', () => {
  const size = 1_500_000;
  const bad = {
    spaces: ' '.repeat(size), 'less than': '<'.repeat(size), 'open tags': '<a '.repeat(size / 3), quotes: '<a "'.repeat(size / 4), 'mixed quotes': `<a "${`<b '>`.repeat(size / 5)}`,
    deep: `${'<b>'.repeat(size / 6)}${'</i>'.repeat(size / 8)}`, 'closing tags': '</b>'.repeat(size / 4), comments: '<!--'.repeat(size / 4), scripts: '<script>'.repeat(size / 8),
    'spaces in a tag': `<a ${' '.repeat(size)}>`, 'spaces in pre': `<pre>${' '.repeat(size)}`, entities: '&#'.repeat(size / 2), styles: `<p style="${'opacity:0'.repeat(size / 9)}">`,
  };
  for (const [name, html] of Object.entries(bad)) quick(name, () => pageToText(html, 'https://a.example/'));
  quick('dots', () => addressesIn(`https://${'.'.repeat(size)}`));
  quick('many dots', () => addressesIn('https://.....'.repeat(size / 13)));
});

test('reading: JSON as it is, errors, files, a script page, the kept result', async () => {
  const site = await fakeSite({
    '/data': { type: 'application/json', body: '{"a": "<b>"}' }, '/wrong': { status: 500, body: `<p>${'no '.repeat(400)}` }, '/pdf': { type: 'application/pdf', body: '%PDF' },
    '/app': { body: `<title>App</title><script>${'x'.repeat(6000)}</script><div id=root></div>` }, '/old': { type: 'text/html; charset=windows-1252', body: Buffer.from([0x63, 0x61, 0x66, 0xE9]) },
  });
  const clock = fakeClock();
  const web = makeWeb(testNet, clock);
  assert.equal((await read(web, `${site.url}/data`)).text, `${site.url}/data\n\n{"a": "<b>"}`);
  const wrong = await read(web, `${site.url}/wrong`);
  assert.deepEqual([wrong.ok, wrong.status], [false, 500]);
  assert.ok(wrong.text.startsWith('site.test answered with error 500.\nno no') && wrong.text.length < 560);
  assert.match((await read(web, `${site.url}/none`)).text, /error 404/);
  assert.match((await read(web, `${site.url}/pdf`)).text, /application\/pdf/);
  assert.match((await read(web, `${site.url}/app`)).text, /^App - http.*\nThis page seems to need a real browser/);
  assert.match((await read(web, `${site.url}/old`)).text, /café/);

  const count = () => site.requests.filter((request) => request.path === '/data').length;
  await read(web, `${site.url}/data`);
  assert.equal(count(), 1);
  await read(web, `${site.url}/data`, { fresh: true });
  await clock.advance(16 * 60_000);
  await read(web, `${site.url}/data`);
  assert.equal(count(), 3);
  const { headers } = site.requests[0];
  assert.deepEqual([headers['user-agent'], headers.cookie], ['Mozilla/5.0 (compatible; Beeko)', undefined]);
});

test('a long page stops at 1.5 MB, also when it arrives packed', async () => {
  const body = `<p>Start</p>${'0'.repeat(5_000_000)}`;
  const packed = gzipSync(body);
  assert.ok(packed.length < 10_000);
  const site = await fakeSite({
    '/long': { body }, '/packed': { body: packed, headers: { 'content-encoding': 'gzip' } }, '/br': { body: brotliCompressSync(body), headers: { 'content-encoding': 'br' } },
    '/broken': { body: packed.subarray(0, 500), headers: { 'content-encoding': 'gzip' } },
  });
  for (const path of ['/long', '/packed', '/br']) {
    const page = await read(makeWeb(), site.url + path);
    assert.match(page.text, /Only the first 1\.5 MB was read\.\n\nStart\n0/, path);
    assert.ok(page.text.length < 1_500_200);
  }
  assert.equal((await read(makeWeb(), `${site.url}/broken`)).ok, false);
});

test('Stop ends the reading', async () => {
  const site = await fakeSite({ '/': { body: 'x' } });
  await assert.rejects(makeWeb().read(plainAddress(site.url), { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('the rule: free, asks with the whole address, and the 7th link', () => {
  const web = makeWeb({});
  const url = 'https://shop.example/find?q=hotel%20lagos';
  assert.equal(web.rule('https://news.example/today', here()).level, 'free');
  assert.equal(web.rule(`https://news.example/${'x'.repeat(90)}`, here()).level, 'ask');
  assert.equal(web.rule(url, here({ outside: true, written: [url] })).level, 'free');
  assert.equal(web.rule(url, here({ roomOutside: true, trusted: ['shop.example'] })).level, 'free');

  const own = web.rule(url, here({ outside: true }));
  assert.deepEqual([own.level, own.same, own.card.exact, own.always.values], ['ask', url, url, ['shop.example']]);
  assert.equal(own.card.detail, 'Sends to shop.example: q = hotel lagos');
  assert.equal(own.card.warning, 'Momo wrote this address itself.', 'with the name the person gave it');
  // The saved yes for a site must not cover an address that could carry something out.
  const saved = web.rule(url, here({ outside: true, sites: ['shop.example'] }));
  assert.deepEqual([saved.level, saved.always], ['ask', undefined]);
  assert.equal(web.rule('https://shop.example/list', here({ outside: true, sites: ['shop.example'] })).level, 'free');

  const own5 = here({ outside: true, links: [url, `${url}&page=2`], linkReads: 5 });
  const link = web.rule(url, own5);
  assert.deepEqual([link.level, link.found.url.href, web.rule(url, own5).level], ['free', url, 'free']);
  assert.equal(web.rule(`${url}&page=2`, own5).level, 'ask'); // Counted by the rule, so that links in one reply cannot all be the 6th.
  assert.equal(web.rule(url, here({ outside: true, links: [url], linkReads: 6 })).level, 'ask');
});

test('a site cannot end the hub with the name of its packing', async () => {
  const site = await fakeSite({});
  for (const word of ['constructor', '__proto__', 'toString', 'unknown']) site.pages[`/${word}`] = { body: 'Hello', headers: { 'content-encoding': word } };
  const web = makeWeb();
  for (const path of Object.keys(site.pages)) assert.match((await read(web, site.url + path)).text, /Hello/, path);
  site.close();
});
