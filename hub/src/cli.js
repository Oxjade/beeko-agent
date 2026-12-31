// The command beeko: asks the Beeko that runs on this server. It never writes into the data folder while one runs, so "sudo beeko pair" leaves no files of root behind.
import { existsSync, statSync } from 'node:fs';
import brand from '../../brand.json' with { type: 'json' };
import { PlainError } from './checks.js';
import { askHub, controlPath, findPhone } from './control.js';
import { Doors } from './doors.js';
import { readJoined } from './machines/joined.js';
import { called, serverName } from './name.js';
import { realNetwork } from './network.js';
import { codeText, commandFor, reachText, startCommand } from './says.js';
import { homeFolder, Store } from './store.js';
import { WrongSetting } from './way.js';

const HELP = `beeko start              runs ${brand.name} here, until Ctrl+C
beeko pair               prints a pairing code and waits until a phone has used it
beeko pair --link        prints only the link, and does not wait
beeko phones             lists the paired phones
beeko remove <id>        cuts a phone off, at once. The first 4 letters of the id are enough
beeko status [--json]    says whether ${brand.name} runs and how phones reach it. With --quiet only the exit code says it
beeko pair --machine     prints the line that adds another machine
beeko join               makes this machine belong to a ${brand.name} on another one, with the line from your phone.
                         --may change lets it change things here, --look /srv,/var/log lets it open these folders,
                         --browser yes takes a yes also from a browser and not only from the app
beeko trust              on such a machine: which phones can approve things there, and whether they use the app. With --remove it takes one off
beeko prompt             prints what the AI gets at the start of every chat
beeko browser            prepares this server for a browser. Needs sudo
beeko check              looks at the settings, without starting anything`;

/** What another program chose must not move the cursor or change colors in the terminal of root. */
const clean = (text) => String(text ?? '').replace(/\p{C}/gu, '');
const plain = (value) => JSON.stringify(value, null, 2).replace(/[^\P{C}\n]/gu, (sign) => [...Array(sign.length).keys()].map((at) => `\\u${sign.charCodeAt(at).toString(16).padStart(4, '0')}`).join(''));
const time = (at) => new Date(at).toLocaleString('sv-SE').slice(0, 16); // 2026-12-24 09:14

class Stop extends Error { constructor(message, code = 1) { super(message); this.code = code; } }
const folder = homeFolder();
/** The first answer of the hub. */
async function ask(request) {
  for await (const answer of askHub(controlPath(folder), request)) return answer;
  throw new Stop('Whatever answers there is not Beeko.');
}
/** Whether the files can be used directly: no Beeko runs, and they belong to whoever asks. */
const mine = (error) => ['ENOENT', 'ECONNREFUSED'].includes(error.code) && existsSync(folder) && (process.platform === 'win32' || statSync(folder).uid === process.getuid());
/** @param {any} answer one that begins with ok: false */
function refused({ why, way, text }) {
  if (why === 'way') return new Stop(reachText(way, serverName()));
  if (why === 'unknown') return new Stop('No paired phone has that id.');
  return new Stop(why === 'several' ? 'More than one phone has an id that begins like this. Write more of it.' : `${brand.name} could not do that. ${clean(text)}`);
}

const COMMANDS = {
  start: () => import('./main.js'),

  async pair([option]) {
    if (option === '--machine') return pairMachine();
    let shown = false;
    for await (const answer of askHub(controlPath(folder), { do: 'pair', wait: option !== '--link' })) {
      if (!shown) {
        if (!answer.ok) throw refused(answer);
        shown = true;
        const link = clean(answer.link);
        if (option === '--link') return console.log(link);
        console.log(`${await codeText(link, answer.mode, clean(answer.name))}\nWaiting for the phone. Ctrl+C ends the code.`);
      } else if (answer.paired) return console.log(`Connected: ${clean(answer.paired)}.`);
      else throw new Stop(answer.over === 'other' ? 'Another code was made, so this one no longer works.' : `The code has run out. For a new one: ${commandFor('pair')}`);
    }
    throw new Stop(`${brand.name} was stopped, so this code no longer works.`);
  },

  async phones() {
    const { phones } = await ask({ do: 'phones' }).catch((error) => {
      if (!mine(error)) throw error;
      return { phones: new Store(folder).devices().map((phone) => ({ ...phone, connected: false })) };
    });
    if (!phones.length) return console.log(`No phones are paired yet. To pair one: ${commandFor('pair')}`);
    for (const phone of phones) console.log(`${clean(phone.id)}  ${clean(phone.name)}  paired ${time(phone.pairedAt)}  ${phone.connected ? 'connected now' : `last seen ${time(phone.lastSeen ?? phone.pairedAt)}`}`);
    console.log(`\nTo remove one: ${commandFor('remove')}${/^npm/.test(commandFor('remove')) ? ' --' : ''} <id>`);
  },

  async remove([id]) {
    if (!id) throw new Stop(`Which phone? ${commandFor('phones')} shows the ids.`);
    const answer = await ask({ do: 'remove', id }).catch((error) => {
      if (!mine(error)) throw error;
      const store = new Store(folder), found = findPhone(store.devices(), id);
      return found.ok && store.removeDevice(found.phone.id) ? { ok: true, name: found.phone.name } : found;
    });
    if (!answer.ok) throw refused(answer);
    console.log(`Removed. ${clean(answer.name)} can no longer use ${brand.name}.`);
  },

  async status(options) {
    const quiet = options.includes('--quiet');
    if (readJoined(folder)) {
      const { running, text, joined: { key, ...joined } } = (await import('./machines/join.js')).status({ folder });
      if (quiet) { if (!running) throw new Stop('', 3); return undefined; }
      return console.log(options.includes('--json') ? plain({ ok: true, running, ...joined }) : text);
    }
    let is;
    try { is = await ask({ do: 'status' }); } catch (error) { if (quiet) throw new Stop('', 3); throw error; }
    if (quiet) return undefined;
    if (options.includes('--json')) return console.log(plain(is));
    const name = clean(is.name);
    console.log([
      `${brand.name} ${clean(is.version)} has been running on ${called(name)} since ${time(is.since)}.`,
      ...reachText(is.way, name).split('\n').map(clean),
      `Phones: ${Number(is.phones.paired)} paired, ${Number(is.phones.connected)} connected now.`,
      is.ai ? 'AI service: set up.' : 'AI service: none yet. Choose one in the app.',
      `Data: ${clean(is.folder)}`,
      ...(is.container ? [`${brand.name} in a container only sees and controls what the container can see.`] : []),
    ].join('\n'));
  },

  join: (args) => import('./machines/join.js').then(({ join }) => join(args, { folder })),
  trust: (args) => import('./machines/join.js').then(({ trust }) => trust(args, { folder })),

  async prompt() {
    const answer = await ask({ do: 'prompt' });
    if (!answer.ok) throw refused(answer);
    console.log(answer.text.replace(/[^\P{C}\n]/gu, ''));
  },

  /** As a service, the script that server/install.sh writes does this before it comes here. */
  browser() { throw new Stop(`${brand.name} does not run as a service here. Load the browser from your phone: Connections, then Browser.`); },

  /** For server/install.sh too. */
  async check() {
    const { BEEKO_URL: url, BEEKO_ADDRESS: address, BEEKO_LISTEN: listens, BEEKO_PROXY: proxy, BEEKO_PORT: port = '', BEEKO_CONTAINER: container } = process.env;
    if (port !== '' && !(/^\d{1,5}$/.test(port) && port > 0 && port < 65_536)) throw new Stop('BEEKO_PORT must be a number from 1 to 65535.', 78);
    const doors = new Doors({ url, address, listens, proxy, container: Boolean(container), network: realNetwork });
    await doors.look();
    if (doors.mode === 'none' || doors.missing()) return console.log(reachText({ ...doors.way(), listens: [] }, serverName()));
    console.log(`The settings are fine. ${doors.mode === 'home' ? `Phones in the same network will reach ${brand.name}.` : `Phones will reach ${brand.name} at ${doors.url || doors.names[0]}`}`);
  },
};

/** The line for another machine, made here and not on a phone. The phones that this server knows go with it. */
async function pairMachine() {
  const answer = await ask({ do: 'machine' });
  if (!answer.ok) throw refused(answer);
  const [apps, others] = [true, false].map((app) => answer.phones.filter((one) => Boolean(one.app) === app).map(({ code, name }) => `  ${clean(code)}  ${clean(name)}`));
  console.log([
    'Type this on the other machine. It works once, for 10 minutes:', '', `  sudo beeko join '${clean(answer.link)}'`, '', `When ${brand.name} is not there yet, load it there first, and type this in its folder:`, '', `  sudo sh server/install.sh --join '${clean(answer.link)}'`, '',
    ...(apps.length ? ['These phones can approve things there then:', ...apps] : []),
    ...(others.length ? ['These use a browser, or have not opened the app since the last update, so they cannot approve anything there. When one of them has the app, open it there and make a new line. To allow a browser, type there: sudo beeko join --browser yes', ...others] : []),
    ...(answer.phones.length ? [] : ['No phone can approve anything there yet, because none has shown its key. Open the app once, or type sudo beeko trust there later.']),
  ].join('\n'));
}

/** What to say when nobody answers. */
function silence(error) {
  if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) return process.platform === 'win32' ? new Stop(`On Windows, press Enter in the terminal where ${brand.name} runs.`, 3) : new Stop(`${brand.name} is not running. Start it first: ${startCommand()}`, 3);
  if (['EACCES', 'EPERM'].includes(error.code)) return new Stop(`${brand.name} runs as ${process.env.BEEKO_SERVICE ? `the user ${clean(process.env.BEEKO_SERVICE)}` : 'another user'}. Try: sudo ${brand.slug} ${clean(process.argv.slice(2).join(' '))}`);
  return error instanceof WrongSetting ? new Stop(error.message, 78) : new Stop(`That did not work. ${clean(error.message)}`);
}

const [job = 'help', ...rest] = process.argv.slice(2);
const command = job === 'devices' ? (rest[0] === 'remove' ? () => COMMANDS.remove(rest.slice(1)) : COMMANDS.phones) : Object.hasOwn(COMMANDS, job) ? COMMANDS[job] : null; // npm run devices is what it was called before.
if (!command) {
  console.log(HELP);
  process.exitCode = ['help', '--help', '-h'].includes(job) ? 0 : 1;
} else if (job === 'start') await command();
else {
  try {
    const joined = ['pair', 'phones', 'devices', 'remove', 'prompt', 'browser'].includes(job) && readJoined(folder);
    if (joined) throw new Stop(`This machine belongs to ${clean(joined.server)}. Type that there.`);
    await command(rest);
  } catch (error) {
    const { message, code = 1 } = error instanceof Stop || error instanceof PlainError ? error : silence(error);
    if (message) console.error(message);
    process.exitCode = code;
  }
}
