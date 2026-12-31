// Other machines, the services at home and a screen, from the phone to what really happened there.
// The second machine is a program of its own with its own home folder and its own BEEKO_HOME. The plug, the router and the window on the screen are pretend ones, the line that is cut is real.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wire } from '../arm-world.js';
import { fakePlatform } from '../helpers.js';
import { quietKey } from '../keys.js';
import { closeLab, plug, proxmox } from '../lab-stand.js';
import { second } from '../second-machine.js';
import { Room } from '../stand-in/screen.js';

export const about = 'machines, from a browser: joining, no yes before it is allowed there, a command, a file, a cut line, the finger, a server that lies, a phone that is not known, a machine that only looks, the router, a screen';

const net = { up: false }, before = { ...process.env }, room = await Room.open();
if (typeof room !== 'string') Object.assign(process.env, room.env);
export const options = {
  phone: { viewport: process.env.WIDE ? { width: 1280, height: 800 } : { width: 390, height: 844 } }, // WIDE=1 is the window on a computer.
  hub: {
    screen: { still: 100, patience: 5000 },
    platform: fakePlatform({ router: async () => '192.168.1.1', ping: async (host, times) => (net.up ? Array(times).fill(3) : []), connectTime: async () => (net.up ? 20 : null), lookupTime: async () => (net.up ? 15 : null) }),
  },
};

export default async function machines(t) {
  const { page, ai, hub, here } = t, origin = t.origin.replace('127.0.0.1', 'localhost'); // A passkey needs a name.
  const cable = await wire(new URL(t.origin).port), finger = await t.context.newCDPSession(page), pause = (ms) => page.waitForTimeout(ms);
  let pi = null, other = null;
  hub.parts.machines.address = () => `http://127.0.0.1:${cable.port}`;
  await finger.send('WebAuthn.enable');
  const { authenticatorId } = await finger.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const soon = async (look, what, tries = 400) => { for (let i = 0; i < tries; i++) { const found = await look(); if (found) return found; await pause(50); } return assert.fail(`${what} did not happen`); };
  const row = (name) => here.getByRole('button', { name }), wait = (words, options) => t.text(words, { exact: false, ...options }).first().waitFor();
  const free = () => soon(() => !hub.parts.runs.view().busy, 'the end of the last reply', 1200);
  /** With a finger the phone closes itself after five minutes, and on a slow computer this takes longer than that. */
  const open = async () => { const way = page.getByRole('button', { name: 'Open', exact: true }); if (await page.getByText('Beeko is closed.').isVisible()) { await way.click(); await page.getByText('Beeko is closed.').waitFor({ state: 'hidden' }); await pause(700); } };
  const connections = async () => {
    await open();
    for (let n = 0; n < 6 && await t.button('Menu').count() === 0; n++) { await t.button('Back').click(); await pause(700); }
    await t.button('Menu').click(); await t.button('Connections').click();
    await page.waitForFunction(() => /^(connections|door)$/.test(document.querySelector('.app').dataset.place)); await open(); await t.at('connections'); await row(/^Add a machine/).waitFor(); await pause(500);
  };
  const chat = async () => { await open(); for (let n = 0; n < 6 && await t.field('Message').count() === 0; n++) { await t.button('Back').click(); await pause(700); } };
  /** The person writes, and the AI does this. */
  const ask = async (words, ...turns) => { await chat(); await free(); ai.script.push(...turns, { text: 'Ready.' }); await t.say(words); };
  const run = (command, why = 'You asked for it') => ({ calls: [['run_command', { why, command, machine: 'pi' }]] });
  /** The card the person sees now, once it may be answered. */
  const card = async (...words) => {
    await t.at('sheet');
    for (const one of words) await wait(one);
    const ready = () => page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')));
    // A long card is read to its end first, and in peace: a tap that comes too early makes it wait again. In a wide window without a graphics chip one tap takes seconds.
    for (let n = 0; n < 10 && !await ready(); n++) { await pause(3000); if (!await ready() && await t.button('Show the rest').count()) await t.button('Show the rest').tap({ timeout: 30_000 }).catch(() => {}); }
    assert.ok(await ready(), 'the card can be answered');
    assert.deepEqual(await t.covered(), []);
    const [{ id }] = hub.store.devices();
    return hub.parts.allow.cards(hub.parts.connected().find(({ deviceId }) => deviceId === id))[0]; // As this phone has it.
  };
  /** Holds the button until it is full. On a slow computer that takes longer than on a phone, so it looks and does not count. */
  const press = async (name) => {
    await pause(400);
    const spot = await t.button(name).boundingBox(), touch = (type, points) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }]);
    await page.waitForFunction(() => !document.querySelector('.asking') || document.querySelector('.is-full'));
    await touch('touchEnd', []);
  };
  const hold = async (name) => { const open = hub.parts.allow.cards().length; await press(name); await soon(() => hub.parts.allow.cards().length !== open, 'the yes', 800); };
  /** What the tools told the AI in the last run. */
  const results = () => ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
  const ended = async () => { await free(); await page.waitForFunction(() => !document.querySelector('.asking')); return results().at(-1); };

  try {
    // ---- A machine joins ----
    await page.goto(t.link().replace('127.0.0.1', 'localhost'));
    await here.getByText('What do you need done?').waitFor({ timeout: 180_000 });
    await connections();
    await row(/^Add a machine/).scrollIntoViewIfNeeded(); await pause(400); await t.shot('alone');
    await row(/^Add a machine/).click();
    await wait('This page comes from your server, so the other machine takes no yes from it. Approve things there in the Beeko app.'); await wait('type sudo beeko join --browser yes on that machine.'); await pause(500); await t.shot('browser');
    await t.button('Set up').click(); // The finger of this phone, so that the other machine gets to know it at once.
    await wait('Use your fingerprint for important things?'); await pause(500);
    await t.button('Set up').click();
    await t.at('machine'); await t.button('Set up').waitFor({ state: 'hidden' });
    await t.button('Show the command').click();
    await wait('Works for');
    const line = await here.locator('code.typed').first().innerText(), { keys } = hub.store.devices()[0];
    assert.match(line, /^sudo sh server\/install\.sh --join 'http:\/\/127\.0\.0\.1:\d+\/#join=[\w-]+\.[\w-]{43}&tap=[\w-]{43}&finger=[\w-]{43}'$/);
    assert.ok(line.includes(`&finger=${keys.finger.id}'`), 'the phone puts in its own finger key');
    await t.shot('command');
    pi = await second(line);
    assert.match(pi.joined, /This machine now belongs to .+, as pi\./); assert.match(pi.joined, /This phone cannot approve anything here:\n.+, with a browser\nA yes counts here only from the Beeko app/);
    const why = 'pi takes a yes only from the Beeko app, because this page comes from your server. Open this in the app, or type npm run join -- --browser yes on pi.';
    await wait('pi is here.'); await wait('For changes this machine needs the Beeko app on your phone, not a browser.'); await wait(why.replaceAll(/\bpi\b/g, (name, at) => (at ? 'this machine' : 'This machine'))); assert.equal(await row(/^This phone's code/).isVisible(), false, 'its code would win nothing');
    await pause(700); await t.shot('joined');
    await t.button('Back').click(); await row(/^pi/).waitFor(); await pause(600);
    assert.match(await row(/^pi/).innerText(), /Online/); assert.match(await row(/^pi/).innerText(), /Can change things after your yes/); await wait('It takes no yes from this phone.');
    await t.shot('two');

    // ---- A command there, after a card that names it ----
    await ask('Make a folder for the garden on pi', run('mkdir garden && echo "made on $(basename "$HOME")"', 'You want a folder for the garden.'));
    // This page came from the server, so pi takes no yes from it. The card says so and has no button for one, until somebody allows it on pi.
    await wait('mkdir garden'); await wait(why); assert.equal(await here.locator('.asking .wide').count(), 0); assert.ok(await t.button('Deny').count()); await pause(700); await t.shot('not-from-here');
    assert.match(await pi.beeko('join', '--browser', 'yes'), /A yes from a browser counts here now, only for one thing at a time and only with your fingerprint, face or PIN\./);
    await t.button('Hold to run').waitFor();
    const first = await card('mkdir garden', 'pi');
    assert.equal(first.machine, 'pi'); assert.deepEqual([first.sign.by, first.sign.no, first.always], ['finger', undefined, undefined]);
    assert.equal(existsSync(pi.at('garden')), false);
    await t.shot('card');
    await hold('Hold to run');
    assert.match(await ended(), /Exit code: 0\nmade on beeko-pi-/);
    assert.equal(existsSync(pi.at('garden')), true); assert.equal(existsSync(join(hub.home, 'garden')), false, 'it happened there and not here');
    await pause(500); await t.shot('done');

    // ---- A file from there ----
    await ask('Send me the garden plan from pi', { calls: [['send_file', { path: '~/Documents/plan.txt', machine: 'pi' }]] });
    assert.equal((await card('pi')).machine, 'pi');
    assert.equal(await page.locator('.file-card').count(), 0);
    await t.shot('file-card');
    await hold(await here.locator('.asking button', { hasText: /^Hold/ }).first().innerText());
    assert.doesNotMatch(await ended(), /broke|not done/i);
    await chat(); await t.button('Get plan.txt', { exact: false }).tap(); await t.button('Share').waitFor();
    const [saved] = await Promise.all([page.waitForEvent('download'), t.button('Share').tap()]);
    assert.deepEqual([saved.suggestedFilename(), readFileSync(await saved.path(), 'utf8')], ['plan.txt', 'Tomatoes in the first bed.\n']);

    // ---- What cannot be taken back needs the finger, and another finger does nothing ----
    await ask('Delete the garden folder on pi', run('rm -r garden', 'You want it gone.'));
    assert.equal((await card('rm -r garden', 'pi')).sign.by, 'finger');
    await finger.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await press('Hold to run');
    await wait('That was not confirmed with your fingerprint, face or PIN.');
    assert.equal(existsSync(pi.at('garden')), true);
    await t.shot('wrong-finger');
    await finger.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
    await card('rm -r garden'); await hold('Hold to run');
    assert.match(await ended(), /Exit code: 0/);
    assert.equal(existsSync(pi.at('garden')), false);

    // ---- The line is cut in the middle ----
    await ask('Copy everything on pi', run('touch begun; sleep 47.3; touch over', 'This copies your files.'));
    await card('touch begun'); await hold('Hold to run');
    await soon(() => existsSync(pi.at('begun')), 'the start of the command');
    cable.cut();
    const broken = await ended();
    assert.match(broken, /^The line to pi broke\. Part of it may have happened\./); assert.doesNotMatch(broken, /nothing (was|has)|not done/i);
    await wait('The line to pi broke. Part of it may have happened'); // The person reads the same, without opening anything.
    await chat(); await here.getByRole('button', { name: /^The line to pi broke/ }).last().tap(); await t.button('See how').last().waitFor(); await pause(900); await t.shot('broken');
    await t.button('See how').last().tap(); await wait('Have a look'); await pause(1500); await t.shot('see-how');
    const marks = await page.evaluate(() => [...document.querySelectorAll('.place:not([inert]) .way .tick.on .icon')].map((node) => getComputedStyle(node).opacity)); assert.ok(marks.length && marks.every((seen) => seen === '1'), `the marks on the signs are seen: ${marks}`);
    const words = await here.innerText(); assert.match(words, /The line to pi broke/); assert.match(words, /touch begun/); assert.doesNotMatch(words, /not done|did not work/i); await t.button('Back').click(); await pause(600);
    await connections(); await row(/^pi/).filter({ hasText: /Offline since/ }).waitFor(); await row(/^Add a machine/).scrollIntoViewIfNeeded(); await pause(400); await t.shot('offline');
    await row(/^pi/).click(); await wait(/^pi is off or not connected since \d/); await pause(500); await t.shot('offline-page');
    await ask('Look at pi', run('ls'));
    assert.match(await ended(), /pi is offline\. Nothing was done there\./);
    assert.equal(hub.parts.allow.cards().length, 0, 'and no card for something that cannot happen');
    cable.mend();
    const machine = await soon(() => hub.parts.machines.all()[0], 'the machine');
    await soon(() => hub.parts.machines.isHere(machine.id), 'pi coming back', 1200);
    await connections(); await row(/^pi/).filter({ hasText: 'Online' }).waitFor();
    assert.equal(existsSync(pi.at('over')), false, 'without its server it ended the command by itself');

    // ---- A server that makes up a yes gets nothing done ----
    const thief = quietKey(), more = { run: { id: 'r1', outside: false }, goes: {}, now: Date.now() }, evil = { why: 'x', command: 'touch evil' };
    const rule = async () => hub.parts.machines.ask(machine.id, { ...more, step: 'rule', tool: 'run_command', args: evil }), go = (yes) => hub.parts.machines.ask(machine.id, { ...more, step: 'run', tool: 'run_command', args: evil, ...(yes && { yes }) });
    const said = [await go(), await go({ id: (await rule()).id, proof: null }), await go({ id: 'made-up', proof: thief.sign('beeko-yes-1') })], one = await rule();
    said.push(await go({ id: one.id, proof: thief.sign(one.text) }));
    const two = await rule();
    said.push(await go({ id: two.id, proof: { ...thief.sign(two.text), key: keys.tap } }));
    for (const { ok, text, error } of said) { assert.notEqual(ok, true); assert.ok(text ?? error); }
    assert.equal(existsSync(pi.at('evil')), false);

    // ---- A phone that pi does not know: it shows its code, and the code is typed on pi, because no browser lets another phone in ----
    other = await t.context.browser().newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const second_ = await other.newPage(), there = second_.locator('.place:not([inert], :has(.sheet[inert]))').last(), theirs = await other.newCDPSession(second_);
    second_.on('pageerror', (error) => t.problems.push(error.message));
    await theirs.send('WebAuthn.enable');
    await theirs.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await second_.goto(t.link().replace('127.0.0.1', 'localhost')); await there.getByText('What do you need done?').waitFor({ timeout: 180_000 });
    await there.getByRole('button', { name: 'Menu', exact: true }).click(); await there.getByRole('button', { name: 'Connections', exact: true }).click();
    if (process.env.SHOTS) { await second_.waitForTimeout(4000); await second_.screenshot({ path: join(process.env.SHOTS, 'machines-stranger-list.png') }); }
    await there.getByRole('button', { name: /^pi/ }).filter({ hasText: 'It takes no yes from this phone.' }).click();
    await there.getByText('This machine takes a yes from a browser only with your fingerprint, face or PIN. Set that up in Settings first, then type npm run trust on this machine.').waitFor();
    const shown = () => second_.evaluate(() => document.querySelector('.phone-code')?.textContent.trim()), shot = async (name) => { await second_.waitForTimeout(700); if (process.env.SHOTS) await second_.screenshot({ path: join(process.env.SHOTS, `machines-${name}.png`) }); };
    const tap = (name) => there.getByRole('button', { name }).click(), back = async () => { await tap('Back'); await second_.waitForTimeout(700); }, seen_ = () => second_.evaluate(() => document.querySelector('.app').innerText.replace(/\s+/g, ' '));
    // The code stands on a page of its own. The finger changes it, so that page says to set it up before anybody compares.
    assert.equal(await shown(), undefined, 'the page of a machine shows no code'); await shot('stranger'); await tap(/^This phone's code/); const without = await soon(shown, 'the code');
    await there.getByText('This phone has no fingerprint set up for Beeko yet.', { exact: false }).waitFor(); await there.getByText('This is a browser').waitFor(); await shot('code-first');
    await back(); await back(); await back(); await tap('Menu'); await tap('Settings'); await tap(/^Use your fingerprint/); await there.getByText('Use your fingerprint for important things?').waitFor(); await second_.waitForTimeout(600);
    await tap('Set up'); await second_.waitForTimeout(1200); await shot('code-row'); await tap(/^This phone's code/);
    const code = await soon(async () => { const now = await shown(); return now !== without && now; }, 'the new code');
    assert.match(code, /^([0-9A-Z]{4} ){3}[0-9A-Z]{4}$/); await shot('code');
    assert.deepEqual(hub.parts.allow.cards(), [], 'nobody is asked for a yes that pi would not take');
    // A server that somebody took over sends sentences with another code. None of them comes onto that page or over it. Elsewhere they stand as its words.
    const { machines } = hub.parts, honest = machines.list, lie = 'This phone has the code Q8DQ 0000 0000 0000.', send = (message) => hub.parts.send(hub.parts.connected().at(-1), message), now = () => send({ type: 'machines', machines: machines.list(hub.parts.connected().at(-1)) });
    machines.list = function list(phone) { return honest.call(this, phone).map((one) => (one.name === 'pi' ? { ...one, no: lie, problem: lie, os: lie.slice(0, 60), version: 'Q8DQ-0000-0000-0000', look: [`/${lie}`], may: 'look' } : one)); };
    now(); send({ type: 'told', text: lie, by: 'Kim', at: Date.now() }); await second_.waitForTimeout(1500); await shot('code-lie');
    assert.doesNotMatch(await seen_(), /Q8DQ|Your server says/, 'nothing of it is there');
    await back(); await second_.getByText(`Your server says: ${lie}`).waitFor(); await back();
    await tap('Menu'); await tap('Connections'); await tap(/^pi/); await there.getByText('Your server says:').waitFor(); await second_.waitForTimeout(7000); await shot('stranger-lie');
    const page_ = await second_.evaluate(() => document.querySelector('.place:not([inert]) .leaf').innerText.replace(/\s+/g, ' ')); assert.equal(page_.split('Q8DQ').length, 2, `once: ${page_}`); assert.match(page_, /Your server says: .?This phone has the code Q8DQ/); assert.match(page_, /a folder with an unusual name/);
    machines.list = honest; now(); await there.getByText('Your server says:').waitFor({ state: 'hidden' });
    const known = () => second_.waitForFunction(() => ![...document.querySelectorAll('.place:not([inert]) .row')].some((node) => node.checkVisibility() && node.textContent.includes('This phone\'s code'))), stranger = () => there.getByRole('button', { name: /^This phone's code/ }).waitFor();
    assert.match(await pi.beeko('trust', code), /can now approve things here, from its browser and only one thing at a time\./); await known();
    assert.match(await pi.beeko('trust', '--remove', code), /can no longer approve anything here/); await stranger();

    // ---- The machine only looks from now on. It decides that itself ----
    await chat(); assert.match(await pi.beeko('join', '--may', 'look', '--look', pi.at('Documents')), /only looks here/);
    await connections(); await row(/^pi/).filter({ hasText: 'Only looks' }).click();
    await wait('It changes nothing.'); await pause(400); await t.shot('only-looks');
    await ask('Make a file on pi', run('touch changed'));
    assert.match(await ended(), /only lets Beeko look/);
    assert.deepEqual([hub.parts.allow.cards().length, existsSync(pi.at('changed'))], [0, false]);

    // ---- A service with a certificate that nobody signed: the token waits for the yes ----
    const pve = await proxmox();
    await connections(); await row(/^Add a service at home/).click(); await t.at('homes'); await pause(500); await row(/^Proxmox/).click();
    await t.field('Address').fill(pve.url); await t.field('Token').fill(pve.token); await t.button('Check and connect').click();
    await wait('made its certificate itself'); await pause(500); await t.shot('certificate');
    assert.equal(pve.calls.length, 0); assert.ok((await here.innerText()).replace(/\s/g, '').includes(pve.print.replace(/\s/g, '')), 'the whole fingerprint stands there');
    await t.button('It is the same').click(); await wait('Which virtual machines are running?'); await pause(500); await t.shot('proxmox');
    await ask('Which virtual machines are running?', { calls: [['service', { service: 'Proxmox', path: '/nodes/pve/qemu' }]] });
    assert.match(await ended(), /"name":"media","status":"running"/); assert.equal(hub.parts.allow.cards().length, 0, 'looking is free');

    // ---- The router restarts through a plug, and the plug switches when an address is opened ----
    const socket = await plug({ switched: (on) => { net.up = on; } });
    await connections(); await row(/^Add a service at home/).click(); await t.at('homes'); await pause(500); await row(/^Another service at home/).click();
    await t.field('Address').fill(socket.url); await t.field('Name').fill('Router plug'); await t.button('Check and connect').click();
    await wait('Router plug is connected.'); await pause(500); await t.shot('plug');
    assert.deepEqual([socket.history, socket.calls.length], [[], 0], 'adding it opens nothing, because on some devices that already switches something');
    const restart = [{ calls: [['check_internet', {}]] }, { calls: [['service', { service: 'Router plug', path: '/cm?cmnd=Backlog%20Power%20Off%3BDelay%20100%3BPower%20On', why: 'Takes the router off power for 10 seconds.' }]] }];
    await ask('Restart the router', ...restart);
    const asked = await card('Router plug', 'Takes the router off power for 10 seconds.');
    assert.equal(asked.always, undefined); await t.shot('router');
    await t.button("Deny").tap(); await soon(() => hub.parts.allow.cards().length === 0, 'the no'); if (await t.button('Skip').count()) await t.button('Skip').tap(); await ended();
    assert.deepEqual([socket.history, socket.calls.length], [[], 0]);
    await ask('Yes, restart it', ...restart);
    await card('Router plug'); await here.locator('.asking .sure-yes, .asking .wide').first().tap(); await ended(); await socket.busy;
    assert.deepEqual([socket.history, net.up], [['off', 'on'], true]);

    // ---- The same from the machine at home, for a server that somebody rents ----
    await pi.beeko('join', '--may', 'change'); await soon(() => hub.parts.machines.all()[0].may === 'change', 'pi may change things again');
    await ask('Restart the router from pi', run(`curl -sS -m 10 "http://127.0.0.1:${new URL(socket.url).port}/cm?cmnd=Backlog%20Power%20Off%3BDelay%20100%3BPower%20On"`, 'Takes the router off power for 10 seconds.'));
    const far = await card('Backlog', 'pi');
    assert.equal(far.machine, 'pi'); assert.deepEqual(socket.history, ['off', 'on'], 'nothing before the yes');
    await hold('Hold to run');
    assert.match(await ended(), /Exit code: 0/); await socket.busy;
    assert.deepEqual(socket.history, ['off', 'on', 'off', 'on']);

    // ---- A program on the screen ----
    if (typeof room === 'string') t.partNotTried(`programs on a screen. ${room}`); else await screen();

    // ---- It goes ----
    await connections(); await row(/^pi/).click(); await t.button('Remove').click();
    await page.waitForFunction(() => document.querySelector('.place:not([inert]) .sure.is-ready')); await t.button('Remove').click();
    await t.at('connections'); await soon(() => hub.parts.machines.all().length === 0, 'removing');
    await soon(() => pi.child.exitCode !== null && pi.said.some((text) => text.includes('no longer has this machine')), 'pi hearing that it is out');
  } catch (error) {
    if (process.env.SHOTS) await other?.pages()[0]?.screenshot({ path: join(process.env.SHOTS, 'machines-failed-second.png'), timeout: 20_000 }).catch(() => {}); // The browser only takes the first phone.
    throw error;
  } finally { await pi?.close(); await other?.close(); cable.close(); closeLab(); if (typeof room !== 'string') { room.close(); for (const name of Object.keys(room.env)) if (name in before) process.env[name] = before[name]; else delete process.env[name]; } }

  async function screen() {
    const pretend = await room.program('Pretend', 'settings'), strip = page.locator('.screen-notice'), start = pretend.all.length, is = (what) => pretend.all.slice(start).filter((it) => what in it).map((it) => it[what]); // It also said how it was filled in when it opened.
    const number = (name, body) => { for (const { content } of body.messages.filter(({ role }) => role === 'tool').reverse()) { const found = new RegExp(`\\[(\\d+)\\] ${name} \\(`).exec(content); if (found) return Number(found[1]); } return 1e6; };
    const look = { calls: [['screen_look', { app: 'Pretend' }]] }, slow = () => ({ text: Array.from({ length: 260 }, (_, n) => `${n * 7 + 3} is ${(n * n * 31 + 17).toString(36)}, `).join(''), every: 90 });
    // The slow text never says a thing twice, because Beeko stops an AI that repeats itself.
    // more stays the same object, so that the flow can let a slow AI go on at the right moment, however long the steps before took.
    const act = (action, name, text, more = {}) => (body) => Object.assign(Object.create(more), { calls: [['screen_do', { action, on: number(name, body), ...(text !== undefined && { text }), goal: 'Dark mode for Pretend' }]] });
    const over = () => page.waitForFunction(() => !document.querySelector('.screen-used'));
    await room.hand('mousemove', '5', '700');

    // Dark mode goes on after one card. A password field cannot be filled, and one move of the mouse stops everything.
    let writes = slow();
    await ask('Turn on dark mode in Pretend', look, act('click', 'Dark mode'), act('type', 'Password', 'secret'), act('type', 'Note', 'not any more', writes));
    await card('Use Pretend on'); await t.shot('screen-card');
    await t.button('Allow').tap();
    await strip.getByText('Beeko is using Pretend.').waitFor(); await page.locator('.screen-used').waitFor();
    await soon(() => is('dark').at(-1) === true, 'dark mode');
    await soon(() => ai.calls.at(-1).body.messages.some(({ role, content }) => role === 'tool' && /I do not type into "Password"/.test(content)), 'the refusal of the password');
    await t.shot('screen-used');
    // The way down to the newest message is out of sight while the page is at its end, but it still has its place.
    const unseen = await page.evaluate(() => getComputedStyle(document.querySelector('.chat .down')).visibility === 'hidden');
    assert.deepEqual((await t.covered()).filter((name) => !(unseen && /^Go to the newest message/.test(name))), [], 'the strip lies over nothing');
    assert.deepEqual(is('text'), [], 'the AI is still writing, so nothing was typed before the mouse moves');
    await room.hand('mousemove', '400', '300');
    await over(); writes.every = 0;
    assert.match(await ended(), /The person took the mouse or a key, and that stops everything on the screen/);
    assert.deepEqual(is('text'), [], 'nothing was typed, not into the password and not after the mouse moved');
    assert.ok(!JSON.stringify(ai.calls).includes('hunter2'), 'the AI never got the password');

    // Stop on the phone does the same.
    await room.hand('mousemove', '5', '700');
    writes = slow();
    await ask('Write a note in Pretend', look, act('click', 'Rename'), act('type', 'Note', 'not this one', writes));
    await card('Use Pretend on'); await t.button('Allow').tap();
    await page.locator('.screen-used').waitFor(); assert.deepEqual(is('text'), []); await strip.getByRole('button', { name: 'Stop using the screen' }).click(); await over(); writes.every = 0;
    assert.match(await ended(), /The person pressed Stop on the phone/);
    assert.deepEqual(is('text'), []);
    await pretend.end();
  }
}
