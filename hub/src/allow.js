// Decides what is free, what asks, what is serious and what is refused. Shows the cards and keeps "Always allow".
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import brand from '../../brand.json' with { type: 'json' };
import { later } from '../../shared/later.js';
import { MAX_TEXT, randomId } from '../../shared/protocol.js';
import { readYes, writeYes } from '../../shared/yes.js';
import { brief, listed, PlainError, quoted, readSays } from './checks.js';
import { JOINED, TELLING } from './lists.js';
import { UPDATE } from './lock.js';
import { madeAs, madeIn } from './made.js';
import { called } from './name.js';

/** @typedef {import('../../shared/protocol.js').Card} Card */
/** @typedef {import('./tools/index.js').Here} Here */
/** @typedef {import('./tools/index.js').Tool} Tool */

/**
 * What a tool's rule() gives back.
 * @typedef {{
 *   level: 'free'|'ask'|'serious'|'signed'|'refuse',   // signed: only a signature over sign.text is a yes. See prove
 *   text?: string,          // refuse: what the model is told
 *   card?: Pick<Card, 'about'|'title'|'exact'|'change'|'detail'|'said'|'warning'|'machine'|'picture'|'hand'>,   // ask and serious
 *   always?: { kind: 'command'|'app'|'folder'|'file'|'newfiles'|'site'|'home'|'browse'|'tool',       // missing: "Always allow" is not offered
 *     values: string[],     // the exact thing, such as [command, folder, hash of the script]
 *     name?: string,        // how the person would ask for it, when that is not the first of the values, such as "Living room lamp"
 *     command?: string,     // the command itself, when the values begin with something else, such as the machine
 *     from?: string,        // the service or machine it goes to, as `seen` names it. What only that one said does not hold the yes back
 *     own?: string,         // the same, but only for what was read in earlier messages
 *     label: string,        // for the list in the app, such as "df -h"
 *     button: string },     // for the card, such as "Always allow this"
 *   act?: { kind: string, [more: string]: any },   // what it really does, for the list of a standing order. See orders.js
 *   fit?: (card: Card, phone: import('./server.js').ConnectedPhone) => Card,   // signed: the card as this phone gets it, when it is not the same for all of them
 *   sign?: { id?: string, text?: string, by?: 'tap'|'finger', always?: string },   // signed: what the phone signs. Without a text the card has one of its own. With one, the card ends when the text does. always: what it signs for "Always allow"
 *   without?: string,           // the id of a phone that does not get the card, because it is about that phone and its answer would not count
 *   prove?: (phone: any, proof: any, choice: 'once'|'always') => string|undefined,         // signed: checks and books the yes, and gives a sentence when it does not count. Without it the keys of the phone are checked, see lock.js
 *   dropped?: () => void,   // signed: the card went away without a yes
 *   unnamed?: boolean,      // somebody on the card was not named by the person. Then a card about mail or the calendar also says what was read earlier in the chat
 *   edit?: string,          // the field of the tool whose words the person may change on the card. The rule is then worked out again, and the card comes again
 *   edited?: true,          // only in run(): they did
 *   same?: string,          // what must still be the same after a yes: real path, size, time and hash of a file, ...
 *   found?: any             // what rule() looked up and run() needs, such as { path }. run() gets the whole rule as here.rule
 * }} Rule
 */

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const CARD_MS = 240 * MINUTE_MS;
const SIGN_MS = 10 * MINUTE_MS; // A yes that somebody checks later, away from here, must not lie around for hours.
const REASON_MS = 3 * MINUTE_MS; // So long somebody may write why they said no, before the model hears only the no.
const UNUSED_MS = 90 * DAY_MS;
const MOST_ENTRIES = 100;

const hash = (value) => createHash('sha256').update(value).digest('hex');
/** Sentences beside each other, without empty ones and none twice. */
export const plural = (list) => [...new Set(list.filter(Boolean))].join(' ');

// Characters that cannot be seen, or that turn the text around, could hide what is really being allowed.
const show = (text) => text.replace(/[^\P{C}\n\t]|[^\P{Z} \n]|[\u115F\u1160\u2800\u3164\uFFA0\uFE00-\uFE0E\u{E0100}-\u{E01EF}]/gu, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);
/** Never cuts in silence. */
const cut = (text, max) => (text.length > max ? `${text.slice(0, max)} [... ${text.length - max} more characters]` : text);
const line = (text, max) => cut(show(text.replace(/\s+/g, ' ').trim()), max);
const MOST_NAMES = 5;   // in one warning
const MOST_PICTURE = 80_000; // letters of a JPEG as base64 on a card
const MOST_SCRIPTS = 3; // whose text stands on a card
export const MOST_COMMAND = 2000; // letters of a command

// ---- Paths ----

const DEVICE = /^(con|nul|aux|prn|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])\s*(\.|$)/i;
const PRIVATE = 'Not allowed. That is a private place on this server. Nobody can change that from the chat, so do not try another way.';
const KEYS = /\.(pem|key|ppk|p12|pfx|jks|kdb|kdbx|ovpn)$|\.keychain|^id_(rsa|dsa|ecdsa|ed25519)|^wallet\.dat$/;

/** The address of a file with every link followed (6.3). @param {string} text what the model wrote
 *  @param {string} home the person's home folder @returns {Promise<string>} Throws a PlainError when it is refused. */
export async function realPath(text, home, windows = process.platform === 'win32') {
  // Before the disk is touched: only looking at a network share sends the person's Windows login to it.
  const odd = windows && (text.replace(/^[a-z]:/i, '').includes(':') || text.split(/[\\/]/).some((part) => DEVICE.test(part)));
  if (odd || text.includes('\0') || /^[\\/]{2}/.test(text)) throw new PlainError('That is not a path Beeko can use.');
  let path = resolve(home, text.replace(/^~(?=$|[\\/])/, '.'));
  const missing = [];
  for (;;) {
    try {
      const real = await realpath(path);
      if (/^[\\/]{2}/.test(real)) throw new Error('a network share');
      return join(real, ...missing);
    } catch (error) {
      // A link to nowhere is not a new file: writing to it would create something at its other end.
      if (error.code !== 'ENOENT' || await lstat(path).catch(() => null)) throw new PlainError('That path leads nowhere, or the system does not let Beeko in.');
      missing.unshift(basename(path));
      path = dirname(path);
    }
  }
}

const known = new Map();
/** The real path of a folder that stays where it is. Remembered, because find_files asks for thousands of files. */
function real(folder) {
  if (!known.has(folder)) try { known.set(folder, realpathSync.native(folder)); } catch { return folder; }
  return known.get(folder);
}
// Upper case first: a Mac takes the long s in ".ſsh" for an s.
const fold = (text) => text.normalize('NFC').toUpperCase().toLowerCase();
const split = (path, system) => path.split(system === 'win32' ? /[\\/]/ : '/').filter(Boolean);
/** The steps from a folder down to a path, or null when the path is not in it. */
function below(path, folder, system = process.platform) {
  const [steps, start] = [split(path, system), split(folder, system)];
  return start.every((part, index) => steps[index] !== undefined && fold(part) === fold(steps[index])) ? steps.slice(start.length) : null;
}

/** The folder of this program, with its packages. What is written there runs at the next start. */
const PROGRAM = fileURLToPath(new URL('../../', import.meta.url));
/** Which folder this is on the disk, whatever its name looks like: on Windows and most Macs ~/beeko and ~/Beeko are one and the same. */
function idOf(path) {
  try { const { dev, ino } = statSync(path, { bigint: true }); return `${dev} ${ino}`; } catch { return null; }
}
/** Whether a path is this folder or something in it. */
function isIn(path, folder) {
  const wanted = idOf(folder);
  for (let at = path; wanted && at !== dirname(at); at = dirname(at)) if (idOf(at) === wanted) return true;
  return false;
}

/** Where files that Beeko makes for the person go. Writing there is free, so it is another folder when the program itself is in this one. @param {string} home */
export function madeFolder(home) {
  const folder = join(real(home), brand.name);
  return isIn(PROGRAM, folder) ? `${folder}-files` : folder;
}
/** The same as the person knows it. @param {string} home */
export const madeName = (home) => `~/${basename(madeFolder(home))}`;

/** Why a real path is off limits (7.4), or null. @param {string} path from realPath
 *  @param {{ home: string, folder: string, shut?: boolean, write?: boolean, system?: string }} where folder is ~/.beeko. shut: nothing in it may be read, as on a machine that belongs to another server @returns {string|null} */
export function closedPlace(path, { home, folder, shut = false, write = false, system = process.platform }) {
  if (write && isIn(path, PROGRAM)) return `Not allowed. The ${brand.name} program itself is in that folder. Nobody can change it from the chat, so do not try another way. New files for the person go in ${madeName(home)}.`;
  if (system === 'darwin') path = path.replace(/^\/System\/Volumes\/Data(?=\/)/i, ''); // Another name for the whole disk.
  const own = below(path, real(folder), system)?.map(fold);
  if (own) {
    const yours = own[0] === 'outputs' || (own.at(-1)?.endsWith('.md') && (own.length === 1 || ['notes', 'skills'].includes(own[0])));
    return yours && !shut && !write && !own.some((part) => part.startsWith('.')) ? null : PRIVATE;
  }
  const inHome = below(path, real(home), system)?.map(fold);
  const steps = inHome ?? split(path, system).map(fold);
  if (steps.some((part) => part.startsWith('.') || KEYS.test(part))) return PRIVATE;
  if (inHome) {
    if (system === 'darwin' && steps[0] === 'library' && steps[1] !== 'mobile documents') return PRIVATE;
    if (system === 'win32' && steps[0] === 'appdata') return PRIVATE;
    return write && steps.some((part, index) => /^(windows)?powershell$/.test(part) && steps[index - 1] === 'documents') ? PRIVATE : null;
  }
  if (system === 'win32') {
    if (['windows', 'programdata', 'users'].includes(steps[1])) return PRIVATE;
    return write && steps[0] === fold(split(real(home), system)[0]) ? PRIVATE : null;
  }
  const [top, next] = steps[0] === 'private' ? steps.slice(1) : steps;
  if (top === 'var' && next === 'log' && system === 'linux' && !write) return null; // What went wrong on a server stands there. Each file still asks.
  if (['etc', 'proc', 'sys', 'dev', 'var', 'root', 'home', 'users'].includes(top) || (top === 'run' && next !== 'media')) return PRIVATE;
  return write && !['volumes', 'media', 'mnt', 'run'].includes(top) ? PRIVATE : null;
}

/** Whether a real path lies in the program itself or in the folder in which it keeps its settings and keys. @param {string} path @param {string} folder ~/.beeko */
export const isOwn = (path, folder) => isIn(path, PROGRAM) || Boolean(below(path, real(folder)));
/** Files that start something without anybody asking for it, at the next sign-in or at a time, or that let somebody in. */
const BY_ITSELF = [
  String.raw`\.config/(?:autostart|systemd|upstart|environment\.d|plasma-workspace|fish|openbox|i3|sway|hypr|labwc|nushell)/`, String.raw`\.(?:config/)?(?:kde4?|local)/(?:share/)?(?:autostart|systemd|bin|applications|dbus-1|konsole|nautilus/scripts)/`,
  String.raw`(?:^|/)\.(?:bashrc|bash_profile|bash_login|bash_logout|bash_aliases|profile|inputrc|zshrc|zshenv|zprofile|zlogin|zlogout|kshrc|cshrc|tcshrc|login|xprofile|xinitrc|xsession|xsessionrc|xserverrc|pam_environment|vimrc|gitconfig|npmrc)$`,
  String.raw`(?:^|/)(?:\.ssh/|authorized_keys2?$)`, String.raw`(?:^|/)(?:cron(?:tab|\.(?:d|hourly|daily|weekly|monthly))?|crontabs|init\.d|rc\.d|profile\.d|systemd|autostart|launchagents|launchdaemons|startupitems)(?:/|$)`, String.raw`(?:^|/)rc\.local$`,
  String.raw`\.(?:desktop|service|timer|socket|path|plist)$`, String.raw`/programs/startup/`, String.raw`(?:windows)?powershell/.*profile\.ps1$`, String.raw`/etc/(?:profile|environment|bash\.bashrc|zsh/)`, String.raw`^(?:/home/[^/]+|/root|/users/[^/]+|~)/bin/`,
].map((one) => new RegExp(one));
/** @param {string} path a real path, or only the name of a file */
export const startsByItself = (path) => { const plain = fold(path).replaceAll('\\', '/'); return BY_ITSELF.some((one) => one.test(plain)); };

/** The places that closedPlace() has to know. */
export const placesOf = ({ home, store }) => ({ home, folder: store.folder, shut: store.shut });
/** A path as the person knows it. */
function short(path, here) {
  const steps = below(path, real(here.home));
  return steps ? ['~', ...steps].join('/') : path;
}
async function find(text, here, write = false) {
  const path = await realPath(text, here.home);
  const closed = closedPlace(path, { ...placesOf(here), write });
  if (closed) throw new PlainError(closed);
  const info = await stat(path).catch((error) => { if (error.code === 'ENOENT') return null; throw new PlainError('The system does not let Beeko in there.'); });
  if (info && !info.isFile() && !info.isDirectory()) throw new PlainError('That is not an ordinary file.'); // Reading a pipe would hang.
  return { path, info };
}

// ---- The rules that several tools share ----

/** Turns a problem that may be told into a refusal. */
const refusing = (rule) => async (...args) => {
  try { return await rule(...args); } catch (error) {
    if (error instanceof PlainError) return { level: 'refuse', text: error.message };
    throw error;
  }
};

/** For read_file, send_file, open_item with a document or folder, and a watch on a file. found is { path }. asking gives the card its own words when the file is not read but sent or opened. once: "Always allow" does not count and is not offered.
 *  @type {(text: string, here: Here, asking?: (name: string) => { title: string, detail: string, once?: boolean }) => Promise<Rule>} */
export const readRule = refusing(async (text, here, asking) => {
  const { path, info } = await find(text, here);
  if (!info) throw new PlainError('There is no file there. Use find_files to look for it.');
  if (below(path, real(here.store.folder))) return { level: 'free', found: { path } };
  const steps = below(path, real(here.home));
  const top = steps && steps.length > Number(info.isFile()) ? steps[0] : null;
  const telling = TELLING.test(steps?.join('/') ?? path);
  const { local, baseUrl } = here.settings();
  const goes = local ? 'What it reads stays on your own network.' : `What it reads goes to ${new URL(baseUrl).host} to answer you.`;
  const all = top ? `everything in ~/${top}` : short(path, here);
  const { once, ...own } = asking?.(basename(path)) ?? {}, me = here.store.agentName();
  const offer = !telling && !once;
  if (asking && offer) own.detail += ` With "Always allow" ${me} may also read ${all}. ${goes}`;
  return {
    level: 'ask', found: { path }, same: path,
    card: {
      about: 'file', title: top ? `Let ${me} read your ${top}?` : `Let ${me} read ${basename(path)}?`, exact: short(path, here), detail: goes, ...own,
      ...(telling && { warning: 'Its name says that it may hold a password or a key.' }),
    },
    ...(offer && { always: top
      ? { kind: 'folder', values: [join(real(here.home), top)], label: `Read, send and open ${all}`, button: 'Always allow' }
      : { kind: 'file', values: [path], label: `Read, send and open ${all}`, button: 'Always allow this file' } }),
  };
});

/** What the home folder is called on a card. As a service it is Beeko's own, and nobody has it in mind as theirs. */
const homeName = (folder) => (process.env.BEEKO_SERVICE ? folder : 'your home folder');

/** For write_file. found is { path, exists }. change is null for a new file.
 *  @type {(text: string, change: { before: string, after: string, more: number }|null, here: Here) => Promise<Rule>} */
export const writeRule = refusing(async (text, change, here) => {
  const { path, info } = await find(text, here, true);
  if (info?.isDirectory()) throw new PlainError('That is a folder. Name a file in it.');
  if (info?.size > 10_000_000) throw new PlainError('That file is too large to change.');
  const [folder, name, inMade] = [dirname(path), basename(path), path.startsWith(madeFolder(here.home) + sep)]; // Letter for letter, because ~/beeko can be another folder.
  if (!info) {
    if (inMade) return { level: 'free', found: { path, exists: false } };
    return {
      level: 'ask', found: { path, exists: false }, same: `${path}\0new`, act: { kind: 'files', folder },
      card: { about: 'file', title: `Create ${name}?`, exact: short(path, here), detail: `A new file in ${folder === real(here.home) ? homeName(folder) : short(folder, here)}.` },
      always: { kind: 'newfiles', values: [folder], name: basename(folder), label: `New files in ${short(folder, here)}`, button: 'Always allow new files here' },
    };
  }
  const now = hash(await readFile(path));
  if (inMade && madeAs(here.log, path) === now) return { level: 'free', found: { path, exists: true } };
  return {
    level: 'ask', found: { path, exists: true }, same: [path, info.size, info.mtimeMs, now].join('\0'),
    card: { about: 'file', title: `Change ${name}?`, exact: short(path, here), ...(change && { change }), detail: `In ${short(folder, here)}. A copy of the old one is kept for 30 days.` },
  };
});

const RUNS = new RegExp(`${JOINED.source}+`, 'gu');
/** Words of 4 letters or more. In scripts without spaces: every two characters that stand together. */
function pieces(text) {
  const plain = fold(text.normalize('NFKC'));
  const pairs = (plain.match(RUNS) ?? []).flatMap((run) => { const letters = [...run]; return letters.slice(1).map((letter, index) => letters[index] + letter); });
  return new Set([...(plain.replace(RUNS, ' ').match(/[\p{L}\p{M}\p{N}]{4,}/gu) ?? []), ...pairs]);
}
/** For remember (save and forget), and schedule with add: free, or asks when outside text was read (table in 7.5).
 *  @param {'fact'|'reminder'|'task'|'watch'} kind @param {string} text the words that would be saved @param {Here} here @returns {Rule} */
export function saveRule(kind, text, here) {
  const { job, outside, roomOutside, said } = here.run;
  if (job && kind !== 'fact') return { level: 'refuse', text: 'A scheduled run cannot add or remove schedules. Tell the person what you suggest.' };
  if (!outside && !roomOutside) return { level: 'free' };
  if (!outside && (kind === 'fact' || kind === 'reminder')) {
    const theirs = pieces(said.join('\n'));
    const wanted = [...pieces(text)];
    if (wanted.length && wanted.filter((piece) => theirs.has(piece)).length * 2 >= wanted.length) return { level: 'free' };
  }
  const me = here.store.agentName(), titles = { fact: `Change what ${me} remembers?`, reminder: 'Set this reminder?', task: `Let ${me} do this on a schedule?`, watch: `Let ${me} keep watching this?` };
  return { level: 'ask', same: text, card: { about: kind === 'fact' ? 'memory' : 'schedule', title: titles[kind], exact: text } };
}

const OPTIONS = String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?){0,5}`, COMPOSE_DOWN = String.raw`(?:docker-)?compose${OPTIONS}\s+down`, PACKAGES = String.raw`apt(?:-get)?(?:\s+-\S+){0,5}\s+(?:install|remove|purge|autoremove|(?:full-|dist-)?upgrade)`;
const [BEFORE, AFTER] = [String.raw`(^|[\s/\\"';&|(){}<>\`$=,])`, String.raw`(?=[\s"';&|(){}<>\`$,]|$)`]; // The words may stand beside any sign that ends or starts a command.
const RISKY = new RegExp(`${BEFORE}(${COMPOSE_DOWN}|${PACKAGES}|${String.raw`prune|rmi|dnf|yum|pacman|zypper|apk|polkit|pkexec|visudo|usermod|iptables|nft|ufw|loginctl|busctl|systemd-run|rm|rmdir|del|erase|rd|ri|shred|truncate|unlink|dd|mkfs\S*|diskpart|format|sudo|su|doas|runas|chmod|chown|kill|killall|pkill|taskkill|shutdown|reboot|halt|crontab|launchctl|systemctl|sc|schtasks|reg|defaults|security|curl|wget|iwr|irm|nc|ncat|ssh|scp|sftp|rsync|ftp|telnet|nslookup|dig|mail|sendmail|git\s+(push|clean|reset|checkout)|npm\s+publish|eval|exec|source|osascript|iex|saps|invoke-\S+|remove-item|clear-\S+|stop-\S+|set-\S+|start-process|-delete`})(\\.exe)?${AFTER}`, 'gi');
/** Beeko's own commands can let in another phone. Only in small letters, because ~/Beeko is the folder for the files it makes. */
const OWN_COMMAND = new RegExp(`${BEFORE}beeko${AFTER}`), OWN_JOB = '(?:pair|remove|phones|devices)';
/** The same without that name: the files behind it, also after a cd, the scripts of package.json, and the socket it asks through. */
const OWN_WAYS = new RegExp(`${BEFORE}(?:${[
  String.raw`hub[\\/]+src\b[^]{0,200}?\b(?:cli|main|control)\.js`, String.raw`hub[\\/]+src[\\/]+(?:cli|main|control)`, String.raw`cli(?:\.js)?\s+${OWN_JOB}`,
  String.raw`npm${OPTIONS}\s+(?:run(?:-script)?|rum|urn)${OPTIONS}\s+${OWN_JOB}`, String.raw`--run[\s=]+${OWN_JOB}`,
].join('|')})${AFTER}|\\bcontrol\\.sock\\b`, 'i');
/** These only look at services and logs, although systemctl can do more. Not show and cat, whose settings can hold secrets, and nothing about another server. */
const STATE = /^(systemctl (status|is-active|is-enabled|is-failed|list-units|list-timers|list-unit-files)( (--failed|--all|--no-pager|--plain|--type=[a-z,]+|--state=[a-z,-]+|-n ?\d{1,4}|[\w@][\w@:.-]*))*|journalctl( (-u ?[\w@][\w@:.-]*|-n ?\d{1,4}|-p ?[a-z\d]+|-[bkqr]|--no-pager|--disk-usage|--since=[\w:.-]+))+)$/;
/** Of these, the ones that print only a word or a figure. */
const FEW = /^(systemctl is-|journalctl --disk-usage$)/;
/** Programs that only look. Not git: "git status" starts any program that the settings of the folder name. "date" can also set the clock, so only -u and a format may follow it. */
const LOOKS = /^(df|du|ls|date(?=(\s+-u)?(\s+\+\S*)?\s*$)|uptime|free|ps|vm_stat|sw_vers|uname|whoami|lsblk|pmset -g|docker (ps|images|system df)|brew (list|outdated)|get-(process|service|date|volume|psdrive))(\s|$)/i;
/** Those whose output holds nothing a stranger could have written. "date -f" prints a file. */
const OWN = /^(df|date(?!\s+-)|uptime|free|vm_stat|sw_vers|uname|whoami|pmset -g)(\s|$)/i;
/** Followed by the command as the shell reads it: r\m, r''m and r"m" are rm, also with a line that goes on after a backslash. */
const bare = (command) => `${command}\n${command.replace(/\\\r?\n|[\\`](?=\w)|["']/g, '')}`;
const risksIn = (text) => [...bare(text).matchAll(RISKY)].map(([, , word]) => word.toLowerCase());
const letsIn = (text) => [OWN_COMMAND, OWN_WAYS].some((kind) => kind.test(bare(text)));
/** With and without its ending: systemctl reads nginx as nginx.service, and php8.3-fpm too, because .3-fpm is no kind of unit. */
const UNIT_KIND = /\.(service|timer|socket|target|path|mount|automount|swap|slice|scope|device)$/;
/** What a command really does, for the list of a standing order. A whole command that only starts, restarts or reloads one service is named by that.
 *  Not a target, which can end the whole system, not a service that does, and not Beeko's own, one of which installs updates.
 *  script: what the files hold that it starts, so that a right ends when one of them changes. @param {string} command @param {string} folder @param {string} script */
export function commandAct(command, folder, script = '') {
  const [, action, name] = /^systemctl (start|restart|reload) ([\w@][\w@:.-]{0,80})$/.exec(command.trim()) ?? [], unit = name && (UNIT_KIND.test(name) ? name : `${name}.service`);
  if (/\.(service|timer)$/.test(unit ?? '') && !new RegExp(`^(systemd-|${brand.slug}([.@-]|$)|(emergency|rescue|reboot|poweroff|halt|kexec|sleep|suspend|hibernate)\\.)`).test(unit)) return { kind: 'unit', unit, action };
  return { kind: 'command', command, folder, script };
}

/** What to warn about, whether "Always allow" may be offered, and whether its output marks the run. log: it looks at services and logs.
 *  `script` is true when the first word is a script file in the home folder. */
export function commandRule(command, script = false) {
  if (STATE.test(command)) return { risky: null, nested: false, looks: true, always: command.length <= 200, marks: !FEW.test(command), log: true };
  const [risky = letsIn(command) ? brand.slug : null] = risksIn(command);
  const joined = /[;&|<>$`*?(){}[\]~"'\n\r\\!#]/.test(command);
  const nested = /\$\(|`/.test(command);
  return { risky, nested, looks: !joined && LOOKS.test(command) && !/^date\s+-/i.test(command), always: !risky && !joined && (script || LOOKS.test(command)) && command.length <= 200, marks: joined || !OWN.test(command) };
}

const DELETES = /^(rm|rmdir|del|erase|rd|ri|shred|truncate|unlink|dd|mkfs.*|diskpart|format|prune|rmi|(docker-)?compose\s.*down|remove-item|clear-.*|-delete|git\s+(clean|reset|checkout))$/is;
const SENDS = /^(curl|wget|iwr|irm|nc|ncat|ssh|scp|sftp|rsync|ftp|telnet|nslookup|dig|mail|sendmail|git\s+push|npm\s+publish|invoke-(web|rest).*)$/i;
/** One sentence for each kind of risk, however many words there are. Otherwise harmless words could push a warning that matters out of sight. */
export function warnings(text, name) {
  const words = new Set(risksIn(text).map((word) => show(word.replace(/\s+/g, ' '))));
  const [deletes, sends] = [DELETES, SENDS].map((kind) => [...words].filter((word) => kind.test(word)));
  const others = [...words].filter((word) => ![...deletes, ...sends].includes(word));
  return [
    letsIn(text) && `This can let another phone use Beeko on ${called(name)}.`,
    sends.length && 'This can send things over the internet.', deletes.length && 'This can delete files.',
    others.length && `This can change how ${called(name)} works: ${listed(others.map(brief), MOST_NAMES)}.`,
  ].filter(Boolean);
}

const STARTS = /(^|[\s;&|(/])(sh|bash|zsh|dash|python[\d.]*|node|perl|ruby|php|pwsh|powershell|\.)\s/i;
/** What a word of a command means as a path. Nothing for a web address, a network share and the places that only stand for the screen. */
function placeOf(word, folder, here) {
  if (/^([\\/]{2}|https?:)/i.test(word)) return null;
  const path = resolve(folder, word.replace(/^(~|\$HOME|\$\{HOME\}|\$env:USERPROFILE)(?=$|[\\/])/i, () => real(here.home)));
  return /^\/dev\/(null|std(in|out|err))$/.test(path) ? null : path;
}
/** The sentence on a card about them. @param {string[]} closed */
export const touches = (closed) => closed.length > 0 && `This command touches ${closed.length > 1 ? `${closed.length} private places` : 'a private place'}: ${listed(closed.map((word) => brief(show(word))), MOST_NAMES)}.`;
/** The private places that the words of a command name, on another server, where nobody can look at the files themselves. @param {string} command @returns {string[]} */
export function closedThere(command) {
  const home = '/home/there', where = { home, folder: `${home}/.${brand.slug}`, system: 'linux' }, out = new Set();
  for (const word of command.split(/[\s"'`;|&<>()=,]+/)) {
    if (/^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(word) || /^\/dev\/(?:null|std(?:in|out|err))$/.test(word)) continue;
    const isPath = /\//.test(word), path = word.replace(/^(?:~|\$HOME|\$\{HOME\}|\/root|\/home\/[^/]+)(?=$|\/)/, home);
    if (isPath ? closedPlace(posix.resolve(home, path), where) : startsByItself(word) || KEYS.test(fold(word))) out.add(word);
  }
  return [...out];
}
/** Looks at every word of a command that names a file: which are private, what their contents are now, and which are scripts that Beeko wrote.
 *  What such a script does is what the person allows, so its own words are looked at too. */
async function filesIn(command, folder, here) {
  const files = { seen: [], closed: [], script: false, made: [], started: [] };
  const made = madeIn(here.log), isClosed = (path) => closedPlace(path, placesOf(here)), inClosed = isClosed(folder);
  const there = new Set((await readdir(folder).catch(() => [])).map(fold)), first = command.trim().split(/\s/)[0], known = new Set(), texts = [command];
  for (const text of texts) for (const word of new Set(text.split(/[\s"'`;|&<>()=,]+/).filter(Boolean))) {
    const lexical = placeOf(word, folder, here), code = text !== command, single = !/[\\/]/.test(word);
    if (!lexical || known.has(lexical)) continue;
    known.add(lexical);
    // Code holds thousands of words, so the disk is only asked about the files Beeko made.
    const path = code ? lexical : await realpath(lexical).catch(() => lexical);
    // Words such as ".join" are no places, and in a private folder every word would be one. There a single word counts when something has that name.
    if ([lexical, path].some(isClosed) && (!single || !(code || inClosed) || there.has(fold(word)))) files.closed.push(word);
    const info = code && !made[path] ? null : await stat(path).catch(() => null);
    if (!info?.isFile()) continue;
    const contents = info.size < 1_000_000 ? await readFile(path).catch(() => null) : null;
    const state = contents ? hash(contents) : `${info.size} ${info.mtimeMs}`;
    files.seen.push(`${path} ${state}`);
    const isScript = contents?.subarray(0, 2).toString() === '#!' || /\.(sh|command|ps1)$/i.test(path), starts = isScript || STARTS.test(text);
    if (starts) files.started.push(`${path} ${state}`);
    // Without a slash the system would start another file of that name.
    if (word === first && !single && contents && below(path, real(here.home)) && isScript) files.script = state;
    if (made[path] && !contents && starts) throw new PlainError('Not run. The script is too long to check.');
    if (made[path] !== state || !starts) continue;
    files.made.push({ word, path, text: contents.toString(), isText: isUtf8(contents) });
    texts.push(contents.toString());
  }
  return files;
}

/** For run_command. found is { folder, marks, looks, log, made, starts }: without marks the output is `quiet`. looks: it changes nothing. log: it looks at services and logs. made: the scripts in it that Beeko wrote itself, each with its path and its text. starts: it names a file that it starts, or may do so. @type {(args: { why: string, command: string, folder?: string }, here: Here) => Promise<Rule>} */
export const runRule = refusing(async ({ why, command, folder: wanted = '~' }, here) => {
  if (command.length > MOST_COMMAND) throw new PlainError('Not run. Too long to check on a phone. Write it to a file first.');
  if (command.includes('[hidden]')) throw new PlainError('Not run. "[hidden]" stands for a secret that Beeko does not show. The command would not hold the real value.');
  if (command.includes('\0')) throw new PlainError('Not run. The command holds a zero byte.');
  const folder = await realPath(wanted, here.home);
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new PlainError('Not run. There is no such folder to run it in.');
  const files = await filesIn(command, folder, here);
  if (closedPlace(folder, placesOf(here))) files.closed.unshift(short(folder, here));
  const { nested, always, marks, looks, log } = commandRule(command, Boolean(files.script));
  const risks = warnings([log ? '' : command, ...files.made.map(({ text }) => text)].join('\n'), here.name);
  const me = here.store.agentName(), names = (words, most) => listed(words.map((word) => brief(show(word))), most), others = files.made.slice(MOST_SCRIPTS).map(({ word }) => word);
  const wrote = files.made.slice(0, MOST_SCRIPTS).map(({ word, text }) => `${me} wrote ${names([word])} itself: ${cut(show(text), 400)}`).concat(others.length ? `${me} also wrote ${names(others)}.` : []);
  const elsewhere = folder !== real(here.home) && short(folder, here), { closed } = files; // The home folder is where commands usually run, so nothing is said about it.
  return {
    level: risks.length ? 'serious' : 'ask', found: { folder, marks, looks, log, made: files.made, starts: files.started.length > 0 || Boolean(files.script) || /[\\/]/.test(command.trim().split(/\s/)[0]) }, same: [command, folder, ...files.seen].join('\0'),
    act: commandAct(command, folder, files.started.length ? hash(files.started.join('\0')) : ''),
    card: {
      about: 'command', title: `Run a command on ${here.name}?`, exact: command, detail: [elsewhere && `Working directory: ${cut(show(elsewhere), 300)}.`, ...wrote].filter(Boolean).join(' ') || undefined, said: why,
      // What matters most comes first, and every sentence has a limit, so all of them always fit on the card.
      warning: plural([
        touches(closed),
        /\s{20}/.test(command) && 'It has a long gap in it. Read it to the end.', nested && 'This runs another command inside it.', ...risks,
      ]) || undefined,
    },
    ...(always && !risks.length && !files.closed.length && { always: { kind: 'command', values: [command, folder, files.script || ''], label: elsewhere ? `${command} in ${elsewhere}` : command, button: 'Always allow this' } }),
  };
});

// ---- The cards ----

export const YES_TEXT = 'Tap Allow on the card, so it is clear what you are allowing.';
const NOT_AGAIN = 'Do not try to reach the same result in another way.';
const YES = /^(yes|ok|okay|sure|allow|go ahead|do it|sí|si|sim|oui|ja)$/;

/** The texts of a card, safe to show. exact is never shortened, and the limits leave room for everything that code writes. */
export function clean({ about, title, exact, change, detail, said, warning, machine, picture, hand, edit }) {
  return {
    about, title: line(title, 170), // Room for what cut() adds, because a signed title has 200 characters at most.
    ...(exact !== undefined && { exact: show(exact) }),
    ...(change && { change: { ...change, before: show(change.before), after: show(change.after) } }),
    ...(machine && { machine: line(machine, 60) }), ...(picture && picture.length <= MOST_PICTURE && { picture }), ...(hand && { hand }), ...(edit && edit.length <= MAX_TEXT && { edit }),
    ...(detail && { detail: line(detail, 3000) }), ...(said && { said: line(said, 300) }), ...(warning && { warning: line(warning, 2000) }),
  };
}

/** What Beeko read before it asked, because words in it may be the reason for the request. Not said when it is only the file, the calendar or the list of mails that the card is about,
 *  and not on cards about the web and the browser, which give their own reason. before: in this run. earlier: in the same chat, but before that.
 *  @param {Card} card @param {Here['run']} run @param {string} me the name of the agent @param {string[]} told what the card names already @param {boolean} wide also what was read earlier in the chat */
function readBefore(card, { seen = [], seenBefore = [] }, me, told, wide) {
  if (['web', 'browser'].includes(card.about)) return {};
  const own = card.about === 'file' && card.exact ? quoted(basename(card.exact)) : { calendar: 'your calendar', mail: 'the list of your mail' }[card.about];
  const now = [...seen].filter((name) => name !== own), past = [...seenBefore].filter((name) => name !== own && !now.includes(name) && !told.includes(name));
  return readSays(me, now, wide ? past : []);
}

/** The name of an entry of "Always allow" in allowed.json. */
export const keyOf = ({ kind, values }) => hash([kind, ...values].join('\0'));
/** Saved entries of these kinds do not count once the run has read outside text (7.5). When such text was read earlier or came in by itself, for example in a message about a new mail, they do not count either, for as long as it is in the chat:
 *  hours later the AI could still do what a stranger wants. A yes that the person gave after it came counts again, and so does what they ask for themselves. A command that only looks changes nothing, so "How full is the disk?" needs no card after every brief. */
const NOT_AFTER_OUTSIDE = ['command', 'app', 'home', 'newfiles', 'tool'];
/** Whether the person asks for this in the message that is being answered: every word of the command stands there, such as "deploy" for ~/deploy.sh. For what has a name of its own the last word is enough, such as "lamp" for "Living room lamp". */
function isAsked({ values, name, command = values[0] }, request = []) {
  const text = request.join('\n').normalize('NFC').toLowerCase(), wordsOf = (part) => part.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], said = new Set(wordsOf(text));
  const isSaid = (word) => said.has(word) || (JOINED.test(word) && text.includes(word));
  const all = name ? wordsOf(name) : command.split(/\s+/).filter((part) => part[0] !== '-').flatMap((part) => wordsOf(basename(part).replace(/(?<=.)\.\w{1,5}$/, '')));
  return all.length > 0 && (all.every(isSaid) || (Boolean(name) && all.at(-1).length > 2 && isSaid(all.at(-1))));
}
/** Whether a saved yes for this counts in this run. news: what came in by itself or was read after it, when that is why it does not. looks: it only looks.
 *  @param {any} entry @param {Rule['always']} always @param {Here['run']} run @param {boolean} [looks] @returns {{ counts: boolean, news: { at: number, name?: string, read?: boolean }[] }} */
export function holds(entry, always, run, looks) {
  if (!entry) return { counts: false, news: [] };
  // What a service or a machine said may go back to the same one. It knows it already.
  const isBound = NOT_AFTER_OUTSIDE.includes(always.kind) && !(always.from && [...run.seen, ...run.seenBefore].every((name) => name === always.from)), chief = run.helper ?? run;
  // What this very command printed the last time, or this service said, is nothing new to it.
  const read = (chief.readBefore ?? []).filter(({ name, command }) => name !== (always.from ?? always.own) && !(always.kind === 'command' && command === always.values[0])).map((one) => ({ ...one, read: true }));
  const news = isBound && !run.outside && !looks && !isAsked(always, chief.request) ? [...chief.came ?? [], ...read].filter(({ at }) => at >= (entry.at ?? 0)) : [];
  return { counts: !(isBound && run.outside) && !news.length, news };
}
const sameRule = (a, b) => a.level === b.level && a.same === b.same && JSON.stringify(a.always?.values) === JSON.stringify(b.always?.values);

export class Allow {
  /** Open cards by id: { card, runId, end }. */
  #open = new Map();
  /** How the last cards ended, for answers that come too late. */
  #ended = new Map();
  /** Cards that got a no, whose reason may still come, by id: { phone, runId, end(note) }. Nothing can allow these any more. */
  #reasons = new Map();

  /** @param {import('./server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }

  /**
   * Works out the rule, looks in allowed.json and asks when needed. After a yes the rule is worked out again; if level or `same` differ, nothing runs (7.7).
   * Calls here.waiting(true) before a card opens and here.waiting(false) when it is closed.
   * @param {Tool} tool @param {any} args already checked @param {Here} here
   * A new "Always allow" is saved first and announced with parts.announce (7.8).
   * @returns {Promise<{ ok: true, rule: Rule, did?: string } | { ok: false, text: string, declined: boolean, why: string }>}   why: the same for the phone, in a few words
   *   text is for the model. declined counts towards the 3: the person tapped No or did not answer in time. Never throws, except when here.signal stops it.
   */
  async check(tool, args, here) {
    here.signal.throwIfAborted();
    for (const value of Object.values(args)) Object.freeze(value);
    try {
      return await this.#decide(tool, Object.freeze(args), here);
    } catch (error) {
      here.signal.throwIfAborted();
      if (!(error instanceof PlainError)) console.error(`Could not check "${tool.name}":`, error);
      return refused(error instanceof PlainError ? error.message : `${tool.name} did not run, because the hub could not check whether it is allowed.`);
    }
  }
  async #decide(tool, args, here, edited = false) {
    const rule = await tool.rule(args, here);
    // The card of a standing order says that everything else asks. So a light that is not on its list asks too, and nothing counts there that was allowed for other times. A site to read stays allowed.
    const ordered = Boolean(here.run.job && this.parts.orders?.holds(here.run)), strict = ordered && rule.level === 'free' && Boolean(rule.act && rule.card);
    if (rule.level === 'free' && !strict) {
      if (rule.found?.url) this.#used({ key: keyOf({ kind: 'site', values: [rule.found.url.hostname] }) }); // Keeps the entry of a site in use alive.
      return { ok: true, rule };
    }
    if (!strict && !['ask', 'serious', 'signed'].includes(rule.level)) return refused(rule.text ?? 'Not allowed.');
    // Another machine keeps its own list, and only a signature over the text with "from now on" puts something on it. Without prove, one over the text for once would do.
    const lasts = rule.level === 'signed' && Boolean(rule.sign?.always && rule.prove);
    const always = (rule.level === 'ask' || lasts) && rule.card.about !== 'screen' && (!ordered || rule.always?.kind === 'site') ? rule.always : undefined;
    // A saved site was already taken into account by web.rule, which knows when it must ask all the same.
    const { run } = here, entry = always && always.kind !== 'site' ? this.#entry(always) : undefined, { counts, news } = holds(entry, always, run, rule.found?.looks), told = news.map(({ name }) => name).filter(Boolean), came = news.filter(({ read }) => !read), names = (came.length ? came : news).map(({ name }) => name).filter(Boolean);
    if (counts && !lasts) { this.#used(entry); return { ok: true, rule }; }
    // A standing order may do what stands on its own list, and only in its own runs. Everything else asks as always.
    if (rule.act && here.run.job && this.parts.orders?.may(here.run, { ...rule.act, level: rule.level })) return { ok: true, rule };

    if (here.run.helper) return refused(`Not done. This needs the person's yes, and a helper cannot ask. Write in your result what should be done: ${rule.card.title} ${rule.card.exact ?? ''}`.slice(0, 600));
    const { card } = rule;
    const me = this.parts.store.agentName(), isUsual = ['mail', 'calendar'].includes(card.about), { before, earlier } = readBefore(card, run, me, told, !isUsual || rule.unnamed);
    // Mail and calendar are read because the person asked for it, and later things in the same chat have nothing to do with it. rules.js names there what is unusual and where it is from. A sign that is always there is soon not read.
    // What was read earlier only counts when the person did not name everybody, because then it may be the reason.
    const until = readYes(rule.sign?.text)?.until; // The card ends with the text that is signed.
    const { outcome, note, did, text, by } = await this.#ask(here, until ? Math.max(0, until - this.parts.clock.now()) : rule.level === 'signed' ? SIGN_MS : CARD_MS, {
      kind: 'allow', ...clean({ ...card, edit: rule.edit && args[rule.edit], warning: plural([card.warning, news.length > 0 && `You always allow this, but you did not ask for it now. ${me} ${came.length ? (names.length ? `told you about ${listed(names)} before` : 'wrote to you by itself before') : `read ${names.length ? listed(names) : 'something from outside'} before`}.`, !isUsual && before]), detail: plural([card.detail, isUsual && before, earlier]) || undefined }),
      ...(always && { always: always.button }), ...(rule.level === 'serious' && { serious: true, sign: { by: 'finger', must: false } }), ...(rule.level === 'signed' && { ...((rule.sign?.by ?? 'finger') === 'finger' && { serious: true }), sign: { by: 'finger', must: true, ...rule.sign } }),
    }, { prove: rule.prove, tool: tool.name, without: rule.without, fit: rule.fit });
    if (outcome !== 'once' && outcome !== 'always') rule.dropped?.();
    here.signal.throwIfAborted();
    if (outcome === 'change') return this.#decide(tool, Object.freeze({ ...args, [rule.edit]: text }), here, true); // Checked like any other text, and the person says yes to the whole card once more.
    const theirs = note?.trim() ? ` They wrote: "${note.trim()}"` : '';
    if (outcome === 'no') return refused(`Not done. The person said no. ${NOT_AGAIN}${theirs}`, true, 'You said no');
    if (outcome === 'expired') return refused('Not done. The person did not answer. Tell them what is waiting and carry on with the rest.', true, 'You did not answer');
    if (outcome === 'closed') return refused(`Not done. ${(card.about === 'screen' && this.parts[card.machine ? 'machines' : 'screen']?.endedBy?.(here.run)) || 'The card was closed without an answer, for example because the person sent a new message.'}`, false, 'Not done');

    if (outcome === 'always' && lasts) this.#save(always);
    if (rule.level === 'signed') return { ok: true, rule, ...(did && { did }) }; // prove() checked everything in one step with the yes. What was signed is what is done.
    const again = await tool.rule(args, here);
    here.signal.throwIfAborted();
    if (again.level === 'refuse') return refused(again.text ?? 'Not allowed.');
    if (!sameRule(rule, again)) return refused(['file', 'command'].includes(card.about) ? 'Not run. The file changed while waiting.' : 'Not run. Something changed while waiting. Look again first.');
    if (outcome === 'always') this.#save(always);
    return { ok: true, rule: { ...again, by, ...(edited && { edited }) }, ...(did && { did }) }; // by: the phone that said yes, for what only that one may go on with.
  }

  /** Shows a card and waits. The outcome is that of the "asked" message. fit: what it asks of a phone, or why that one cannot say yes, depends on which phone it is. */
  #ask({ run, signal, waiting }, ms, content, { prove, tool, without, fit } = {}) {
    signal.throwIfAborted();
    const { clock, sendAll, store, name } = this.parts;
    const at = clock.now();
    const card = { id: randomId(), at, ...(run.job ? { job: { id: run.job.id, name: run.job.name } } : { messageId: run.message.id }), ...content, expires: at + ms };
    if (card.sign && !card.sign.text) card.sign = { id: card.id, ...card.sign, text: writeYes({ id: card.id, hub: store.id(), machine: card.machine ?? line(called(name), 60), tool, nonce: randomId(), until: card.expires, title: card.title, exact: card.exact ?? '' }) };
    return new Promise((resolve) => {
      const end = (outcome, { from, ...more } = {}) => {
        if (!this.#open.delete(card.id)) return;
        clock.cancel(timer);
        this.#ended.set(card.id, outcome);
        if (this.#ended.size > 200) this.#ended.delete(this.#ended.keys().next().value);
        sendAll({ type: 'asked', id: card.id, outcome });
        const tell = (note) => {
          signal.removeEventListener('abort', stop);
          waiting(false);
          resolve({ outcome, ...more, ...(note && { note }) });
        };
        if (from) this.#reasonOf(card.id, from, run.id, tell); else tell();
      };
      const stop = () => { end('closed'); this.#reasons.get(card.id)?.end(); };
      const timer = clock.later(() => end('expired'), ms);
      signal.addEventListener('abort', stop);
      const open = { card, runId: run.id, end, prove, without, fit, seen: new Map() };
      this.#open.set(card.id, open);
      waiting(true);
      sendAll({ type: 'ask', card }, without, (phone) => ({ type: 'ask', card: this.#for(open, phone) }));
    });
  }

  /** The card is settled for everybody. Only the model waits a little, for the words of the phone that said no. */
  #reasonOf(id, phone, runId, tell) {
    const { clock } = this.parts;
    const end = (note) => { if (!this.#reasons.delete(id)) return; clock.cancel(timer); tell(note); };
    const timer = clock.later(end, REASON_MS);
    this.#reasons.set(id, { phone, runId, end });
  }
  /** This phone is no longer connected, so no reason comes from it. @param {import('./server.js').ConnectedPhone} phone */
  left(phone) {
    for (const reason of [...this.#reasons.values()]) if (reason.phone === phone) reason.end();
  }

  /** A question card: for ask_person (6.3), for the choice of a search and for a call that is going on. text is the answer, or what to tell the model when there is none.
   *  pick: the phone offers its contacts, or the page where a search is chosen. signal: closes the card.
   *  @param {{ question: string, options?: string[], pick?: 'contact'|'search', detail?: string, signal?: AbortSignal }} args @param {Here} here @returns {Promise<{ answered: boolean, text: string }>} */
  async question({ question, options = [], pick, detail, signal }, here) {
    const choices = options.map((option) => line(option, 100)).filter(Boolean).slice(0, 4);
    const { outcome, text } = signal?.aborted ? {} : await this.#ask(signal ? { ...here, signal: AbortSignal.any([here.signal, signal]) } : here, CARD_MS, { kind: 'question', title: line(question, 500), ...(choices.length && { options: choices }), ...(pick && { pick }), ...(detail && { detail: line(detail, 300) }) });
    here.signal.throwIfAborted();
    return outcome === 'answered' ? { answered: true, text } : { answered: false, text: 'No answer. Do nothing that cannot be undone. Tell the person what you still need.' };
  }

  /** A phone answered. @param {import('./server.js').ConnectedPhone} phone @param {{ id: string, choice?: 'once'|'always'|'no'|'change', text?: string, note?: string, more?: boolean, proof?: any, did?: string }} answer
   *  @returns {string|undefined} why it does not count */
  answer(phone, { id, choice, text, note, more, proof, did }) {
    const open = this.#open.get(id), reason = this.#reasons.get(id);
    if (reason?.phone === phone && choice === 'no') reason.end(note);
    if (!open) return void this.parts.send(phone, { type: 'asked', id, outcome: this.#ended.get(id) ?? 'closed' }); // Too late.
    const { card, end } = open, self = choice === 'no' ? null : this.parts.screen?.closed?.(phone);
    if (self) return self; // While Beeko has the mouse of this window's own screen, it could be Beeko that presses there.
    if (card.kind === 'question') {
      if (!text?.trim()) return 'Write an answer first.';
      return void end('answered', { text: text.trim() });
    }
    if (!choice) return 'Tap Allow or No on the card.';
    if (choice === 'change') return !card.edit ? 'This cannot be changed here. Say no, and what should be different.' : !text?.trim() ? 'Write something first.' : void end('change', { text: text.trim() });
    if (choice === 'always' && !card.always) return 'This cannot always be allowed. Allow it once, or say no.';
    if (choice !== 'no') { // When something is wrong, the card stays open.
      if (card.hand?.open?.length && !phone.can?.includes('open')) return UPDATE; // An older app would say yes and open nothing.
      const error = open.prove ? open.prove(phone, proof, choice) : card.sign && this.parts.lock.approves(phone, card.sign, proof);
      if (error) return error;
    }
    end(choice, { note, by: phone.deviceId, ...(did && card.hand?.open && choice !== 'no' && { did }), ...(choice === 'no' && more && !note && { from: phone }) });
  }

  /** A no that comes without a connection: from the locked screen. @param {string} id @returns {boolean} */
  refuse(id) {
    const open = this.#open.get(id);
    if (open?.card.kind !== 'allow') return false;
    open.end('no');
    return true;
  }

  /** The person wrote a message while this run was open (2.2, step 2). Closes the card, or takes the text as the answer to a question.
   *  @param {string} runId @param {string} text
   *  @returns {'none'|'closed'|'answered'|'yes'} answered: do not queue the message as well. yes: the card stays; refuse the message with YES_TEXT. */
  personWrote(runId, text) {
    const mine = (item) => item.runId === runId, open = [...this.#open.values()].find(mine);
    [...this.#reasons.values()].find(mine)?.end(); // What they write now is worth more than the reason.
    if (!open) return 'none';
    if (open.card.kind === 'question') { open.end('answered', { text: text.trim() }); return 'answered'; }
    if (YES.test(text.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}]/gu, '').replace(/\s+/g, ' ').trim())) return 'yes';
    open.end('closed');
    return 'closed';
  }

  /** Closes the card of this run, and nothing runs. Without runId: every card, because the hub stops. @param {string} [runId] */
  close(runId) {
    for (const open of [...this.#open.values()]) if (!runId || open.runId === runId) open.end('closed');
    for (const reason of [...this.#reasons.values()]) if (!runId || reason.runId === runId) reason.end();
  }

  /** The card as this phone gets it. */
  #for({ card, fit, seen }, phone) {
    if (!fit) return card;
    const own = fit(card, phone);
    seen.set(phone.deviceId, JSON.stringify(own.sign));
    return own;
  }
  /** A phone or a machine is not what it was, so an open card may ask something else of a phone now. */
  again() {
    for (const open of this.#open.values()) if (open.fit) for (const phone of this.parts.connected()) {
      const before = open.seen.get(phone.deviceId), card = this.#for(open, phone);
      if (phone.deviceId !== open.without && open.seen.get(phone.deviceId) !== before) this.parts.send(phone, { type: 'ask', card });
    }
  }

  /** The open cards: the chat's first, then the oldest. For "ready". @param {import('./server.js').ConnectedPhone} [phone] only what this one may see, each card as it gets it @returns {Card[]} */
  cards(phone) { return [...this.#open.values()].filter(({ without }) => !phone || without !== phone.deviceId).map((open) => (phone ? this.#for(open, phone) : open.card)).sort((a, b) => Number(Boolean(a.job)) - Number(Boolean(b.job)) || a.at - b.at); }

  // ---- "Always allow" ----

  #entries() {
    const old = this.parts.clock.now() - UNUSED_MS;
    return this.parts.store.allowed().filter((entry) => entry.lastUsed > old);
  }
  /** The saved yes for exactly this thing. */
  #entry(always) { const key = keyOf(always); return this.#entries().find((item) => item.key === key); }
  /** Notes that a saved yes was used, at most once a day. */
  #used({ key }) {
    const now = this.parts.clock.now(), entries = this.#entries(), entry = entries.find((item) => item.key === key);
    if (!entry || now - entry.lastUsed <= DAY_MS) return;
    entry.lastUsed = now;
    this.parts.store.setAllowed(entries);
  }
  #save(always) {
    const [key, at] = [keyOf(always), this.parts.clock.now()];
    const label = line(always.label, 300);
    const others = this.#entries().filter((entry) => entry.key !== key).sort((a, b) => b.lastUsed - a.lastUsed).slice(0, MOST_ENTRIES - 1);
    this.parts.store.setAllowed([...others, { id: randomId(9), kind: always.kind, key, label, ...(always.kind === 'site' && { host: always.values[0] }), at, lastUsed: at }]);
    this.parts.announce(`From now on ${this.parts.store.agentName()} does this without asking: ${label}. You can change that in Settings.`);
  }

  /** What is always allowed. @returns {import('../../shared/protocol.js').AllowedEntry[]} */
  list() { return this.#entries().filter(({ kind }) => later.smartHome || kind !== 'home').sort((a, b) => b.at - a.at).map(({ id, label, kind, at, lastUsed }) => ({ id, label, kind, at, lastUsed })); }
  /** @param {string} id */
  remove(id) { this.parts.store.setAllowed(this.#entries().filter((entry) => entry.id !== id)); }

  /** Sites the person always allows, for web.js. @returns {Set<string>} hosts */
  sites() { return new Set(this.#entries().filter((entry) => entry.kind === 'site').map((entry) => entry.host)); }
}

const refused = (text, declined = false, why = 'Did not work') => ({ ok: false, text, declined, why });
