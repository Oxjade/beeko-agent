// Opens the built app in a phone-sized browser against the real hub with a fake AI service.
//   node hub/test/browser.mjs            runs every file in hub/test/flows
//   node hub/test/browser.mjs base demo  runs only these
// Each flow gets its own hub, its own home folder and its own browser window, so the flows do not disturb each other.
// Needs Playwright. SHOTS=<folder> keeps photographs, SHOW=1 opens a window to watch, APP=<folder> uses a build you made before,
// node --import ./hub/test/smart-home.js hub/test/browser.mjs homelab runs with what comes later, see shared/later.js.
// The last line counts what passed, what failed and what was not tried, because something for it is missing on this computer.
// PATIENCE=60 waits so many seconds for each step in place of 15, for a computer that has a lot to do.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../scripts/build-app.mjs';
import { pairLink } from '../../shared/protocol.js';
import { fakeAI, startHub } from './helpers.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`); }

const folder = join(fileURLToPath(new URL('.', import.meta.url)), 'flows'), wanted = process.argv.slice(2);
const names = readdirSync(folder).filter((name) => name.endsWith('.mjs')).map((name) => name.slice(0, -4)).filter((name) => !wanted.length || wanted.includes(name));
if (!names.length) { console.error(`No flow with that name. There is: ${readdirSync(folder).join(', ')}`); process.exit(1); }
// A build of its own, so that tests can run while others are building.
const app = process.env.APP ? resolve(process.env.APP) : mkdtempSync(join(tmpdir(), 'beeko-browser-'));
if (!process.env.APP) await buildApp(app, { quiet: true });

/** Stands between the phone and the hub, so that a flow can cut the connection and bring it back. */
async function wire(port) {
  const open = new Set();
  let cut = false;
  const server = createServer((phone) => {
    if (cut) return phone.destroy();
    const hub = connect(port, '127.0.0.1');
    for (const [one, other] of [[phone, hub], [hub, phone]]) { open.add(one); one.on('error', () => other.destroy()).on('close', () => { open.delete(one); other.destroy(); }).pipe(other); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${server.address().port}`, cut(on) { cut = on; if (on) for (const socket of open) socket.destroy(); }, close() { this.cut(true); server.close(); } };
}

const launch = ({ args = [], ...more } = {}) => playwright.chromium.launch({ headless: !process.env.SHOW, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...args], ...more }), browser = await launch();
let whole = null; // Only this one shows notifications. A flow asks for it with options.whole.
/** What a flow gets. args: more words for a browser of its own, such as a pretend camera. strict: such a browser starts a sound only inside a tap, as the one of an iPhone does. */
async function world(name, { ready = true, strict = false, phone = {}, hub: options = {}, whole: needsWhole = false, args = strict ? ['--autoplay-policy=user-gesture-required'] : null } = {}) {
  const ai = await fakeAI(), hub = await startHub({ ...options, appFolder: app }), line = await wire(new URL(hub.origin).port);
  if (ready) hub.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  const alone = args && await launch({ args });
  const context = await (alone ?? (needsWhole ? whole ??= await launch({ channel: 'chromium' }) : browser)).newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ...phone });
  const page = await context.newPage(), problems = [];
  page.setDefaultTimeout((Number(process.env.PATIENCE) || 15) * 1000);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  let count = 0;
  const missing = { whole: '', parts: [] };
  const here = page.locator('.place:not([inert], :has(.sheet[inert]))').last(); // A sheet that is still rising takes no taps and no words yet.
  const t = {
    page, context, ai, hub, origin: line.origin,
    /** Only the place on top. Use it to find things: t.here.getByRole(...) */ here,
    link: () => pairLink({ origin: line.origin, ...hub.hub.newCode() }),
    button: (text, options = { exact: true }) => here.getByRole('button', { name: text, ...options }),
    field: (label) => here.getByLabel(label, { exact: true }),
    text: (words, options) => here.getByText(words, options),
    /** Opens a pairing link and waits until the app is in. The scene with the hands takes its time on a busy computer. */
    async pair() {
      const there = here.getByText(ready ? 'What do you need done?' : 'Which AI should I think with?'), notNow = here.getByRole('button', { name: 'Not now', exact: true });
      await page.goto(t.link()); await there.or(notNow).waitFor({ timeout: 100_000 });
      if (await notNow.isVisible()) { await notNow.click(); await there.waitFor(); } // A server that can load the voice offers it first. The flow "voice" looks at that.
    },
    /** The buttons of the open sheet or place that something else is drawn over. Should be []. A place below is inert, and the browser leaves it out when asked what lies at a point, so that is lifted for a moment. */
    covered: () => page.evaluate(() => {
      const top = [...document.querySelectorAll('.place:not([inert])')].at(-1), area = top.querySelector('[role=dialog]') ?? top;
      const still = [...document.querySelectorAll('[inert]')];
      for (const node of still) node.inert = false;
      const names = [...area.querySelectorAll('button')].filter((node) => {
        const box = node.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
        const seen = box.width && x > 0 && y > 0 && x < innerWidth && y < innerHeight && !node.closest('.scroll');
        return seen && !node.contains(document.elementFromPoint(x, y));
      }).map((node) => node.ariaLabel || node.textContent);
      for (const node of still) node.inert = true;
      return names;
    }),
    /** Opens the demo: demo('file', 'chat') is ?demo&scene=file&place=chat. */
    async demo(scene = 'chat', place = 'home') { await page.goto(`${line.origin}/?demo&scene=${scene}&place=${place}`); await page.waitForFunction(() => window.ready); },
    /** Waits until the app shows this place. */
    at: (place) => page.waitForFunction((want) => document.querySelector('.app')?.dataset.place === want, place),
    /** Writes in the message field and sends it. */
    async say(words) { await t.field('Message').fill(words); await t.button('Send').click(); },
    away: () => line.cut(true), back: () => line.cut(false),
    async shot(what) { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}-${++count}-${what}.png`) }); },
    /** Fails when the page had an error. A lost connection is not one. */
    fine() { const bad = problems.filter((text) => !/WebSocket|ERR_CONNECTION|ERR_EMPTY/.test(text)); if (bad.length) throw new Error(`The page had errors:\n${bad.join('\n')}`); },
    problems,
    /** For a computer that lacks what a flow needs. The flow ends after it: return t.notTried(why). Then it did not pass, and it did not fail. */
    notTried(why) { missing.whole = why; },
    /** The same for one part of a flow. The rest of it goes on and can pass. */
    partNotTried(what) { missing.parts.push(what); },
  };
  return { t, missing, async close() { await context.close(); await alone?.close(); line.close(); hub.close(); ai.close(); } };
}

const counts = { passed: 0, failed: 0, 'not tried': 0, 'passed with a part not tried': 0 };
for (const name of names) {
  const flow = await import(join(folder, `${name}.mjs`)), { t, missing, close } = await world(name, flow.options), start = Date.now();
  try {
    await flow.default(t);
    t.fine();
    if (missing.whole) { counts['not tried'] += 1; console.log(`not tried  ${name}  ${missing.whole}`); } else {
      counts[missing.parts.length ? 'passed with a part not tried' : 'passed'] += 1;
      console.log(`passed  ${name}  ${((Date.now() - start) / 1000).toFixed(1)} s  ${flow.about ?? ''}${missing.parts.map((what) => `\n   Not tried in it: ${what}`).join('')}`);
    }
  } catch (error) {
    counts.failed += 1;
    await t.shot('failed').catch(() => {});
    console.error(`FAILED  ${name}\n${error.stack}\n${t.problems.join('\n')}`);
  }
  await close();
}
await browser.close(); await whole?.close();
if (!process.env.APP) rmSync(app, { recursive: true, force: true });
console.log(Object.entries(counts).filter(([what, many]) => many || what === 'passed').map(([what, many]) => `${many} ${what}`).join(', '));
if (counts.failed) process.exit(1);
