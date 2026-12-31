// The home lab and the home, from an empty list to what really happened there: connecting with a key, looking, a restart with what depends on it, a delete, and services that another machine reaches.
import assert from 'node:assert/strict';
import { machine } from '../arm-world.js';
import { later } from '../../../shared/later.js';
import { fakeHome } from '../helpers.js';
import { adguard, closeLab, kuma, ownCertificate, pihole, portainer, proxmox, stand } from '../lab-stand.js';
import { asApp } from './phone.mjs';

export const about = 'home lab: six services from a wrong key to the first answer, cards that say what depends on it, a delete, Beeko itself, the home, and a machine that reaches a service for the server';
export const options = { phone: { viewport: process.env.WIDE ? { width: 1280, height: 800 } : { width: 390, height: 844 } } }; // WIDE=1 is the window on a computer.

export default async function homelab(t) {
  const { page, ai, hub, here } = t, pause = (ms) => page.waitForTimeout(ms), row = (name) => here.getByRole('button', { name }), wait = (words) => t.text(words, { exact: false }).first().waitFor();
  const soon = async (look, what, tries = 800) => { for (let i = 0; i < tries; i++) { const found = await look(); if (found) return found; await pause(50); } return assert.fail(`${what} did not happen`); };
  const next = ai.next.bind(ai); // The question whether everything was done finds nothing wrong, so that it takes no turn of the script.
  ai.next = (key, body) => { if (!String(body.messages.at(-1).content).startsWith('The person has your last answer now')) return next(key, body); ai.calls.push({ key, body }); return { text: 'OK' }; };
  const back = async (there) => { for (let n = 0; n < 6 && !await there(); n++) { await t.button('Back').click(); await pause(700); } };
  const menu = async (name) => { await back(async () => await t.button('Menu').count() > 0); await t.button('Menu').click(); await pause(500); await t.button(name).click(); await pause(700); };
  const connections = async () => { await menu('Connections'); await t.at('connections'); await row(/^Add a service at home/).waitFor(); };
  const chat = () => back(async () => await t.field('Message').count() > 0);
  const ask = async (words, ...turns) => { await chat(); await soon(() => !hub.parts.runs.view().busy, 'the end of the last reply'); ai.script.push(...turns); await t.say(words); };
  const use = (service, path, more = {}) => ({ calls: [['service', { service, path, ...more }]] }), post = (service, path, why, body) => use(service, path, { method: 'POST', why, ...(body && { body: JSON.stringify(body) }) });
  const card = async (...words) => {
    await t.at('sheet');
    for (const one of words) await wait(one);
    const ready = () => page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')));
    for (let n = 0; n < 10 && !await ready(); n++) { await pause(2000); if (!await ready() && await t.button('Show the rest').count()) await t.button('Show the rest').tap({ timeout: 30_000 }).catch(() => {}); }
    assert.ok(await ready(), 'the card can be answered'); assert.deepEqual(await t.covered(), []); await pause(700);
    return hub.parts.allow.cards()[0];
  };
  const gone = async () => { await page.waitForFunction(() => !document.querySelector('.asking')); await pause(500); };
  const no = async () => { await t.button("Deny").click(); await pause(600); if (await t.button('Skip').count()) await t.button('Skip').click(); await gone(); };
  const ended = async () => { await soon(() => !hub.parts.runs.view().busy, 'the end of the reply'); return ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content).at(-1); };
  /** Opens the form of a service, and fills it. */
  const form = async (name, fields) => { await connections(); await row(/^Add a service at home/).click(); await t.at('homes'); await pause(500); await row(name).click(); await t.field('Address').waitFor(); for (const [label, value] of Object.entries(fields)) await t.field(label).fill(value); };
  const go = () => t.button('Check and connect').click(), changes = ({ calls }) => calls.filter(({ method }) => method !== 'GET').map(({ method, url }) => `${method} ${url}`);
  const pve = await proxmox(), box = await portainer(), hole = await pihole(), dns = await adguard(), watch = await kuma();
  const home = await fakeHome({
    'light.kitchen': { state: 'on', room: 'Kitchen', attributes: { friendly_name: 'Kitchen lamp', brightness: 128 } }, 'light.hall': { state: 'off', room: 'Hall', attributes: { friendly_name: 'Hall lamp' } },
    'climate.living': { state: 'heat', room: 'Living room', attributes: { friendly_name: 'Living room heating', current_temperature: 19, temperature: 20 } }, 'switch.router': { state: 'on', attributes: { friendly_name: 'Router plug' } },
  });
  const old = box.token;
  let pi = null;

  try {
    // ---- Nothing is connected yet ----
    await asApp(t); await t.pair(); await connections(); // Another machine takes a service only from the app.
    await row(/^Add a service at home/).scrollIntoViewIfNeeded(); await pause(500); await t.shot('empty');
    await row(/^Add a service at home/).click(); await t.at('homes'); await row(/^Another service at home/).waitFor(); await pause(600); assert.deepEqual(await t.covered(), []); await t.shot('add-at-home');
    await t.button('Another online service').click(); await t.at('connection'); await pause(700); await t.shot('another-online'); await t.button('Back').click(); await t.at('homes');

    // ---- A name and a password, first the wrong one ----
    await form(/^AdGuard Home/, { Address: dns.url }); await t.shot('adguard-form');
    await go(); await wait('Enter the name.');
    await t.field('Name there').fill('ada'); await t.field('Password').fill('wrong'); await go();
    await wait('adguard.test did not accept this name and password.'); await pause(500); await t.shot('wrong-password');
    await t.field('Password').fill(dns.password); await go(); await wait('AdGuard Home is connected.'); await pause(600); await t.shot('adguard-connected');

    // ---- A certificate that Proxmox made itself, and the others ----
    await form(/^Proxmox/, { Address: pve.host, Token: pve.token }); await go();
    await wait('made its certificate itself'); assert.equal(pve.calls.length, 0, 'the token was sent before anybody compared the certificate');
    await pause(500); await t.shot('certificate'); await t.button('It is the same').click(); await wait('Which virtual machines are running?');
    await form(/^Portainer/, { Address: 'http://portainer.test:1', Token: box.token }); await go(); await wait('nothing answers on port 1'); await pause(400); await t.shot('nothing-there');
    await t.field('Address').fill(box.url); await go(); await wait('Portainer is connected.');
    await form(/^Pi-hole/, { Address: hole.url, Token: hole.token }); await go(); await wait('Pi-hole is connected.');
    await connections(); await row(/^Add a service at home/).scrollIntoViewIfNeeded(); await pause(500); await t.shot('connected');

    // ---- Looking ----
    await ask('Is everything running at home?', { calls: [['service', { service: 'Proxmox', path: '/nodes/pve/qemu' }], ['service', { service: 'Portainer', path: '/endpoints/1/docker/containers/json?all=1' }], ['service', { service: 'AdGuard Home', path: '/stats' }]] },
      { text: 'Almost everything runs.\n\n- **Proxmox:** media runs since 3 days, home-assistant is off\n- **Portainer:** all 6 containers are up\n- **AdGuard Home:** blocked 500 of 4,000 questions in the last 24 hours' });
    assert.match(await ended(), /"share":"12\.5 %"/); await wait('Almost everything runs.'); await pause(900); await t.shot('all-at-once');

    // ---- What depends on it ----
    await ask('Restart the database of the shop', post('Portainer', '/endpoints/1/docker/containers/shop-db-1/restart', 'The database answers slowly.'), { text: 'All right, I left it as it is.' });
    await card('Restart the container shop-db-1', 'shop-app-1 needs it and may stop working.'); await t.shot('depends'); await no(); await ended();
    assert.deepEqual(changes(box), [], 'a no is a no');
    await ask('Restart media', post('Proxmox', '/nodes/pve/qemu/100/status/reboot', 'Restarts the media server.'), { text: '**media** is running again.' });
    await card('Restart media (100)', 'it has run for 3 days'); await t.shot('restart');
    const details = page.locator('.card-request'), address = details.getByText('/api2/json/nodes/pve/qemu/100/status/reboot'); // Words first, and the request behind them for whoever wants to read it.
    assert.equal(await address.isVisible(), false); await details.locator('summary').click(); await address.waitFor(); assert.equal(await details.getByText('POST', { exact: true }).isVisible(), true); await pause(700); await t.shot('details');
    await details.locator('summary').click(); await card('Restart media (100)'); await t.button('Restart').tap(); await gone(); await ended();
    assert.deepEqual(changes(pve), ['POST /api2/json/nodes/pve/qemu/100/status/reboot']); await row(/^1 step, checked/).last().click();
    await here.locator('li.step').filter({ hasText: 'Asked Proxmox to restart media (100)' }).waitFor(); await pause(600); await t.shot('asked'); await t.button('See how').last().click(); await t.at('work'); await pause(700); await row(/^Checks,/).click(); await wait('media (100) is running'); await pause(700); await t.shot('looked-again');
    hub.parts.services.me = { container: 'beee'.padEnd(64, '0'), cards: [], names: [] };
    await ask('Stop the container of Beeko', post('Portainer', '/endpoints/1/docker/containers/beeko-beeko-1/stop', 'You asked for it.'), { text: 'All right, I keep running.' });
    await card('Beeko itself runs in this container'); await t.shot('beeko-itself'); await no(); await ended();

    // ---- Deleting ----
    pve.backups = [{ vmid: 101, ctime: Math.floor(Date.now() / 1000) - 9 * 86_400 - 60, volid: 'backups:backup/x.vma.zst' }];
    await ask('Delete the machine home-assistant', use('Proxmox', '/nodes/pve/qemu/101', { method: 'DELETE', why: 'You no longer need it.' }), { text: 'All right, it stays.' });
    await card('Delete the virtual machine home-assistant (101)', 'The last backup that Beeko finds is 9 days old.'); await t.shot('delete');
    assert.equal(await t.button('Hold to delete').count(), 1, 'one tap is not enough'); await no(); await ended(); assert.ok(pve.guests[101]);
    await ask('Delete the container of Beeko', use('Portainer', '/endpoints/1/docker/containers/beeko-beeko-1', { method: 'DELETE' }), { text: 'I cannot do that. Beeko itself runs in there, so do it in Portainer.' });
    assert.match(await ended(), /No card can allow that/); assert.deepEqual(changes(box), []);

    // ---- For everybody at home ----
    await ask('Turn AdGuard Home off for 5 minutes', post('AdGuard Home', '/protection', 'A page may work without it.', { enabled: false, duration: 300_000 }), { text: 'AdGuard Home is off for 5 minutes. It comes back by itself.' });
    await card('Switch blocking off for 5 minutes', 'This counts for every device at home.'); await t.shot('for-everybody'); await t.button('Turn off').tap(); await gone(); await ended(); assert.equal(dns.pause, 300_000);

    // ---- A key that no longer counts ----
    box.refuses = true;
    await ask('Which containers are down?', use('Portainer', '/endpoints/1/docker/containers/json?all=1'), { text: 'Portainer no longer takes my token. Give me a new one under Connections.' }); await ended();
    await connections(); await row(/^Portainer/).scrollIntoViewIfNeeded(); await pause(400); await t.shot('needs-you');
    await row(/^Portainer/).click(); await wait('did not accept this token any more'); await pause(400); await t.shot('new-token');
    box.refuses = false; await t.field('New token').fill(old); await go(); await wait('Which containers are not running?');

    // ---- Lights, a plug, and a Home Assistant with its own certificate ----
    if (later.smartHome) {
    await menu('Lights and home'); await t.field('Address').waitFor(); await t.shot('home-empty');
    await t.field('Address').fill('http://127.0.0.1:1'); await t.field('Home Assistant token').fill('x'); await t.button('Check and save').click(); await wait('Is Home Assistant running, and is the port right?'); await pause(400); await t.shot('home-off');
    const own = await stand('home.test', () => ({ message: 'API running.' }), { secure: ownCertificate('home') });
    await t.field('Address').fill(own.url.replace('home.test', '127.0.0.1')); await t.button('Check and save').click(); await wait('Home Assistant made its certificate itself'); assert.equal(own.calls.length, 0); await pause(500); await t.shot('home-certificate');
    await t.field('Address').fill(home.url); await t.field('Home Assistant token').fill(home.token); await t.button('Check and save').click(); await wait('Which lights are on?'); await pause(600); await t.shot('home-connected');
    await ask('Turn off the kitchen lamp', { calls: [['home_set', { device: 'light.kitchen', action: 'off' }]] }, { text: 'The kitchen lamp is off.' }); await ended(); await wait('The kitchen lamp is off.'); assert.equal(home.states['light.kitchen'].state, 'off');
    await ask('Turn off the router plug', { calls: [['home_set', { device: 'switch.router', action: 'off' }]] }, { text: 'All right, it stays on.' });
    await card('Turn off Router plug?', 'nobody can switch it on again from here'); await t.shot('router-plug'); await no(); await ended(); assert.equal(home.states['switch.router'].state, 'on');
    }

    // ---- A service in another network ----
    hub.parts.machines.address = () => t.origin;
    await connections(); await row(/^Add a machine/).click(); await t.button('Show the command').click(); await wait('Works for');
    pi = await machine({ parts: hub.parts, origin: t.origin }, await here.locator('code.typed').first().innerText(), { name: 'pi' }); await wait('pi is here.');
    await form(/^Uptime Kuma/, { Address: watch.url.replace('kuma.test', '127.0.0.1'), Token: watch.token }); assert.ok(await here.getByRole('radio', { name: 'Test PC' }).isChecked(), 'a server at home reaches it itself, unless the person says so'); await here.getByRole('radio', { name: 'pi' }).check({ force: true }); await wait('It goes to pi and stays there.'); await pause(500); await t.shot('through-form');
    await go(); await card('Let pi use Uptime Kuma?', 'It stays on pi.'); assert.equal(watch.calls.length, 0); await t.shot('through-card'); await t.button('Allow').tap(); await gone();
    await wait('through pi'); await pause(600); await t.shot('through-connected'); assert.deepEqual(hub.store.read('services.json', []).filter(({ name }) => name === 'Uptime Kuma'), [], 'the token lies on pi and not here');
    await ask('Is everything up?', use('Uptime Kuma', '/metrics'), { text: 'One thing is down: **Backup**, since this morning.' }); assert.match(await ended(), /the machine pi/); await wait('One thing is down'); await pause(700); await t.shot('through-answer');
    const everything = JSON.stringify(ai.calls); for (const secret of [dns.password, old, watch.token, home.token, hole.token, pve.token.split('=')[1]]) assert.equal(everything.includes(secret), false, 'a key reached the AI');
  } finally { closeLab(); home.close(); await pi?.close(); }
}
