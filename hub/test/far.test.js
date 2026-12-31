// Services in the home that another machine reaches: the token lies only there, that machine asks a phone it knows, and a server that somebody took over gets nothing done.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readYes, warnedOf } from '../../shared/yes.js';
import { servicesFrom } from '../src/machines/far.js';
import { calmAI, keyPhone, machine, until } from './arm-world.js';
import { startHub } from './helpers.js';
import { quietKey } from './keys.js';
import { closeLab, pihole, portainer, proxmox } from './lab-stand.js';

let world, ai, ada, pi, lab, address;
before(async () => {
  ai = await calmAI(); world = await startHub(); world.parts.machines.address = () => world.origin;
  ada = await keyPhone(world, "Ada's Pixel", { ai });
  pi = await machine(world, `${await ada.link()}`.replace(/'$/, `${ada.keys}'`));
  lab = await proxmox(); address = lab.url.replace('proxmox.test', '127.0.0.1');
});
after(closeLab);

const list = () => ada.seen.findLast(({ type }) => type === 'connections')?.connections ?? [], named = (name) => list().find((one) => one.name === name);
const connect = (more, by = ada) => by.send({ type: 'setConnection', kind: 'home', machine: pi.joined.id, ...more });
const whole = (folder) => readdirSync(folder, { recursive: true }).map((name) => join(folder, name)).filter((path) => statSync(path).isFile()).map((path) => readFileSync(path, 'latin1')).join('\n');
/** One message to Beeko, in which the AI uses the service once. on: what the phone does meanwhile. */
async function does(args, on = async () => {}) {
  await until(() => !world.parts.runs.view().busy, 'the end of the run before');
  ai.script.push({ calls: [['service', args]] }, { text: 'Done.' });
  const before = new Set(ada.seen.filter(({ type }) => type === 'done').map(({ message: { id } }) => id));
  ada.say('Go.');
  const card = await on(), { message } = await ada.until('done', (one) => Boolean(one.message.steps?.length) && !before.has(one.message.id));
  return { card, message, text: ai.calls.flatMap(({ body }) => body.messages).filter(({ role }) => role === 'tool').at(-1).content };
}

test('connecting one through a machine at home: nothing goes there before the yes, and the token never lies on the server', async () => {
  connect({ tested: 'proxmox', address, password: lab.token });
  const card = await ada.yes('once', /Let pi use/);
  assert.deepEqual([card.title, card.exact, card.machine, card.sign.by], ['Let pi use Proxmox?', `Address: ${address}/\nSigns in: with the token that you typed. It stays on pi.`, 'pi', 'tap']);
  assert.equal(readYes(card.sign.text).tool, 'service');
  const one = await until(() => named('Proxmox'), 'it is in the list');
  assert.match(one.text, /^127\.0\.0\.1:\d+$/); assert.deepEqual([one.through, one.tools[0].state, one.tools[0].text], ['pi', 'new', `SHA256 ${lab.print}`]);
  assert.equal(lab.calls.length, 0, 'the token was sent before the certificate was compared');
  ada.send({ type: 'setConnection', id: one.id, accept: true });
  const paper = await ada.yes('once', /certificate/);
  assert.deepEqual([paper.title, paper.exact], ['Trust this certificate of Proxmox?', `Address: ${address}/\nCertificate: SHA256 ${lab.print}`]);
  await until(() => named('Proxmox')?.tools[0].state === 'ok', 'the certificate counts');
  assert.equal(whole(world.store.folder).includes(lab.token.split('=')[1]), false, 'the token lies on the server');
  assert.ok(whole(pi.store.folder).includes(lab.token.split('=')[1]));
});

test('Beeko looks there for free, and a restart needs a yes to a text that the machine wrote', async () => {
  const seen = await does({ service: 'proxmox', path: '/nodes/pve/qemu' });
  assert.match(seen.text, /the machine pi/); assert.match(seen.text, /media/); assert.equal(seen.message.steps[0].text, 'Looked at Proxmox on pi');
  const at = { service: 'Proxmox', method: 'POST', path: '/nodes/pve/qemu/100/status/reboot', why: 'It hangs.' };
  const no = await does(at, () => ada.no());
  const { exact, warning } = warnedOf(readYes(no.card.sign.text).exact), [about] = readYes(no.card.sign.text).facts;
  assert.deepEqual([no.card.title, no.card.machine, no.card.said, about.split(', ')[0]], ['Restart media (100) at Proxmox?', 'pi', 'It hangs.', 'It is a virtual machine on pve'], 'what pi says about it is signed too'); assert.equal(exact.includes('virtual machine'), false, 'and stands apart from what is sent');
  assert.match(warning, /^Nothing on it runs until it is back\./); assert.equal(lab.calls.some(({ method }) => method === 'POST'), false);
  const { message, text } = await does(at, () => ada.yes());
  assert.equal(lab.calls.filter(({ method }) => method === 'POST').length, 1); assert.match(text, /Look whether it really happened/);
  assert.match(JSON.stringify(message.check), /media \(100\) at Proxmox is how you wanted it/);
  const token = lab.token.split('=')[1]; assert.equal(JSON.stringify([ada.seen, ai.calls]).includes(token), false);
  const grave = await does({ service: 'Proxmox', method: 'DELETE', path: '/nodes/pve/qemu/101' }, () => ada.no());
  assert.equal(grave.card.sign.by, 'finger');
});

test('a server that somebody took over connects nothing, and restarts nothing', async () => {
  const { machines } = world.parts, asks = (question) => machines.ask(pi.joined.id, { now: Date.now(), ...question }), box = await portainer(), url = box.url.replace('portainer.test', '127.0.0.1');
  const quiet = console.error; console.error = () => {};
  const wanted = { tested: 'portainer', address: url, password: box.token }, thief = quietKey();
  const one = await asks({ step: 'service', wanted });
  assert.match((await asks({ step: 'service', yes: { id: one.id } })).error, /does not know/);
  const two = await asks({ step: 'service', wanted });
  assert.match((await asks({ step: 'service', yes: { id: two.id, proof: thief.sign(two.text) } })).error, /does not know/);
  // Signed for one address, used for another.
  const three = await asks({ step: 'service', wanted }), four = await asks({ step: 'service', wanted: { ...wanted, address: 'http://192.168.1.1' } });
  assert.match((await asks({ step: 'service', yes: { id: four.id, proof: ada.tap.sign(three.text) } })).error, /not signed/);
  assert.match((await asks({ step: 'service', yes: { id: three.id, proof: ada.tap.sign(three.text) }, wanted: { address: 'http://192.168.1.1' } })).name ?? '', /Portainer/); // What was signed is what counts.
  assert.match((await asks({ step: 'service', yes: { id: three.id, proof: ada.tap.sign(three.text) } })).error, /too late/, 'a yes counts once');
  const run = { id: 'r1' }, args = { service: 'Portainer', method: 'POST', path: '/endpoints/1/docker/containers/web/restart' };
  assert.match((await asks({ step: 'run', tool: 'service', args, run, goes: {} })).text, /needs a yes from a phone/);
  assert.equal(box.calls.some(({ method }) => method === 'POST'), false);
  console.error = quiet;
});

test('the certificate that counts is the one that was signed, whatever was met there in the meantime', async () => {
  const { machines } = world.parts, FILE = 'services-there.json', saved = pi.store.read(FILE, []), one = saved.find(({ type }) => type === 'proxmox'), print = lab.print, other = print.replace(/^../, print.startsWith('00') ? '11' : '00'), third = print.replace(/^../, '22');
  const put = (more) => pi.store.write(FILE, saved.map((it) => (it === one ? JSON.parse(JSON.stringify({ ...it, ...more })) : it))), now = () => pi.store.read(FILE, []).find(({ id }) => id === one.id), asks = (question) => machines.ask(pi.joined.id, { step: 'service', now: Date.now(), ...question });
  put({ print: third, next: print, was: third });
  const card = await asks({ wanted: { id: one.id, accept: `SHA256 ${print}` } }); assert.ok(readYes(card.text).exact.includes(print));
  put({ print: third, next: other, was: third }); // A request that was held up met another one.
  assert.equal((await asks({ yes: { id: card.id, proof: ada.tap.sign(card.text) } })).ok, true);
  assert.deepEqual([now().print, now().next, now().problem], [print, undefined, undefined]);
  assert.match((await asks({ wanted: { id: one.id, accept: `SHA256 ${other}` } })).error, /certificate changed just now/);
});

test('a no, a phone that the machine does not know, a wrong token and a machine that is away each say what is wrong', async () => {
  const hole = await pihole(), url = hole.url.replace('pi.test', '127.0.0.1'), error = async (by = ada) => (await by.until('settingsError')).error;
  connect({ tested: 'pi-hole', address: url, password: hole.token }); await ada.yes('no', /Pi-hole/);
  assert.equal(await error(), 'You said no, so nothing was changed.'); assert.equal(hole.calls.length, 0);
  connect({ tested: 'pi-hole', address: url, password: 'wrong-password' }); await ada.yes('once', /Pi-hole/);
  assert.match(await error(), /did not accept this token/); assert.equal(named('Pi-hole'), undefined);
  connect({ tested: 'pi-hole', address: 'http://nobody.example', password: 'x-long-token' }); assert.match(await error(), /^pi does not find nobody\.example\./, 'the machine that looked is named');
  const bob = await keyPhone(world, "Bob's phone");
  connect({ tested: 'pi-hole', address: url, password: hole.token }, bob);
  const { card } = await bob.until('ask', ({ card: { title } }) => /Pi-hole/.test(title)); bob.send({ type: 'answer', id: card.id, choice: 'once', proof: bob.proof(card, 'once') });
  assert.match((await bob.until('refused')).error, /pi does not know this phone yet/);
  await ada.yes('once', /Let pi use Pi-hole/); await until(() => named('Pi-hole'), 'the phone that it knows said yes');
  assert.ok(hole.calls.length > 0);
});

test('one that only looks reads its services and changes nothing, and what is taken away is gone there too', async () => {
  const { changeJoined } = await import('../src/machines/joined.js');
  changeJoined(pi.store.folder, { may: 'look' }); await until(() => world.parts.machines.find(pi.joined.id).may === 'look', 'it only looks');
  assert.match((await does({ service: 'Proxmox', path: '/nodes/pve/qemu' })).text, /media/);
  assert.match((await does({ service: 'Proxmox', method: 'POST', path: '/nodes/pve/qemu/100/status/reboot' })).text, /pi only lets Beeko look, so nothing was changed/);
  assert.match((await does({ service: 'Proxmox', path: '/nodes/pve/unknown' })).text, /only lets Beeko look/);
  ada.send({ type: 'setConnection', id: named('Proxmox').id, remove: true });
  await until(() => !named('Proxmox'), 'it is gone'); assert.equal(whole(pi.store.folder).includes(lab.token.split('=')[1]), false);
  await pi.arm.close(); await until(() => !world.parts.machines.isHere(pi.joined.id), 'pi is away');
  assert.match((await does({ service: 'Pi-hole', path: '/stats/summary' })).text, /pi is offline\. Nothing was done there/);
  ada.send({ type: 'setConnection', kind: 'home', machine: pi.joined.id, tested: 'portainer', address: 'http://127.0.0.1:1', password: 'x-long-token' });
  assert.match((await ada.until('settingsError')).error, /pi is offline\. Nothing was changed there/);
});

test('what a machine says about its services may be a lie, so only plain words of it reach the phone', () => {
  assert.equal(servicesFrom(undefined), undefined); assert.deepEqual(servicesFrom([null, 5, { id: '../x', name: 'a' }, { id: 'a', name: ' ' }]), []);
  assert.deepEqual(servicesFrom([{ id: 'a', name: 'Pi\nhole\u202e', type: '<b>', text: 'x'.repeat(900), extra: 1, certificate: { text: 'SHA256 A', state: 'fine' } }]), [{ id: 'a', name: 'Pi hole', text: 'x'.repeat(200), certificate: { text: 'SHA256 A', state: 'ok' } }]);
  assert.equal(servicesFrom(Array.from({ length: 99 }, (_, n) => ({ id: `s${n}`, name: 'x' }))).length, 20);
});

test('the phone hears whether the server is a rented one, because only then the page begins with a machine at home', () => {
  const { line, machines } = world.parts, before = line.where, own = (place) => { line.where = place && { place, metered: false }; return machines.list({ deviceId: 'x' })[0].rented; };
  assert.deepEqual([null, 'home', 'rented'].map(own), [undefined, undefined, true]); line.where = before;
});
