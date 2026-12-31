// A server that somebody rents and two machines at home with the same name: why the internet there is slow, whose card it is, a yes that counts for one of them only, and one that was stolen.
// Both machines are programs of their own with a home folder each. Only what the first one measured is made up.
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { second } from '../second-machine.js';
import { asApp } from './phone.mjs';

export const about = 'two machines at home: why the internet is slow, a disk that fills up there, two with the same name, a yes for the other one, one that was stolen';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
export const options = { phone: { viewport: process.env.WIDE ? { width: 1280, height: 800 } : { width: 390, height: 844 } } };

/** Three days of a line. It became slow a little more than a day ago. */
function threeDays(now = Date.now()) {
  const slow = now - 28 * HOUR, rows = [];
  for (let at = now - 72 * HOUR, n = 0; at < now - 15 * MINUTE; at += 15 * MINUTE, n++) rows.push({ k: 'b', at, n: 30, miss: 0, r: [2, 3], w: at < slow ? [14, 16] : [150, 190] }, ...(n % 12 ? [] : [{ k: 's', at, v: at < slow ? 94 : 12 }]));
  return rows;
}

export default async function twoMachines(t) {
  const { page, ai, hub, here } = t, { machines } = hub.parts, pause = (ms) => page.waitForTimeout(ms), all = [];
  const soon = async (look, what, tries = 600) => { for (let i = 0; i < tries; i++) { const found = await look(); if (found) return found; await pause(50); } return assert.fail(`${what} did not happen`); };
  const row = (name) => here.getByRole('button', { name }), wait = (words) => t.text(words, { exact: false }).first().waitFor(), named = (name) => machines.all().find((one) => (one.shown ?? one.name) === name || one.name === name);
  const back = async () => { await t.button('Back').click(); await pause(700); };
  const connections = async () => { for (let n = 0; n < 6 && await t.button('Menu').count() === 0; n++) await back(); await t.button('Menu').click(); await t.button('Connections').click(); await t.at('connections'); await row(/^Add a machine/).waitFor(); await pause(500); };
  const chat = async () => { for (let n = 0; n < 6 && await t.field('Message').count() === 0; n++) await back(); };
  const ask = async (words, ...turns) => { await chat(); await soon(() => !hub.parts.runs.view().busy, 'the end of the last reply', 1200); ai.script.push(...turns); await t.say(words); };
  const ended = async () => { await soon(() => !hub.parts.runs.view().busy, 'the end of the reply', 1200); await page.waitForFunction(() => !document.querySelector('.asking')); return ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content).at(-1); };
  const card = async (words) => {
    await t.at('sheet'); await wait(words);
    const ready = () => page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')));
    for (let n = 0; n < 10 && !await ready(); n++) { await pause(3000); if (!await ready() && await t.button('Show the rest').count()) await t.button('Show the rest').tap({ timeout: 30_000 }).catch(() => {}); }
    assert.ok(await ready(), 'the card can be answered'); assert.deepEqual(await t.covered(), []);
    return hub.parts.allow.cards()[0];
  };
  /** The way of the person: Connections, Add a machine, the line, and that line typed on the machine. */
  const add = async (name, more) => {
    await connections(); await row(/^Add a machine/).click(); await t.button('Show the command').click(); await wait('Works for');
    // The line has two hundred letters and belongs on another machine, so the phone sends it there.
    await pause(500); if (!all.length) await t.shot('command'); await here.getByRole('button', { name: 'Share', exact: true }).first().click();
    const line = await soon(() => page.evaluate(() => window.sent), 'sharing'); assert.equal(line, await here.locator('code.typed').first().innerText());
    const one = await second(line, { name, ...more });
    all.push(one);
    return one;
  };

  try {
    machines.address = () => t.origin;
    await page.addInitScript(() => { navigator.share = async ({ text }) => { window.sent = text; }; }); // This browser has none.
    await asApp(t); await t.pair(); hub.parts.store.changeOptions({ quiet: null }); // This flow also runs at night.

    // ---- The machine at home knows why it is slow, and the rented server does not ----
    await add('pi', { measured: threeDays() });
    await wait('pi is here.'); await wait('Measure the speed of its line'); await pause(600); await t.shot('measures');
    const { line } = hub.parts, where = line.where;
    line.where = { place: 'rented', metered: false };
    await ask('Why is the internet at home so slow since yesterday?', { calls: [['check_internet', { days: 3 }]] }, { text: 'Since yesterday it has been 12 instead of 94 Mbit/s. pi reaches your router as fast as ever, so it is probably your provider. Shall I write to them?' });
    const measured = await ended();
    assert.match(measured, /came from the machine pi/); assert.match(measured, /instead of 94 Mbit\/s/); assert.match(measured, /What was slow lies behind the router/);
    await wait('Since yesterday it has been 12'); assert.equal(hub.parts.allow.cards().length, 0, 'measuring is free');
    await pause(900); await t.shot('slow'); line.where = where;

    // ---- The disk there fills up, and the phone hears of it ----
    const GB = 1024 ** 3, disk = (free) => writeFileSync(all[0].at('.beeko', 'health.json'), JSON.stringify({ disks: [{ place: '', free: free * GB, size: 32 * GB, files: null }] }));
    disk(0.8); await hub.parts.rounds.round();
    await wait('The disk of pi has only 0.8 GB free (3 percent).'); await pause(900); await t.shot('disk'); disk(20);

    // ---- A second one with the same name, and the name that the person gives it ----
    const other = await add('pi');
    await wait('pi 2 is here.');
    await t.button('Rename').click(); await t.field('Name').fill('Ada\u2019s Pi, attic'); await t.button('Save').click();
    await soon(() => named("Ada's Pi attic"), 'the new name'); await t.button('Save').waitFor({ state: 'hidden' });
    assert.equal(await here.locator('.top h1').first().innerText(), "Ada's Pi attic"); await pause(600); await t.shot('renamed');

    // ---- The card says which one, and that yes is worth nothing on the other one ----
    const caught = [], really = machines.ask.bind(machines);
    machines.ask = (id, question, more) => { if (question.step === 'run' && question.yes) caught.push(question); return really(id, question, more); };
    const touch = (name) => ({ calls: [['run_command', { why: 'You want a folder for the seeds.', command: 'mkdir seeds', machine: name }]] }), [here_, there] = all;
    await ask('Make a folder for the seeds in the attic', touch(named("Ada's Pi attic").shown ?? "Ada's Pi attic"), { text: 'The folder is there.' });
    const one = await card('mkdir seeds');
    assert.match(one.machine, /Ada's Pi attic/); assert.match(one.sign.text, /\nmachine: [^\n]*pi 2/); await t.shot('card');
    await t.button('Run').tap();
    assert.match(await ended(), /Exit code: 0/); assert.deepEqual([existsSync(there.at('seeds')), existsSync(here_.at('seeds'))], [true, false], 'only there');
    assert.equal(caught.length, 1);
    const stolen = await really(named('pi').id, caught[0]).catch((error) => ({ ok: false, error: error.message }));
    assert.notEqual(stolen.ok, true, JSON.stringify(stolen)); assert.equal(existsSync(here_.at('seeds')), false, 'the same yes does nothing on pi');

    // ---- This server says its own name too, now that there are others ----
    await ask('Write that down here', { calls: [['write_file', { path: '~/seeds.txt', text: 'Beans\n' }]] }, { text: 'It is written down.' });
    const own = await card('seeds.txt');
    assert.equal(own.machine, 'Test PC'); await wait('Test PC'); await t.shot('own-card');
    await here.locator('.asking .sure-yes, .asking .wide').first().tap(); await ended();

    // ---- It was stolen while it was off ----
    await other.off(); await connections();
    await row(/^Ada's Pi attic/).filter({ hasText: 'Offline' }).click(); await t.button('Remove').click();
    await wait('If it was stolen or sold'); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .sure.is-ready')); await pause(500); await t.shot('stolen');
    await t.button('Remove').click(); await t.at('connections'); await soon(() => machines.all().length === 1, 'removing');
    other.on(); await soon(() => other.said.some((text) => text.includes('no longer has this machine')), 'the thief hearing that it is out', 1200);
    assert.equal(machines.all().length, 1); await row(/^pi/).waitFor(); await soon(async () => await row(/^Ada's Pi/).count() === 0, 'its row leaving'); await pause(500); await t.shot('gone');
  } finally { for (const one of all) await one.close(); }
}
