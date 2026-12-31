// The machine itself: how it is doing, the network, commands, opening things, the screen. What differs between systems is in platform.js.
import { chmod, mkdir, realpath, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { randomId } from '../../../shared/protocol.js';
import { closedPlace, placesOf, readRule, realPath, runRule } from '../allow.js';
import { PlainError } from '../checks.js';
import { healthText } from '../health.js';
import { plainAddress } from '../web.js';
import { checkUnit, effectsOf, unitOf } from './effects.js';
import { checkFile, ending, isKind, offer, plain, sizeText } from './files.js';
import { machineOf } from './platform.js';

/** @typedef {import('./index.js').ToolBody} ToolBody */

const free = () => ({ level: 'free' });
const refuse = (text) => { throw new PlainError(text); };

// ---- computer_status ----

/** Always free: it only looks. @type {ToolBody} */
export const computerStatus = {
  name: 'computer_status', verb: 'checking', changes: false, seconds: 20,
  title: (args, { platform }) => `Checking the ${machineOf(platform)}`, rule: free,
  async run(args, { platform, clock, url, schedule, store }) {
    const now = clock.now(), machine = machineOf(platform);
    // The counting of updates may go on after this answer, but not after Beeko.
    const [health, battery, busiest] = await Promise.all([platform.health({ url, now, ending: schedule.ending }), platform.battery(), platform.busiest()]);
    const names = (busiest ?? []).map(({ name, cpu, memory: used }) => `- ${plain(name).slice(0, 30)}: ${Math.round(cpu)} percent${used ? `, ${sizeText(used)} memory` : ''}`);
    const extra = [battery && `Battery: ${battery.percent} percent, ${battery.charging ? 'plugged in' : 'not plugged in'}`, names.length > 0 && `Busiest programs, in percent of the whole processor:\n${names.join('\n')}`];
    return { ok: true, text: healthText(health, now, { zone: store.options().zone, extra, machine }), done: `Checked the ${machine}`, outside: `names of programs, services and containers on this ${machine}`, quiet: true };
  },
};

// ---- check_internet ----

const middle = (numbers) => { const sorted = numbers.filter((number) => number !== null).sort((a, b) => a - b); return sorted[sorted.length >> 1] ?? null; };

/** One line from a fixed list, in the order of the skill slow-internet. A gateway may ignore pings, so its silence only counts when nothing outside answers.
 *  @param {{ router: number|null, outside: number|null, names: number|null, speed: number|null, wifi: number|null }} found milliseconds, Mbit/s and percent; null means no answer */
export function judge({ router, outside, names, speed, wifi }) {
  if (outside === null) return router === null ? 'the gateway does not answer. The fault is between this server and the gateway.' : 'the gateway answers, but nothing outside does. Likely the provider, or the connection of the gateway.';
  if (names === null) return 'addresses answer, but names cannot be found. The name service (DNS) is broken.';
  if (router > 30) return `the gateway answers slowly. Likely the ${wifi === null ? 'local network' : 'Wi-Fi'}, not the provider.`;
  if (wifi !== null && wifi < 40) return 'the Wi-Fi signal is weak. Likely the Wi-Fi, not the provider.';
  if (names > 500) return 'names are found slowly. Likely the DNS server.';
  if (outside > 150 || (speed !== null && speed < 5)) return `${router === null ? '' : 'the gateway answers quickly, but '}outside is slow. Likely the provider, or something is using the whole line.`;
  if (speed === null) return 'the connection works, but its speed could not be measured.';
  return speed < 25 ? 'the connection works, but it is not fast.' : 'the connection is healthy.';
}

/** Always free. @type {ToolBody} */
export const checkInternet = {
  name: 'check_internet', verb: 'checking', changes: false, seconds: 25, where: 'web',
  title: () => 'Testing the network', rule: free,
  async run(args, { platform, signal }) {
    const servers = ['1.1.1.1', '8.8.8.8'];
    const address = await platform.router();
    const connect = async (host) => { const times = []; for (let i = 0; i < 3; i++) times.push(await platform.connectTime(host, 443, signal)); return times; };
    const [pings, times, lookups, wifi] = await Promise.all([
      address ? platform.ping(address, 4, signal) : [], Promise.all(servers.map(connect)), Promise.all(['cloudflare.com', 'wikipedia.org'].map((name) => platform.lookupTime(name, signal))), platform.wifi(),
    ]);
    const [router, outside, names] = [middle(pings), middle(times.flat()), middle(lookups)];
    // Last and alone, because it fills the line and would slow down the other tests.
    const speed = outside === null ? null : await platform.download(signal);
    const ms = (value) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
    return {
      ok: true, done: 'Tested the network', text: [
        `This ${machineOf(platform)} is ${outside === null ? 'offline' : 'online'}.`,
        `Gateway: ${!address ? 'not found' : router === null ? 'no answer to 4 pings' : `answered ${pings.length} of 4 pings, ${ms(router)}`}`,
        `Outside (${servers.join(' and ')}): ${outside === null ? 'no answer' : `${times.flat().filter((time) => time !== null).length} of 6 connections, ${ms(outside)}`}`,
        `DNS: ${names === null ? 'names are not found' : `names are found in ${ms(names)}`}`,
        speed !== null && `Download: ${speed < 10 ? speed.toFixed(1) : Math.round(speed)} Mbit/s`,
        wifi !== null && `Wi-Fi signal: ${wifi} percent`,
        `Judgement: ${judge({ router, outside, names, speed, wifi })}`,
      ].filter(Boolean).join('\n'),
    };
  },
};

// ---- run_command ----

const COMMAND_SECONDS = 120;
const commandName = (command) => (command.length <= 60 && !command.includes('\n') ? command : 'a command');

/** runRule. The tool gets a little longer than the command, so that the command's own time limit comes first. @type {ToolBody} */
export const runCommand = {
  name: 'run_command', verb: 'running', changes: true, seconds: COMMAND_SECONDS + 5,
  title: ({ command }) => `Running ${commandName(command)}`,
  rule: runRule,
  async run({ command }, { platform, rule, signal, home }) {
    const { folder, marks, looks, log } = rule.found; // One that only looks leaves nothing to look at again.
    const service = platform.os === 'linux' ? unitOf(command) : null;
    const effects = service ? [[service.unit, service]] : await effectsOf(command, { folder, home: await realpath(home), windows: platform.os === 'windows' }).catch(() => null);
    const { code, output, ended } = await platform.run(command, { folder, signal, seconds: COMMAND_SECONDS });
    const text = output.trimEnd();
    const first = ended === 'timeout' ? `Stopped after ${COMMAND_SECONDS} seconds. Part of it may have happened. Check the current state before you try again.`
      : ended === 'stopped' ? 'Stopped by the person. It may have partly happened.' : `Exit code: ${code ?? 'none, the system ended it'}`;
    // "systemctl status" ends with 3 when the service does not run. That is an answer and not a mistake.
    const ok = ended === 'done' && (code === 0 || Boolean(log && code === 3));
    const says = ok ? 'ended without an error' : ended === 'timeout' ? `was stopped after ${COMMAND_SECONDS} seconds` : 'ended with an error';
    return {
      ok, text: `${first}\n${text || '(no output)'}`,
      ...(ok && effects?.length ? { did: effects } : !looks && { did: [[command, { ok: ok || null, failed: !ok, text: `${plain(commandName(command)).replace(/^a /, 'A ')} ${says}` }]], loose: !ok || !effects }),
      ...(ended === 'done' && !ok && { note: 'The command ended with an error. Part of it may have happened. Check before you repeat it.' }),
      done: ended !== 'done' ? `Stopped ${commandName(command)}` : ok ? `Ran ${commandName(command)}` : `${commandName(command)} ended with an error`,
      ...(text && { outside: `the command "${command}"`, seen: log ? 'the log of a service' : looks ? '' : 'the output of a command', quiet: !marks }),
    };
  },
  check: (about, wanted, here) => (wanted.text ? wanted : wanted.unit ? checkUnit(wanted, here) : checkFile(about, wanted, here)),
};

// ---- open_item ----

const SHOWN = /^(pptx?|odp|key)$/;
/** Only these endings are opened as documents. Everything else could start something: an svg opens in the browser, runs scripts and reaches the internet. */
const isDocument = (path) => ending(path) !== 'svg' && ['document', 'spreadsheet', 'picture', 'video', 'audio'].some((kind) => isKind(path, kind)) || SHOWN.test(ending(path));
/** On a Mac some folders are programs. */
const isProgramFolder = (path) => /\.(app|bundle|pkg|mpkg|prefpane|workflow|action|saver|plugin|kext|scptd|command|terminal)$/i.test(path);
const nameOf = (what) => (/^https?:/i.test(what) ? plainAddress(what)?.hostname ?? 'an address' : basename(what));

async function openAddress(what, here) {
  const url = plainAddress(what) ?? refuse('Only ordinary web addresses that start with http:// or https:// can be opened.');
  const found = { target: url.href, kind: 'address', name: url.hostname };
  if (here.run.written.has(url.href)) return { level: 'free', found };
  return { level: 'ask', found, same: url.href, card: { about: 'web', title: `Open this web address on ${here.name}?`, exact: url.href, detail: 'It opens in your own browser, where you are signed in.' } };
}
async function openPath(what, here) {
  const path = await realPath(what, here.home);
  const closed = closedPlace(path, placesOf(here));
  if (closed) return { level: 'refuse', text: closed };
  const info = await stat(path).catch(() => null);
  if (!info) return null;
  const found = { target: path, kind: 'path', name: basename(path) };
  if (info.isDirectory() ? !isProgramFolder(path) : isDocument(path)) {
    // A document can load something from the internet, and after outside text a stranger may have told Beeko what to write in it.
    const rule = await readRule(what, here, (name) => ({ title: `Open ${name} on ${here.name}?`, detail: 'It opens on the screen there.', once: here.run.outside }));
    return { ...rule, found: rule.found && { target: rule.found.path, kind: 'path', name: basename(path) } };
  }
  return {
    level: 'serious', found, same: [path, info.size, info.mtimeMs, info.ctimeMs].join('\0'),
    card: { about: 'command', title: `Start ${basename(path)} on ${here.name}?`, exact: path, warning: 'This can do more than show something. It can run a program there.' },
  };
}
async function openApp(what, here) {
  const app = await here.platform.findApp(what);
  return app && {
    level: 'ask', found: { target: app.target, kind: 'app', name: app.name }, same: app.target,
    card: { about: 'command', title: `Open ${app.name} on ${here.name}?`, exact: app.target },
    always: { kind: 'app', values: [app.target], name: app.name, label: `Open ${app.name}`, button: `Always allow ${app.name}` },
  };
}

/** readRule for a document or a folder, its own rules for a program, an app and an address (6.3). @type {ToolBody} */
export const openItem = {
  name: 'open_item', verb: 'running', changes: true, seconds: 10,
  title: ({ what }) => `Opening ${nameOf(what)}`,
  async rule({ what }, here) {
    if (/^[a-z][a-z\d+.-]+:/i.test(what)) return openAddress(what, here); // One letter before the colon is a Windows drive.
    const isPath = /[\\/]|^~|^\.\.?$/.test(what);
    return (!isPath && await openApp(what, here)) || await openPath(what, here)
      || { level: 'refuse', text: isPath ? 'There is nothing at that path.' : 'There is no app, file or folder of that name here.' };
  },
  async run(args, { platform, rule }) {
    const { target, kind, name } = rule.found;
    const ok = await platform.open(target, kind);
    return { ok, text: ok ? `Opened ${plain(name)}. I cannot see whether it worked.` : `Could not open ${plain(name)}.`, done: ok ? `Opened ${plain(name)}` : `Could not open ${plain(name)}` };
  },
  works: ({ platform }) => platform.hasScreen(),
};

// ---- take_screenshot ----

const LOOK_LIMIT = 4 * 1024 ** 2;
const HELP = {
  mac: ' On a Mac the person must allow Screen Recording for the terminal app: System Settings, Privacy & Security.',
  linux: ' The screen may be locked, or this desktop does not allow it.', windows: ' The screen may be locked.',
};

/** Asks each time, never "always". With look the card says that the picture goes to the AI service. @type {ToolBody} */
export const takeScreenshot = {
  name: 'take_screenshot', verb: 'reading', changes: false, seconds: 15,
  title: () => 'Taking a picture of the screen',
  rule({ look }, here) {
    const { local, baseUrl, images } = here.settings();
    if (look && !images) return { level: 'refuse', text: 'The AI model in use cannot see pictures. Leave out look to send the picture to the phone.' };
    return {
      level: 'ask', same: `${Boolean(look)} ${baseUrl}`,
      card: {
        about: 'screen', title: `Take a picture of the screen of ${here.name}?`,
        detail: !look ? 'It goes only to your phone.' : `It goes to your phone and to ${local ? 'the AI on your own network' : new URL(baseUrl).host}, so that ${here.store.agentName()} can look at it.`,
      },
    };
  },
  async run({ look = false }, here) {
    const { platform, store, log, signal } = here;
    const folder = store.path('outputs');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const file = `${await realpath(folder)}/screen-${randomId(6)}.jpg`;
    const made = await platform.screenshot(file, { small: look, signal });
    const info = made && await stat(file).catch(() => null);
    if (!info?.size) return { ok: false, text: `No picture was made.${HELP[platform.os]}`, done: 'Could not take a picture of the screen' };
    await chmod(file, 0o600);
    const seen = look && info.size <= LOOK_LIMIT;
    const text = [
      'Took a picture of the screen and sent it to the phone.', look && !seen && 'It is too large for you to look at.',
      platform.os === 'mac' && `If it shows only the desktop background:${HELP.mac}`,
    ].filter(Boolean).join(' ');
    return { ok: true, text, done: 'Took a picture of the screen', files: [offer(log, file, info)], ...(seen && { image: file, outside: 'the screen' }) };
  },
  works: (parts) => parts.platform.canScreenshot(),
};
