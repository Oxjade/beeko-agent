// What a person types on a machine that belongs to a Beeko on another one: beeko join and beeko trust. Only here is decided what may happen on it, and which phones it believes.
import { existsSync, statSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import brand from '../../../brand.json' with { type: 'json' };
import { codeOf } from '../../../shared/code.js';
import { givenName, isOwnName } from '../../../shared/machine-name.js';
import { CODE_WAY } from '../../../shared/phone-card.js';
import { PlainError } from '../checks.js';
import { askHub, controlPath } from '../control.js';
import { hold } from '../hold.js';
import { called, serverName } from '../name.js';
import { commandFor, startCommand, typed } from '../says.js';
import { readJson, Store } from '../store.js';
import { createPlatform } from '../tools/platform.js';
import { lookFolder } from './arm.js';
import { changeJoined, endJoined, endRights, joinWith, labelOf, LINE_FILE, machineName, parseJoinLink, readJoined, saveJoined, usesApp } from './joined.js';

/** What the person can read, as the end of the command. */
class Wrong extends PlainError {}
/** The name of a phone comes from the server, so it stands in quotes, and only when it is a plain one. */
const calls = (name) => (givenName(name) ? `"${name}"` : '');

/** sudo beeko works for the user that Beeko has here, so that no file of root is left behind that Beeko then cannot read. */
function asOwner(folder) {
  if (process.getuid?.() !== 0) return;
  let at = folder;
  while (!existsSync(at)) at = dirname(at);
  const { uid, gid } = statSync(at);
  if (uid === 0) return;
  process.setgroups([gid]); process.setgid(gid); process.setuid(uid);
}
/** Asks one question, or a second one after the answer to the first. What is typed as an answer does not stay in the history of the shell. @param {string} text @param {(answer: string) => string|undefined} [then] the second question, or nothing @returns {Promise<string[]>} */
async function questions(text, then = () => undefined) {
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY }), piped = process.stdin.isTTY ? null : lines[Symbol.asyncIterator]();
  const ask = async (one) => (piped ? (await piped.next()).value ?? '' : await lines.question(one)).trim();
  try { const first = await ask(text), next = then(first); return next ? [first, await ask(next)] : [first]; } finally { lines.close(); }
}
/** Takes the words behind a command apart. @returns {{ words: string[], [option: string]: any }} */
function options(args, known) {
  const found = { words: [] };
  for (let at = 0; at < args.length; at++) {
    const [, name, value] = /^--([a-z]+)(?:=(.*))?$/s.exec(args[at]) ?? [];
    if (!name) { found.words.push(args[at]); continue; }
    if (!(name in known)) throw new Wrong(`There is no --${name} here.`);
    if (known[name] === Boolean) found[name] = true;
    else {
      found[name] = value ?? args[++at];
      if (found[name] === undefined) throw new Wrong(`What comes after --${name} is missing.`);
    }
  }
  return found;
}

/** uses: 'the app', 'a browser', or nothing when nobody on this machine said it yet. */
const phoneLine = ({ name, tap, finger }, uses) => `${codeOf({ tap, finger })}  ${calls(name) || (name ? 'a phone' : 'The phone that added this machine')}${uses ? `, with ${uses}` : ''}${finger ? '' : ` (without a fingerprint, so it cannot approve ${uses === 'a browser' ? 'anything' : 'everything'})`}`;
/** The phones of this machine: those whose yes counts here, and those in a browser whose yes does not. A phone without the mark of the app counts as one in a browser. */
function phonesOf({ phones, browser }, folder) {
  const fingers = readJson(`${folder}/fingers.json`, {}), all = phones.map((one) => ({ ...one, uses: usesApp(one, fingers) ? 'the app' : 'a browser' })), counts = ({ uses, finger }) => uses === 'the app' || Boolean(browser === true && finger);
  return { all, can: all.filter(counts), not: all.filter((one) => !counts(one)) };
}
const linesOf = (phones) => phones.map((one) => `  ${phoneLine(one, one.uses)}`).join('\n');
/** In words, what may happen here. */
function mayText({ may, look, browser }) {
  const from = browser === true ? ' A yes from a browser counts here too, only for one thing at a time and only with your fingerprint, face or PIN.' : '';
  if (may === 'change') return `${brand.name} can look and change things here. For every change it asks your phone.${from}`;
  return `${brand.name} only looks here${look.length ? `, and only opens files in ${look.join(' and ')}` : ', and opens no files'}. It changes nothing.${from}`;
}
/** What a yes from a browser means here, for whoever allows it or takes it back. */
const browserText = ({ browser, server }) => (browser === true ? `A yes from a browser counts here now, only for one thing at a time and only with your fingerprint, face or PIN. It cannot let in a phone, add a service or use the programs on the screen.
The page in a browser comes from ${server}. Whoever takes ${server} over could show you one thing there and have you confirm another. The app does not have this problem.
To take it back, type here: ${typed('join', '--browser no')}` : `A yes counts here only from the ${brand.name} app now, and not from a browser.`);

/** beeko join [the line from the phone] [--name pi] [--may look|change] [--look /srv,/var/log] [--browser yes|no] [--leave] */
export async function join(args, { folder, say = console.log }) {
  const { words, name, may, look, browser, leave } = options(args, { name: String, may: String, look: String, browser: String, leave: Boolean });
  if ((may ?? look ?? browser) !== undefined && words.length && !words.some((one) => one.includes('#join='))) throw new Wrong(`"${words.join(' ')}" does not belong to the command. Leave it out.`); // Such as "on pi", from the sentence in the app.
  if (words.length > 1) throw new Wrong('Put the whole line in single quotes, or type the command without it. Then it asks for the line.');
  if (may !== undefined && !['look', 'change'].includes(may)) throw new Wrong('--may knows two words: look and change.');
  if (name !== undefined && !isOwnName(machineName(name))) throw new Wrong('Choose another name, with letters, digits, spaces and - _ \' only.');
  if (browser !== undefined && !['yes', 'no'].includes(browser)) throw new Wrong('--browser knows two words: yes and no.');
  asOwner(folder);
  const old = readJoined(folder);
  if (leave) {
    if (!old) throw new Wrong('This machine belongs to no other one.');
    endJoined(folder);
    return say(`This machine no longer belongs to ${old.server}. ${ENDED} Restart ${brand.name} here, and remove ${labelOf(old)} on your phone under Connections.`);
  }
  const folders = look === undefined ? undefined : await Promise.all(look.split(',').map((one) => one.trim()).filter(Boolean).map((one) => lookFolder(one, { home: homedir(), folder })));
  const missing = folders?.find((one) => !statSync(one, { throwIfNoEntry: false })?.isDirectory());
  if (missing) throw new Wrong(`There is no folder ${missing} that ${brand.name} can see.`);
  const allows = browser && { browser: browser === 'yes' ? true : undefined };
  if (old && !old.removed && !words.length && (may !== undefined || folders || browser)) {
    changeJoined(folder, { ...(may && { may }), ...(folders && { look: folders }), ...allows });
    const now = readJoined(folder);
    return say([(may || folders) && mayText(now), browser && browserText(now)].filter(Boolean).join('\n'));
  }

  const phones = existsSync(`${folder}/devices.json`) ? new Store(folder).devices().length : 0;
  if (phones) throw new Wrong(`This is your ${brand.name} itself, with ${phones === 1 ? 'a phone' : `${phones} phones`} of its own. Type this on another machine. To have both here, choose another data folder with BEEKO_HOME.`);
  const link = parseJoinLink(words[0] ?? (await questions('Paste the line that your phone shows under Connections, Add a machine: '))[0]);
  if (!link) throw new Wrong('That is not the line that your phone shows. It has #join= in it. Take all of it, from the first quote to the last one.');
  const isHub = await askHub(controlPath(folder), { do: 'status' }).next().then(({ value }) => value?.ok === true, () => false);
  const joined = await joinWith(link, { name: machineName(name) || nameHere(), os: createPlatform().os, ...(old && !old.removed && { was: { id: old.id, key: old.key } }) }).catch((error) => { throw new Wrong(error.message); });
  // The phones of before stay when it is the same server, and so does what was said about a browser. The new line only adds the phone that shows it.
  const isSame = old?.hub === joined.hub && !old.removed, known = isSame ? old.phones.filter(({ tap }) => !link.phones.some((one) => one.tap === tap)) : [];
  new Store(folder); // Makes the folder, when this is the first thing here.
  saveJoined(folder, { ...joined, may: may ?? old?.may ?? 'look', look: folders ?? old?.look ?? [], ...(isSame && old.browser === true && { browser: true }), ...allows, phones: [...known, ...link.phones] });
  const now = readJoined(folder), { can, not } = phonesOf(now, folder);
  say([
    `This machine now belongs to ${now.server}, as ${labelOf(now)}.`, ...(old ? [ENDED] : []), mayText(now),
    ...(now.may === 'look' ? [`To change that, type here: ${typed('join', '--may change')} or ${typed('join', '--look /srv,/var/log')}`] : []),
    ...(can.length ? [`Only ${can.length > 1 ? 'these phones' : 'this phone'} can approve things here:\n${linesOf(can)}`] : []),
    // The line comes from the page that showed it. A server that somebody took over can write the mark of the app into the line of a browser, and only the person can notice that.
    ...(link.phones.some(({ app }) => app) ? [`If you made this line in a browser and not in the app, that page was changed. Then type here: ${typed('join', '--leave')}`] : []),
    ...(not.length ? [`${not.length > 1 ? 'These phones' : 'This phone'} cannot approve anything here:\n${linesOf(not)}\n${browserWay(now)}`] : []),
    ...(can.length || not.length ? [] : [`No phone can approve anything here yet. To let one do that: ${typed('trust')}`]),
    ...(isHub ? [`Now restart ${brand.name} here.`] : process.env.BEEKO_INSTALLS || runs(folder) ? [] : [`Start it: ${startCommand()}`]),
  ].join('\n'));
  return undefined;
}
/** For whoever joins this machine to another server or to none. */
const ENDED = 'What was always allowed here and the services that were connected here have ended.';
/** What to do when a phone in a browser should approve something here. */
const browserWay = ({ browser, server }) => (browser === true ? `From a browser only a phone with a fingerprint, face or PIN counts here. Set that up on the phone, then type here: ${typed('trust')}`
  : `A yes counts here only from the ${brand.name} app, because the page in a browser comes from ${server}. When a phone uses the app, type here: ${typed('trust')}\nTo allow a yes from a browser all the same: ${typed('join', '--browser yes')}`);
const nameHere = () => [serverName(), hostname().split('.')[0]].map(machineName).find(isOwnName) ?? 'machine';
/** Whether the program of this machine runs. */
function runs(folder) {
  try { const lock = hold(new Store(folder)); lock?.close(); return !lock; } catch { return false; }
}

/** What the person has to know before the answer "browser". The app works the code out by itself. */
const codeText = ({ server }) => `The code on a page in a browser comes from ${server}, so whoever controls ${server} can show the code of another phone there. Type browser only when you are sure of ${server}. The app works its code out by itself.`;
const WHICH = `Does that phone use the installed ${brand.name} app, or a browser? A page that was added to the home screen counts as a browser. Type app or browser: `;
/** beeko trust: lets a phone approve things here, by the code that it shows. Whether it uses the app is asked here, because the server could lie about it. beeko trust --remove takes one off. */
export async function trust(args, { folder, say = console.log }) {
  const { words, remove } = options(args, { remove: Boolean });
  asOwner(folder);
  const joined = readJoined(folder);
  if (!joined || joined.removed) throw new Wrong(`This machine belongs to no other ${brand.name}. Phones of this one are paired with: ${commandFor('pair')}`);
  const met = readJson(`${folder}/met.json`, []), { all, can, not } = phonesOf(joined, folder), me = isOwnName(joined.name) ? joined.name : 'this machine'; // The name that the server gives this machine or a phone later does not count here.
  const others = met.filter(({ tap, finger }) => !all.some((one) => one.tap === tap && one.finger === finger));
  const plain = (text) => String(text).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const list = remove ? all : [...not.filter(({ tap }) => !others.some((one) => one.tap === tap)), ...others], title = remove ? `These phones are known on ${me}:` : `${called(joined.server, true)} has these phones, which cannot approve things here yet:`;
  if (can.length && !remove) say(`These phones can approve things on ${me}:\n${linesOf(can)}\n`);
  if (!list.length && (remove || !words.length)) return say(remove ? 'No phone can approve anything here.' : `${called(joined.server, true)} has no other phone. Pair the new one there first.`);
  if (list.length) say(`${title}\n${linesOf(list)}\n`);
  if ([...list, ...(remove ? [] : can)].some(({ name }) => calls(name))) say(`The names in quotes come from ${joined.server}. Only the code tells for sure which phone it is.\n`);
  const find = (text) => [...list, ...can].find(({ tap, finger }) => plain(codeOf({ tap, finger })) === plain(text)), typedIn = words.join('');
  const which = () => { say(codeText(joined)); return WHICH; };
  const [code, uses] = typedIn ? [typedIn, ...(!remove && find(typedIn) ? await questions(which()) : [])] : await questions(remove ? 'Type the code of the one to take off: ' : `On the phone, ${CODE_WAY} Type the code of that page: `, (text) => (!remove && find(text) ? which() : undefined));
  const one = find(code), whose = calls(one?.name) || 'That phone';
  if (!one) throw new Wrong(plain(code) ? 'None of these phones has that code. Nothing was changed.' : 'Nothing was changed.');
  const next = { tap: one.tap, ...(one.finger && { finger: one.finger }), ...(/^(the )?app$/i.test(uses ?? '') && { app: true }), name: one.name };
  changeJoined(folder, ({ phones }) => ({ phones: [...phones.filter(({ tap }) => tap !== one.tap), ...(remove ? [] : [next])] }));
  if (remove || !next.app) endRights(folder, one.tap); // A browser cannot allow anything for always.
  if (remove) return say(`${whose} can no longer approve anything here, and what it always allowed has ended. Services that are connected here stay until you disconnect them on your phone under Connections.`);
  if (!next.app && all.some(({ tap, uses: before }) => tap === one.tap && before === 'the app')) say('What this phone always allowed here has ended, because a browser cannot allow anything for always.\n');
  const now = readJoined(folder);
  return say(phonesOf({ ...now, phones: [next] }, folder).can.length ? `${whose} can now approve things here${next.app ? '' : ', from its browser and only one thing at a time'}.` : `This machine now knows ${whose}, but as one with a browser. ${browserWay(now)}`);
}

/** beeko status on such a machine. */
export function status({ folder }) {
  const joined = readJoined(folder), line = readJson(`${folder}/${LINE_FILE}`, null), running = runs(folder);
  const since = line && new Date(line.at).toLocaleString('sv-SE').slice(0, 16);
  return {
    running, joined, text: joined.removed ? `${joined.server} no longer has this machine.` : [
      `This machine belongs to ${joined.server} at ${joined.origin}, as ${labelOf(joined)}.`,
      !running ? `${brand.name} is not running here. Start it: ${startCommand()}` : line?.state === 'online' ? `Connected since ${since}.` : `No line since ${since ?? 'the start'}. ${line?.why ?? ''}`.trim(),
      mayText(joined), `Phones that can approve things here: ${phonesOf(joined, folder).can.length}. To see them: ${typed('trust')}`,
    ].join('\n'),
  };
}
