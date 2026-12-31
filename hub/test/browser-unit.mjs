// Stands in the place of the hub inside of beeko.service, see browser-unit.test.sh: asks the socket for a browser, opens a page through a small guard, and tries what it must not be able to do.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { Installer } from './src/browser/install.js';

const HOME = '/var/lib/beeko', at = (name) => join(HOME, name), until = async (name) => { while (!existsSync(at(name))) await pause(100); };
const say = (ok, text) => console.log(`${ok ? 'ok' : 'NOT OK'} - ${text}`);
setInterval(() => {}, 1000); // Beeko goes on running.
await until('go');
console.log(`runs as ${execFileSync('id', ['-un'])}`.trim());

// ---- A site, another program of this server, and a guard that lets only the site through ----
const listen = async (server, place) => { await new Promise((done) => server.listen(place, done)); return server.address()?.port; };
const site = await listen(createServer((q, a) => { a.setHeader('content-type', 'text/html'); a.end('<title>Nova</title><h1>Nova black</h1><input type=file id=up><a id=down download="invoice-1042.pdf" href="data:application/pdf,invoice">Invoice</a>'); }), { port: 0, host: '127.0.0.1' });
const secret = await listen(createServer((q, a) => a.end('SECRET OF ANOTHER PROGRAM')), { port: 0, host: '127.0.0.1' });
const one = new Installer({ home: '/nowhere', name: 'atlas' }), { guard, files, socket, unit } = one.place(), refused = [];
rmSync(guard, { force: true });
await listen(createServer((q, a) => {
  if (new URL(q.url).host !== `127.0.0.1:${site}`) { refused.push(q.url); a.statusCode = 403; return a.end('That address is inside a private network.'); }
  q.pipe(request(q.url, { method: q.method, headers: q.headers }, (from) => { a.writeHead(from.statusCode, from.headers); from.pipe(a); }));
}).on('connect', (q, line) => { refused.push(q.url); line.end('HTTP/1.1 403 Forbidden\r\n\r\n'); }), guard);
chmodSync(guard, 0o660); // The service keeps new files to itself, but the relay in the unit is another user.

// ---- The smallest thing that speaks to a browser ----
function talk(line) {
  const waits = new Map(), heard = []; let id = 100, rest = '';
  line.on('data', (part) => { const all = (rest + part).split('\0'); rest = all.pop(); for (const text of all) { const message = JSON.parse(text); if (message.id) { waits.get(message.id)?.(message); waits.delete(message.id); } else heard.push(message); } });
  const call = (method, params = {}, sessionId) => new Promise((done) => { waits.set(++id, ({ result, error }) => done(result ?? { error: error.message })); line.write(`${JSON.stringify({ id, method, params, sessionId })}\0`); });
  return { call, heard };
}
try {
  const { state } = await one.look();
  say(state === 'ready' && unit && socket === '/run/beeko-browser.sock', 'the hub finds the socket, its group and all files of the system');
  const began = Date.now(), line = await one.program();
  console.log(`   the browser answers after ${Date.now() - began} ms`);
  const { call, heard } = talk(line), { targetId } = await call('Target.createTarget', { url: 'about:blank' }), { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const ask = async (code) => (await call('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
  const open = async (url) => { const { errorText } = await call('Page.navigate', { url }, sessionId); await pause(700); return errorText ?? await ask('document.body.innerText'); };
  say((await open(`http://127.0.0.1:${site}/`)).startsWith('Nova black'), 'a page is read through the guard');
  const { data } = await call('Page.captureScreenshot', {}, sessionId);
  say(data?.length > 3000, 'and photographed');
  say(!/SECRET/.test(await open(`http://127.0.0.1:${secret}/`)) && refused.some((url) => url.includes(`:${secret}`)), 'another program on 127.0.0.1 is only asked for at the guard, which refuses it');
  for (const path of ['/var/lib/beeko/model.json', '/etc/beeko.env', '/var/lib/beeko-browser/../beeko/model.json']) { const seen = await open(`file://${path}`); say(!/secret/.test(seen), `it cannot open ${path}: ${seen.slice(0, 40)}`); }

  // The shared folder, in both directions.
  await open(`http://127.0.0.1:${site}/`);
  await call('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: files, eventsEnabled: true });
  await ask(`document.querySelector('#down').click()`);
  for (let i = 0; i < 50 && !heard.some(({ params }) => params.state === 'completed'); i++) await pause(100);
  const [file] = readdirSync(files);
  say(file && readFileSync(join(files, file), 'utf8') === 'invoice' && !(statSync(join(files, file)).mode & 0o007), 'what the browser loaded can be read by Beeko, and by nobody else');
  writeFileSync(join(files, 'passport.pdf'), 'passport of Ada', { mode: 0o640 }); chmodSync(join(files, 'passport.pdf'), 0o640);
  const { root } = await call('DOM.getDocument', {}, sessionId), { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#up' }, sessionId);
  await call('DOM.setFileInputFiles', { files: [join(files, 'passport.pdf')], nodeId }, sessionId);
  say(await ask(`document.querySelector('#up').files[0].text()`) === 'passport of Ada', 'what Beeko puts there can be handed in');
  await call('Network.setCookie', { name: 'who', value: 'ada', domain: '127.0.0.1', path: '/', expires: Date.now() / 1000 + 1e6 }, sessionId);
  const kinds = execFileSync('ps', ['-u', 'beeko-browser', '-o', 'pid='], { encoding: 'utf8' }).trim();
  console.log(`   processes that Beeko sees of it: ${kinds.split('\n').length}`);

  writeFileSync(at('open'), String(secret));
  await until('looked');
  line.destroy();
  // At once the next one, while systemd still ends the first.
  const again = Date.now(), next = await one.program();
  console.log(`   the next browser answers after ${Date.now() - again} ms`);
  const { cookies } = await talk(next).call('Storage.getCookies');
  say(cookies?.some(({ name }) => name === 'who'), 'a browser right after the last one works, and still knows the site');
  next.destroy();
  await pause(1500);
  await one.remove();
  const { state: after, line: typed } = one.view();
  say(after === 'none' && !typed && !readdirSync(one.folder).length, 'taken away from the phone: the program is gone');
} catch (error) { say(false, error.stack); }
one.close();
writeFileSync(at('over'), '');
