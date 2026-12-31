// The made-up server: the other machines and the services in the home. None of them exists.
import { after } from '../../../look/motion.js';
import { since } from '../pages/parts/machines.js';
import { ALWAYS, CHANGES, pdf } from '../demo-stories.js';
import { hears as others } from './connect.js';
import { placeAt, windowAt } from './window.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const NEW = ['workshop', 'attic', 'garage']; // Who joins, one after the other.
const PRINT = 'SHA256:q2Vh8n0Lr5ZkXw3TtYb7CfDg1JmPsUaEoIi9NlKxRzQ', KEY = `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${'DemoDemoDemoDemoDemoDemoDemoDemoDemoDemo'}Key`;
const CERTIFICATE = '9A:41:0C:7E:D2:55:B8:13:6F:E0:2B:94:CD:38:71:A6:0E:5D:F3:82:47:BC:19:EA:60:D5:3C:8F:B1:24:97:0D';

const first = (at) => [
  { id: 'demo-pi', name: 'pi', os: 'Raspberry Pi OS 13', here: true, seen: at, may: 'change', use: true, version: '0.2.0', signed: true, services: true, speed: true },
  { id: 'demo-pc', name: 'studio-pc', os: 'Ubuntu 24.04', here: true, seen: at, may: 'change', use: true, version: '0.2.0', signed: true, screen: true, uses: true, service: false, speed: false },
  { id: 'demo-nas', name: 'nas', os: 'Debian 13', here: false, seen: at - 3 * HOUR, may: 'look', use: true, signed: false },
];
const own = (at) => ({ id: 'demo-atlas', name: 'atlas', os: 'Debian 13', here: true, seen: at, may: 'change', use: true, version: '0.2.0' });
const of = (demo) => demo.world.machines ??= demo.world.facts.length ? first(demo.at()) : []; // A server that was just set up has none.
const list = (demo) => demo.tell({ type: 'machines', machines: [own(demo.at()), ...of(demo)] });
const no = (demo, error) => demo.tell({ type: 'settingsError', about: 'machine', error });
const add = (demo, one) => { demo.world.machines = [...of(demo), { here: true, seen: demo.at(), use: true, may: 'look', ...one, id: `demo-${of(demo).length}-${one.name}`.slice(0, 40).replace(/[^\w-]/g, '-') }]; list(demo); };

/** The screen of a machine is in use. What the story does next keeps it alive, so a story that was stopped ends it too. */
function use(demo, app, machine) {
  demo.world.screen = { app, machine, seen: demo.at(), n: 0 };
  demo.tell({ type: 'screenUse', on: true, app, machine });
  const look = () => { const now = demo.world.screen; if (now) after(500, () => { if (demo.world.screen !== now) return; if (demo.at() - now.seen > 2600) end(demo); else look(); }); };
  look();
}
const alive = (demo) => { if (demo.world.screen) demo.world.screen.seen = demo.at(); return Boolean(demo.world.screen); };
function end(demo) { if (!demo.world.screen) return; demo.world.screen = null; demo.tell({ type: 'screenUse', on: false }); }

/** What a phone that watches sees of it. at: where Beeko goes in this step, or went. */
function show(demo, more = {}) {
  const now = Object.assign(demo.world.screen ?? {}, more);
  if (now.watched && demo.world.screen) demo.tell({ type: 'screenView', n: ++now.n, ...windowAt(now.step ?? 0), ...(now.says && { says: now.says }), ...(now.at && { at: now.at }), ...(now.did && { did: true }) });
}

/** { [type]: (demo, message) => void }. demo.tell(message) sends to the phone, demo.world holds what it knows. */
export const hears = {
  getMachines: list,
  addMachine(demo, { ssh, fingerprint }) {
    const until = demo.at() + 10 * MINUTE;
    if (ssh && fingerprint) return void after(1400, () => add(demo, { name: ssh.split('@')[1].split(':')[0], os: 'Debian 12', signed: false }));
    if (ssh) return void after(900, () => demo.tell({ type: 'joinMachine', command: `echo '${KEY}'`, until, fingerprint: PRINT }));
    after(700, () => {
      demo.tell({ type: 'joinMachine', command: "sudo sh server/install.sh --join 'https://beeko.example.com/#join=demo-only-4f7k2m'", until });
      const name = NEW.find((one) => !of(demo).some((other) => other.name === one));
      if (name && !demo.world.joining) { demo.world.joining = true; after(9000, () => { demo.world.joining = false; add(demo, { name, os: 'Debian 13', version: '0.2.0', signed: true, speed: false }); }); }
    });
  },
  setMachine(demo, { id, name, use: used, speed, remove }) {
    const old = of(demo).find((one) => one.id === id);
    if (!old) return no(demo, 'That machine is already gone.');
    if (name && [...of(demo).filter((one) => one !== old), own(0)].some((one) => one.name === name)) return no(demo, 'Another machine already has that name.');
    demo.world.machines = of(demo).flatMap((one) => (one !== old ? [one] : remove ? [] : [{ ...one, ...(name && { name }), ...(used !== undefined && { use: used }), ...(speed !== undefined && { speed }) }]));
    list(demo);
  },
  screenWatch(demo, { on }) { if (demo.world.screen) { demo.world.screen.watched = on; show(demo); } },
  screenStop(demo) { end(demo); demo.send({ type: 'stop' }); },
  setConnection(demo, message) {
    const { id, kind, address, password, tested, accept, machine } = message, old = demo.world.connections?.find((one) => one.id === id);
    if (old?.kind === 'home' && accept) { demo.world.connections = demo.world.connections.map((one) => (one === old ? { ...one, tools: one.tools.map((tool) => ({ ...tool, state: 'ok' })) } : one)); return others.getConnections(demo); }
    if (id || kind !== 'home') return others.setConnection(demo, message);
    if (!demo.world.connections) others.getConnections(demo);
    after(1700, () => {
      const known = { proxmox: 'Proxmox', portainer: 'Portainer', 'pi-hole': 'Pi-hole', adguard: 'AdGuard Home', 'uptime-kuma': 'Uptime Kuma' }[tested], host = new URL(address).host;
      if (known && !password) return demo.tell({ type: 'settingsError', about: 'connection', error: tested === 'adguard' ? 'Enter the password.' : 'Enter the token.' });
      demo.world.connections = [...demo.world.connections, { id: `demo-home-${demo.world.connections.length}`, kind: 'home', name: message.app ?? known ?? host, text: host, may: 'send', ...(machine && { through: of(demo).find((one) => one.id === machine)?.name }), ...(tested === 'proxmox' && { tools: [{ name: 'certificate', title: 'Certificate', text: CERTIFICATE, state: 'new', reads: true, on: true }] }) }];
      others.getConnections(demo);
    });
  },
};

const plain = (words) => new RegExp(`^(?!.*\\b(remind|every|each)\\b).*(${words})`, 'i'); // Reminders and schedules have a story of their own.
/** A machine that can be used now, or a sentence that says why not. */
function* ready(me, name) {
  const one = of(me).find((other) => other.name === name);
  if (one?.here && one.use) return one;
  yield* me.write(!one ? `I know no machine with the name ${name}. You can add one in the menu, under Connections.` : one.here ? `You turned ${name} off for me. You can change that in the menu, under Connections.` : `${one.name} is off or not connected${since(one, me.at())}. I did nothing there.`);
}
function* looked(me, ...lines) {
  yield 300;
  me.check('open', 'Looking at what I did.', []);
  me.check('open', 'Comparing it with what you asked.', lines);
  yield 2200;
  me.check('done', 'I compared it with what you asked and found nothing missing.');
}

/** More stories for demo-stories.js: [words that fit, the story]. */
export const stories = [
  [plain('\\brestart\\b.*\\brouter\\b|\\brouter\\b.*\\brestart\\b'), function* (me) {
    me.world.router = true; // Whoever asks again finds the line as it is after a restart.
    yield* me.write('I cannot do that from here, but it is quick by hand:\n\n1. Unplug the router.\n2. Wait 30 seconds and plug it in again.\n3. Give it 3 minutes.\n\nThen ask me **How is the internet at home?**, and I measure again.');
  }],
  [plain('\\brestart\\b.*\\b(?:at home|home server|on pi)\\b'), function* (me, words) {
    const one = yield* ready(me, 'pi'), name = words.match(/\brestart\s+(?:the\s+|my\s+)?([a-z][\w@.-]*)/i)?.[1].toLowerCase().replace(/\.service$/, '') ?? 'wiki', unit = `${name}.service`;
    if (!one) return;
    const { yes } = yield { about: 'command', serious: true, title: `Run a command on ${one.name}?`, exact: `systemctl restart ${unit}`, said: `This restarts ${name}. Open connections are cut for a moment.`, warning: CHANGES(one.name), machine: one.name };
    if (!yes) return yield* me.write(`All right. I did not restart ${name}.`);
    let done = me.step('running', `Restarting ${name} on ${one.name}`);
    yield 1600;
    done('done', `Restarted ${unit} on ${one.name}`);
    done = me.step('checking', `Checking it on ${one.name}`);
    yield 1000;
    done('done', `${unit} is active on ${one.name}`);
    yield* me.write(`${name} is running again on **${one.name}**, your server at home.`);
    yield* looked(me, `${unit} is active on ${one.name}`);
  }],
  [plain('\\bmost memory\\b|\\bmemory\\b.*\\bcontainers?\\b'), function* (me, words) {
    const { atlas } = me.world;
    let done = me.step('checking', 'Measuring 6 containers');
    yield 1500;
    done('done', 'Measured 6 containers');
    const use = 'These use the most memory:\n\n- **immich-server:** 1.1 GB\n- **postgres:** 640 MB\n- **immich-ml:** 510 MB';
    if (atlas.immich !== 'restarting' || !/\brestart\b/i.test(words)) return yield* me.write(`${use}\n\n${atlas.immich === 'restarting' ? 'immich-ml hangs and keeps restarting.' : 'None of them hangs.'}`);
    yield* me.first('immich-server uses the most, 1.1 GB. The one that hangs is immich-ml: it restarted 14 times in the last hour.');
    const { yes } = yield { about: 'command', title: 'Run a command on atlas?', exact: 'docker restart immich-ml', said: 'This restarts the container that hangs. The other five go on.' };
    if (!yes) return yield* me.write(`${use}\n\nI did not restart immich-ml.`);
    done = me.step('running', 'Running docker restart');
    yield 1700;
    atlas.immich = 'running';
    done('done', 'Restarted immich-ml');
    yield* me.write(`immich-ml is running again.\n\n${use}\n\nimmich-ml may use 512 MB and is close to that. If it hangs again, give it more.`);
    yield* looked(me, 'immich-ml is running');
  }],
  [plain('\\b(internet|wi-?fi|line)\\b.*\\bat home\\b|\\bat home\\b.*\\b(internet|wi-?fi|line)\\b'), function* (me) {
    const one = yield* ready(me, 'pi');
    if (!one) return;
    if (!one.speed) return yield* me.write('pi does not measure the speed of its line. You can turn that on in the menu, under Connections, pi.');
    let done = me.step('reading', 'Reading what pi measured in 7 days', 'home');
    yield 1700;
    done('done', 'Read 56 measurements of pi');
    done = me.step('checking', 'Asking the router and the world from pi', 'home');
    yield 1900;
    done('done', 'The router answers pi in 2 ms');
    yield* me.write(me.world.router ? 'The line at home is fine: **238 Mbit/s** now, and nothing was lost since the router was restarted.'
      : 'The line at home is slow since yesterday evening.\n\n- **Usual:** 240 Mbit/s\n- **Now:** 31 Mbit/s\n- **Router:** answers in 2 ms\n\nYour Wi-Fi is fine, it is the line behind the router. A restart helps with that quite often. Unplug it for 30 seconds, plug it in again, and ask me once more after 3 minutes.');
  }],
  [plain('\\bdark mode\\b|\\bmousepad\\b'), function* (me) {
    const one = yield* ready(me, 'studio-pc');
    if (!one) return;
    const { yes } = yield { about: 'screen', title: `Use Mousepad on ${one.name}?`, exact: 'Look at its window', detail: 'Beeko may click and type in Mousepad for 10 minutes. It asks again before it sends, deletes or closes without saving. Buying stays yours.', machine: one.name };
    if (!yes) return yield* me.write('All right. I left Mousepad as it is.');
    let done = me.step('reading', `Looking at Mousepad on ${one.name}`);
    yield 1400;
    done('done', `Looked at Mousepad on ${one.name}`);
    use(me, 'Mousepad', one.name);
    for (const [step, [doing, did, ms]] of [['Opening the menu View', 'Pressed "View"', 1800], ['Choosing the color scheme', 'Pressed "Color scheme"', 1800], ['Choosing the dark one', 'Pressed "Oblivion"', 1800]].entries()) {
      if (!alive(me)) return yield* me.write(`I stopped. The menu of Mousepad may still be open on ${one.name}.`);
      done = me.step('running', `${doing} on ${one.name}`);
      show(me, { says: doing, at: placeAt(step), did: false });
      yield ms / 2;
      show(me, { says: did, step: step + 1, did: true });
      yield ms / 2;
      done('done', `${did} on ${one.name}`);
    }
    alive(me); // As on a real screen it is in use until the answer stands there, so that the dark window can be seen.
    yield* me.write(`Mousepad on ${one.name} is dark now.`);
    end(me);
    yield* looked(me, `"Oblivion" is on in Mousepad on ${one.name}`);
  }],
  [plain('\\bstudio-pc\\b|\\b(on|from) my pc\\b'), function* (me) {
    const one = yield* ready(me, 'studio-pc');
    if (!one) return;
    let done = me.step('searching', `Looking on ${one.name}`);
    yield 1800;
    done('done', `Found garden-plan.pdf on ${one.name}`);
    const { yes } = yield { about: 'file', title: 'Send garden-plan.pdf to your phone?', exact: '~/Documents/garden-plan.pdf', detail: `It goes only to your phone. ${ALWAYS('Documents')}`, machine: one.name, always: 'Always allow' };
    if (!yes) return yield* me.write(`All right. It stays on ${one.name}.`);
    done = me.step('sending', `Sending garden-plan.pdf from ${one.name}`);
    yield 1400;
    me.file('garden-plan.pdf', 'application/pdf', pdf('Garden plan', ['Bed 1: tomatoes and basil', 'Bed 2: beans', 'Bed 3: rests this year', '', 'This file was made for the demo.']));
    done('done', `Sent garden-plan.pdf from ${one.name}`);
    yield* me.write(`Here is the garden plan. It is in **~/Documents** on ${one.name}.`);
  }],
];
