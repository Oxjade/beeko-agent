// Standing orders: what starts them, what they may do without asking, and when they stop by themselves. schedule.js keeps them on the disk and runs them.
// A right is never a sentence of the AI. It is what the rule of a tool says that the deed would really do, and code compares the two letter for letter.
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { dateWords } from '../../../shared/dates.js';
import { HOME_LATER, later } from '../../../shared/later.js';
import { commandAct, commandRule, runRule, writeRule } from '../allow.js';
import { listed, outside as fence, PlainError } from '../checks.js';
import { within } from '../commands.js';
import { stamp } from '../context.js';
import { CHECKED } from '../endings.js';
import { mayDo, whenText } from '../health.js';
import { isLocal } from '../model.js';
import { called } from '../name.js';
import { localToMoment } from '../schedule.js';
import { homeList, homeSet } from '../tools/home.js';
import { plainAddress } from '../web.js';

/** Something that happened, as the rounds give it here. source and id name the thing it came from.
 *  @typedef {{ on: 'certificate'|'service'|'disk'|'internet'|'mail'|'page'|'device', target?: string, value?: string|number, confirmed?: boolean, source: string, id: string, text?: string }} Event */
/** act: what a tool gives as its deed, see act in allow.js. says and did: "Restart nginx.service" and "Restarted nginx.service". how: the call, for the AI.
 *  @typedef {{ act: { kind: string, [more: string]: any }, says: string, did: string, how: string }} Right */
/** One thing that started the order. tries: when. over: since when it is no longer so. did: what each try did. waits: it starts when this is over. @typedef {{ tries: number[], over?: number, did?: string[][], waits?: Event }} Cause */
/** The field "order" of a schedule. Without on it starts at a time, and the schedule holds that.
 *  @typedef {{ on?: Event['on'], target?: string, state?: string, below?: number, rights: Right[], tell: 'always'|'changes'|'problems', outside?: boolean,
 *   starts: number[],                    // by an event, in the last 24 hours
 *   causes: Record<string, Cause>, queue: { key: string, at: number, event: Event }[], now?: { key: string, at: number, event: Event }, began?: number,
 *   runs: { at: number, text: string, why?: string, bad?: boolean }[],   // bad: something did not work
 *   since?: number,                      // when the person agreed
 *   until?: string,                      // its last day, such as "2027-01-31", or its last moment, "2027-01-31 18:00", on the clock of the person
 *   off?: string[],                      // it paused itself because of these causes, and they are still there
 *   own?: Record<string, { state?: string, until: number }>,   // devices that it changed itself
 *   doubted?: number, full?: number, idle?: number }} Order   idle: when it said that the AI service did not answer */

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
/** deeds: in one run, over all kinds together. starts: in 24 hours. tries: for one cause, then it pauses itself. */
const MOST = { deeds: 20, starts: 4, tries: 3, rights: 8, what: 1000, runs: 20 };
/** So long the next try waits while the thing is still wrong. A certificate service lets nobody ask again and again, and a full disk does not empty itself in five minutes. */
const GAP = { service: 0, internet: 30 * MINUTE, disk: HOUR, certificate: 12 * HOUR };
/** These happen once, so each of them is a new reason to start. The others are true for a while. */
const ONCE = ['device', 'mail', 'page'];
/** The one that is there renews all certificates: on Debian and Ubuntu, from the snap, on Fedora. */
const CERTBOT = ['certbot.service', 'snap.certbot.renew.service', 'certbot-renew.service'];
const OUTPUT = ['the output of a command', 'the log of a service']; // See run_command.
const CERTAIN = { on: 'on', off: 'off', open: 'open', close: 'closed', lock: 'locked' }; // How a device looks after the deed.

const plural = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
const line = (text, most) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, most).replace(/[\uD800-\uDBFF]$/, ''); // Never half a letter.
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const small = (text) => text[0].toLowerCase() + text.slice(1);
const flat = ({ level, ...act }) => JSON.stringify(Object.entries(act).filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
const no = (text) => { throw new PlainError(text); };

// ---- What can never stand in an order ----

/** Eleven things. fits: how it is written, by its words or as a command (shell). each: the words of the card, when a yes each time can allow it. Without it no card can. instead: what works in its place. */
export const NEVER = [
  { what: 'pay, buy or move money', fits: /\b(pay|buy|purchase|donate|transfer|refund|book|invest|trade)(s|ing|ment)?\b|\bmoney\b/i, instead: 'the order tells them what is due' },
  { what: 'let a phone or a machine in', fits: /\b(pair|phones?|machines?|devices)\b/i, instead: 'the person does that in the app, under Connections' },
  { what: 'change its own rights', fits: /\b(allow|permissions?|rights?|polkit|sudo|root|always)\b|--may/i, instead: 'every right stands in this list, and the person agrees to it once' },
  { what: 'make or change orders and schedules', fits: /\b(orders?|schedules?|remind(er)?s?|watch)\b/i, instead: 'suggest it to the person, and set it up when they agree' },
  { what: 'delete for good', each: 'delete something', shell: true, fits: /\b(delete|remove|erase|empty|purge|prune|wipe|rm|rmdir|del|shred|unlink|truncate)\b|(>\s*\S*|\bto (the )?)(trash|bin|deleted|spam|junk|papierkorb|corbeille|papelera)\b/i, instead: 'the order tells them what can go' },
  { what: 'open or unlock a door, or switch off an alarm', each: 'open or unlock a door', fits: /\b(unlock|open|disarm|alarm_control_panel|lock\.\w+|cover\.\w+)\b/i, get instead() { return later.smartHome ? 'closing and locking work, and so do lights and plugs' : 'the person does that themselves'; } },
  { what: 'install updates', each: 'install updates', shell: true, fits: /\b(updates?|upgrades?|install|apt|apt-get|dnf|yum|beeko-update(\.\w+)?)\b/i, instead: 'the order tells them which updates are waiting' },
  { what: 'restart or shut down the server', each: 'restart the server', shell: true, fits: /\b(reboot|power ?off|halt|shut ?down|(restart|start) (the |this |your |my )?(server|machine|system|computer|pc|host))\b/i, instead: 'restart NAME, for one service' },
  { what: 'stop a service, or touch Beeko itself and the services of the system', each: 'stop a service', shell: true, fits: /\b(stop|disable|mask|kill|killall|pkill|enable|edit)\b|^(start|restart|reload) /i, instead: 'start NAME and restart NAME, for one ordinary service' },
  { what: 'write to somebody', each: 'write to somebody', fits: /\b(send|mail|e-?mail|text|sms|call|message|reply|forward|post|tell|whatsapp|notify)\b/i, instead: 'a message to the person needs no right, and one to somebody else waits for their yes' },
  { what: 'run a command that can change or send something', each: 'run a command that can change something', shell: true, fits: /^run /i, instead: 'start NAME or restart NAME for a service, a command that only looks, such as "run df -h", or a script file in the home folder that does none of this, such as "run ~/copy.sh"' },
];
/** The one of the eleven that a line means. One unit is named on the card as it is, everything else by the words above. */
function neverOf(row) {
  const isCommand = /^run /i.test(row), found = NEVER.find(({ fits, shell }) => (shell || !isCommand) && fits.test(row));
  return found && { ...found, ...(found.each === 'stop a service' && /^\w+ [\w@][\w@:.-]{0,80}$/.test(row) && { each: small(row) }) };
}
const known = () => `start NAME, restart NAME, run COMMAND, ${later.smartHome ? 'home DEVICE ACTION, ' : ''}files FOLDER, move mail from ADDRESS to FOLDER, add events to CALENDAR`;

// ---- What it may do without asking ----

const VERBS = { start: ['Start', 'Started'], restart: ['Restart', 'Restarted'], reload: ['Reload', 'Reloaded'] };
const HOME = { on: ['Turn on', 'Turned on'], off: ['Turn off', 'Turned off'], open: ['Open', 'Opened'], close: ['Close', 'Closed'], stop: ['Stop', 'Stopped'], lock: ['Lock', 'Locked'], play: ['Play', 'Played'], pause: ['Pause', 'Paused'], start: ['Start', 'Started'] };

/** The right to one service. Null when no order may have it. */
async function unitRight({ kind, unit, action }, { platform, name, store }) {
  if (kind !== 'unit') return null;
  const me = store.agentName();
  if (action === 'reload' && process.env.BEEKO_SERVICE && !mayDo().reload) no(`${me} runs as a service, and the server cannot let it reload one. In its place: restart ${unit}`);
  for (const one of CERTBOT.includes(unit) ? [unit, ...CERTBOT] : [unit]) {
    if (await platform.service(one)) return { act: { kind, unit: one, action }, says: `${VERBS[action][0]} ${one}`, did: `${VERBS[action][1]} ${one}`, how: `run_command with the command: systemctl ${action} ${one}` };
  }
  return no(`There is no ${unit} on ${called(name)}. ${CERTBOT.includes(unit) ? 'Look with "systemctl list-units --all" what renews the certificates there.' : 'Look up its exact name with "systemctl list-units --all".'}`);
}
/** The right to one command, letter for letter. The same commands that "Always allow" is offered for, because those change nothing and hold nothing that the shell would change. */
async function commandRight(command, here) {
  const { level, always, act, text } = await runRule({ why: '', command }, here);
  if (level === 'refuse') no(text);
  if (act.kind === 'unit') return unitRight(act, here);
  if (/\bcertbot\b/.test(command)) no('certbot needs root and cannot run from here. In its place: start certbot.service');
  return level === 'ask' && always ? { act, says: `Run exactly: ${command}`, did: `Ran ${command}`, how: `run_command with the command: ${command}` } : null;
}
/** Words for what only a smart home can do. */
const SMART = /\b(lights?|lamps?|heating|heater|thermostat|blinds?|shutters?|curtains?|plugs?|locks?|unlock|doors?|garage|scenes?)\b/i;
async function homeRight(device, action, value, here) {
  if (!later.smartHome) no(HOME_LATER);
  if (!homeSet.works(here)) no('There is no home connected. The person does that in the app, under Connections.');
  if (/^alarm_control_panel\./.test(device)) return null;
  const { level, act } = await homeSet.rule({ device, action, value }, here);
  if (level === 'serious') return null;
  const [says, did] = act.value === undefined ? HOME[action].map((verb) => `${verb} ${device}`) : [`Set ${device} to ${act.value}`, `Set ${device} to ${act.value}`];
  return { act, says, did, how: `home_set with ${JSON.stringify({ device, action, ...(value !== undefined && { value }) })}` };
}
/** New files in one folder. The rule of write_file says what that is. */
async function filesRight(folder, here) {
  const { level, act, text } = await writeRule(join(folder, `${randomUUID()}.txt`), null, here);
  if (level === 'refuse') no(text);
  return { act: act ?? { kind: 'files', folder }, says: `Make new files in ${act?.folder ?? folder}`, did: 'Made a new file', how: `write_file with a new name in ${folder}` };
}
/** One line of the AI becomes a right, or it is said why not. Null: one of the eleven things. @param {string} row @param {import('../tools/index.js').Here} here @returns {Promise<Right|null>} */
async function rightOf(row, here) {
  const [, action, name] = /^(start|restart|reload) ([\w@][\w@:.-]*)$/i.exec(row) ?? [];
  if (name && !/^(the|this|server)$/i.test(name)) return unitRight(commandAct(`systemctl ${action.toLowerCase()} ${name}`, here.home), here);
  const [, command] = /^run (.+)$/i.exec(row) ?? [];
  if (command) return commandRight(command, here);
  const [, device, deed, value] = /^home ([a-z_]+\.[a-z0-9_]+) (?:turn[_ ])?(\w+)(?: (?:to )?(.+))?$/i.exec(row) ?? [];
  if (device) return homeRight(device.toLowerCase(), deed.toLowerCase(), value, here);
  if (!later.smartHome && !/^(start|restart|run|files|move|add) /i.test(row) && SMART.test(row)) no(HOME_LATER); // Otherwise its card would promise to ask for it.
  const [, folder] = /^files (?:in )?(.+)$/i.exec(row) ?? [];
  if (folder && !/^cloud:/i.test(folder)) return filesRight(folder, here);
  if (NEVER[4].fits.test(row)) return null; // Before a tool is asked: moving a mail to the trash is deleting it.
  // The tools of the connections bring rights of their own, such as moving the mail of one sender into one folder.
  for (const tool of here.run.tools ?? []) { const right = await tool.right?.(row, here); if (right) return right; }
  const away = [['mail_move', 'mailbox', /^move mails? from /i], ['calendar_change', 'calendar', /^add (events?|appointments?) to /i]].find(([name, , fits]) => fits.test(row) && !here.run.tools?.some((tool) => tool.name === name));
  return away ? no(`No ${away[1]} is connected that ${here.store.agentName()} may change. The person does that in the app, under Connections.`) : null;
}

// ---- Checking what the AI proposes ----

const LEVELS = { certificate: ['days left, such as 14', 1, 90], disk: ['percent free, such as 10', 1, 90], internet: ['minutes without it, such as 10', 5, 1440] };
const DEVICE = /^([a-z_]+\.[a-z0-9_]+)(?:\s+(?:is |to |goes )?([a-z\d_]{1,30}))?$/;

/** What has to be true so that it starts. Throws a PlainError when it never would. */
async function eventOf({ on, target = '', below }, here) {
  const { name, platform, clock, url, web } = here, server = called(name), wanted = target.trim(), [says, low, high] = LEVELS[on] ?? [];
  if (says && !(below >= low && below <= high)) no(`below: must be ${says}, from ${low} to ${high}.`);
  if (on === 'internet') return { on, below };
  const health = ['certificate', 'disk'].includes(on) && await platform.health({ url, now: clock.now(), quick: true }).catch(() => null);
  if (on === 'certificate') {
    const names = (health?.certificates ?? []).map((one) => one.name.toLowerCase()), one = wanted.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (one && !names.includes(one)) no(names.length ? `target: must be one of ${names.join(', ')}, or leave it out for all of them.` : `I see no certificate of ${one} on ${server}. Leave target out for every one that I see.`);
    return { on, below, ...(one && { target: one }), ...(!names.length && { note: `Right now I see no certificate on ${server}, so it waits for the first one. Tell the person that.` }) };
  }
  if (on === 'service') {
    const unit = /\.(service|timer|socket|mount)$/.test(wanted) ? wanted : `${wanted}.service`;
    if (!/^[\w@][\w@:.-]{0,80}$/.test(wanted)) no('target: must be the name of the service, such as nginx.service.');
    return await platform.service(unit) ? { on, target: unit } : no(`target: there is no ${unit} on ${server}. Look up its exact name with "systemctl list-units --all".`);
  }
  if (on === 'disk') {
    const places = (health?.disks ?? []).map((one) => one.place);
    const place = wanted && places.length > 1 ? places.find((one) => one === wanted) : places.find((one) => one === '/') ?? places[0];
    return place === undefined ? no(places.length ? `target: must be one of ${places.join(', ')}.` : `I cannot see the disks of ${server}.`) : { on, below, target: place };
  }
  if (on === 'mail') {
    if (!/^[^\s@<>"]{1,64}@[^\s@<>"]{3,190}$/.test(wanted)) no('target: must be the whole address of the sender, such as ada@example.org.');
    return here.run.tools?.some((tool) => /^mail_/.test(tool.name)) ? { on, target: wanted.toLowerCase() } : no('No mailbox is connected. The person does that in the app, under Connections.');
  }
  if (on === 'page') {
    const rule = web.rule(wanted, here);
    return rule.level === 'refuse' ? no(`target: ${rule.text}`) : { on, target: plainAddress(wanted).href, card: rule.card };
  }
  if (!later.smartHome) no(HOME_LATER);
  const [, device, state] = DEVICE.exec(wanted) ?? no('target: must be the exact id of the device from home_list, such as switch.pump, or with a state, such as switch.pump off.');
  if (!homeSet.works(here)) no('There is no home connected. The person does that in the app, under Connections.');
  const row = (await homeList.run({ words: device }, here)).text.split('\n').find((one) => one.startsWith(`${device} | `)) ?? no(`target: there is no device ${device}. Get the exact id from home_list.`);
  if (!state && /^-?\d/.test(row.split(' | ')[3] ?? '')) no(`target: ${device} is a number that changes all the time, so it would start again and again. Take a device that is on or off.`);
  return { on, target: device, ...(state && { state }) };
}

const UNTIL = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d))?$/;
/** The moment when an order ends. A day counts to its last minute. */
function endOf(until, zone) {
  const [year, month, day, hour, minute] = UNTIL.exec(until).slice(1).map((part) => part && Number(part));
  return hour === undefined ? localToMoment(zone, year, month, day + 1, 0, 0) : localToMoment(zone, year, month, day, hour, minute);
}
/** "Sunday, 31 January 2027", or "Sunday, 31 January 2027 at 18:00". */
function untilText(until) {
  const [, year, month, day, hour, minute] = UNTIL.exec(until);
  return `${dateWords(Date.UTC(year, month - 1, day), { zone: 'UTC', year: true })}${hour ? ` at ${hour}:${minute}` : ''}`;
}
/** Checks what the AI gave as the end. next: when it would run first, for one that starts at a time. */
function untilOf(text, next, { store, clock }) {
  const { zone } = store.options(), now = clock.now(), until = text.trim().replace('T', ' ').replace(/ (\d):/, ' 0$1:').replace(/( \d\d:\d\d):00$/, '$1'), [, year, month, day, hour = 0, minute = 0] = UNTIL.exec(until) ?? no('until: must be a date such as 2027-01-31, or a date with a time such as 2027-01-31 18:00.');
  if (hour > 23 || minute > 59 || new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== Number(day) || month < 1 || month > 12) no('until: that date does not exist.');
  const end = endOf(until, zone);
  if (end <= now) no(`until: that is over already. It is now ${stamp(now, zone).slice(1, -1)}.`);
  if (next >= end) no('until: it would end before it ever runs.');
  return until;
}

/** The instruction as a sentence to the person who reads the card. That they hear of it stands there in a line of its own. */
const toReader = (what) => what.replace(/\bthe person's\b/gi, 'your').replace(/\b(tell|ask|inform|remind|show|give|send|warn|for|to|with) the person\b(?! (who|in|from|at|with|named|called)\b)/gi, '$1 you')
  .replace(/(?:,? and(?: then)?|,? then|[.;] then) (?:tell|inform) you(?: about it| so)?\.?$/i, '.');

/** Checks everything. What may not stand in an order is left out and named, and never turns into something wider.
 *  @param {any} wanted as the tool order sends it @param {import('../tools/index.js').Here} here
 *  @returns {Promise<{ problems: string[], left: { what: string, each: string, instead: string }[], made?: { name: string, what: string, time?: { time: string, days: number[], next: number }, words?: string, order: Order, card?: any, note?: string } }>} */
export async function checkOrder({ name, what, on, target, below, at, days, until, may = [], tell = 'always' }, here) {
  const problems = [], left = [], rights = [], words = toReader(line(what, MOST.what + 1));
  const told = (error) => { if (!(error instanceof PlainError)) throw error; problems.push(error.message); };
  if (!line(name, 40)) problems.push('name: missing.');
  if (!words) problems.push('what: missing.');
  if (words.length > MOST.what) problems.push(`what: too long. The person reads all of it on the card, so keep it under ${MOST.what} characters.`);
  let event = {}, time, when;
  if (on && (at || days?.length)) problems.push('Give on, or at with days, and not both.');
  else if (on) try { event = await eventOf({ on, target, below }, here); } catch (error) { told(error); }
  else if (/\d{4}-\d\d-\d\d/.test(at ?? '')) problems.push('at: an order repeats, so give a time such as 16:00 together with days. For something once, use schedule.');
  else if (!at) problems.push('Say what starts it: on, or at together with days.');
  else { const found = here.schedule.timeOf({ kind: 'task', at, days }); if (found.problem) problems.push(found.problem); else ({ time, words: when } = found); }
  let end;
  if (until?.trim()) try { end = untilOf(until, time?.next, here); } catch (error) { told(error); }

  const rows = [...new Set(may.map((row) => line(row, 300)).filter(Boolean))];
  if (rows.length > MOST.rights) problems.push(`may: at most ${MOST.rights} lines.`);
  for (const row of rows.slice(0, MOST.rights)) try {
    const right = await rightOf(row, here);
    if (right) { if (!rights.some(({ act }) => flat(act) === flat(right.act))) rights.push(right); continue; }
    const thing = neverOf(row);
    if (!thing) problems.push(`may: "${row}" is no right. These are: ${known()}.`);
    else if (!thing.each) problems.push(`may: "${row}" can never stand in an order, because no order may ${thing.what}. What works: ${thing.instead}.`);
    else if (!left.some(({ each }) => each === thing.each)) left.push(thing);
  } catch (error) { if (error instanceof PlainError) error.message = `may: "${row}": ${error.message}`; told(error); }
  if (problems.length) return { problems, left };
  const { card, note, ...starts } = event;
  return { problems, left, made: { name: line(name, 40), what: words, ...(time && { time, words: when }), ...(card && { card }), ...(note && { note }), order: { ...starts, rights, tell, ...(end && { until: end }), ...((here.run.outside || here.run.roomOutside) && { outside: true }), starts: [], causes: {}, queue: [], runs: [] } } };
}

// ---- The lines of the card and of the page. All of them by code ----

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** @param {Order} order @param {{ words?: string, days?: number[], time?: string, remote?: boolean }} more words: when, for one that starts at a time */
function starts({ on, target, state, below }, { words, days, time, remote }) {
  switch (on) {
    case 'certificate': return `${target ? `the certificate of ${target}` : 'a certificate'} ends in ${plural(below, 'day')} or less`;
    case 'service': return `${target} fails`;
    case 'disk': return `the disk${target ? ` ${target}` : ''} has less than ${below} percent free`;
    case 'internet': return `the internet was gone for ${plural(below, 'minute')}${remote ? ', as soon as it is back' : ''}`; // Its own AI service is on the other side.
    case 'mail': return `a mail from ${target} comes`;
    case 'page': return `${target} changes`;
    case 'device': return `${target} ${state ? `is ${state}` : 'changes'}`;
    default: return days?.length === 1 ? `every ${WEEK[days[0]]} at ${time}` : words;
  }
}
const TELLS = { always: 'each time it is done', changes: 'when it changed something', problems: 'when something went wrong' };
/** What it may do now. An order from before the smart home was switched off keeps the rest. */
const rightsIn = ({ rights }) => (later.smartHome ? rights : rights.filter(({ act }) => act.kind !== 'home'));
const asksOf = (order) => (rightsIn(order).length ? 'before everything else' : 'before it changes anything');
const endsOf = ({ until }) => (until ? `on ${untilText(until)}` : 'when you stop it');
const label = (text) => (/^(a|the|every) /.test(text) ? capital(text) : text); // A name such as nginx.service keeps its small letter.

/** What the installer has not allowed yet, and the whole line that allows it. That line takes the place of the old one, so what is allowed already stands in it too. Null when nothing is missing, or when Beeko is no service. */
function missing({ rights }) {
  if (!process.env.BEEKO_SERVICE) return null;
  const { restart, start, reload = [], update, reboot } = mayDo(), has = { restart, start, reload };
  const lacks = rights.filter(({ act: { kind, unit, action } }) => kind === 'unit' && !has[action].includes(unit)).map(({ act: { unit, action } }) => `${action} ${unit}`);
  const old = [...Object.entries(has).flatMap(([action, units]) => units.map((unit) => `${action} ${unit}`)), update && 'update', reboot && 'reboot'].filter(Boolean);
  return lacks.length ? { lacks, line: `sudo sh server/install.sh --may "${[...old, ...lacks].join(', ')}"` } : null;
}

/** The card. Of the AI only the name and the instruction stand on it, and the instruction as one line, so that it cannot look like another one.
 *  @param {NonNullable<Awaited<ReturnType<typeof checkOrder>>['made']>} made @param {{ each: string }[]} left @param {import('../tools/index.js').Here} here @param {{ name: string, order?: Order }} [old] the order that it takes the place of */
export function cardOf({ what, time, words, order, card }, left, here, old) {
  const { store, name, orders } = here, me = store.agentName(), lacks = missing(order), more = old?.order ? order.rights.filter(({ act }) => !old.order.rights.some((one) => flat(one.act) === flat(act))) : [];
  return {
    about: 'order', title: `Let ${me} do this by itself?`,
    exact: [
      `When: ${label(orders.when({ order, words, ...time }))}`, `Does: ${what}`, ...order.rights.map(({ says }) => `May do without asking: ${says}`),
      `Asks you: ${capital(asksOf(order))}.`, `Tells you: ${capital(TELLS[order.tell])}.`, `Ends: ${capital(endsOf(order))}.`, lacks && `This line allows it: ${lacks.line}`,
    ].filter(Boolean).join('\n'),
    detail: [old && `It takes the place of your order "${old.name}".`, card?.detail].filter(Boolean).join(' ') || undefined,
    warning: [more.length && `It may do more than your old order: ${more.map(({ says }) => says).join(', ')}.`, lacks && `${called(name, true)} does not let ${me} ${lacks.lacks.join(' or ')} yet.`, left.length && `This needs a yes each time: ${left.map(({ each }) => each).join(', ')}.`, card?.warning].filter(Boolean).join(' ') || undefined,
  };
}

// ---- What a run did ----

const LOOKED = /^(Looked|Read|Found|Searched)\b/;
/** The steps that changed something, in a few words. ended: by the person, so a step that was open then is no deed. Any other that broke off may have changed something. @returns {{ says: string[], changed: boolean, clean: boolean }} clean: nothing failed */
function deedsOf(steps = [], ended = false) {
  const says = [];
  let changed = false, clean = true;
  for (const { verb, state, text } of steps) {
    if (!['running', 'writing'].includes(verb) || !['done', 'failed', !ended && 'stopped'].includes(state) || LOOKED.test(text)) continue;
    if (/^(You said no|You did not answer|Not done)/.test(text)) continue; // The person knows that.
    const [, action, unit] = /\bsystemctl (start|restart|reload) (\S+)/.exec(text) ?? [], command = /^Ran (.+)$/.exec(text)?.[1];
    says.push(unit ? (state === 'done' ? `${VERBS[action][1]} ${unit}` : `Could not ${action} ${unit}`) : text.replace(/\.$/, ''));
    if (state !== 'done') clean = false;
    if (state !== 'failed' && !(command && commandRule(command).looks)) changed = true;
  }
  return { says: [...new Set(says)], changed, clean };
}

export class Orders {
  /** What the open runs have used of their rights, by the id of the order. @type {Map<string, { deeds: number, seen: string[], did: string[], ran?: boolean, strange?: boolean }>} */
  #open = new Map();

  /** @param {import('../server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }

  /** An AI service far away does not answer while the internet is gone. */
  get #remote() { return !isLocal(this.parts.store.model().baseUrl); }
  /** Such as "nginx.service fails". @param {{ order: Order }} job or what the tool made @returns {string} */
  when({ order, words, days, time }) { return starts(order, { words, days, time, remote: this.#remote }); }
  /** For the phone, see job in shared/from-hub/itself.js. words: when, for one that starts at a time. */
  lines(job, words) {
    const { order, what } = job, lacks = missing(order), when = this.when({ order, words, days: job.days, time: job.time });
    return {
      when: order.on ? `When ${when}${!later.smartHome && order.on === 'device' ? `. It does not start now. ${HOME_LATER}` : ''}` : capital(when), does: what, may: rightsIn(order).map(({ says }) => says), asks: `It asks you ${asksOf(order)}.`, tells: `Tells you ${TELLS[order.tell]}.`, ends: `${this.isOver(order) ? 'Ended' : 'Ends'} ${endsOf(order)}.`,
      ...(order.since && { since: order.since }), ...(this.isOver(order) && { over: true }),
      ...(lacks && { missing: lacks.line }), runs: order.runs,
    };
  }
  /** Its last day is over. Nothing starts it any more, and it may do nothing. @param {Order} order */
  isOver({ until }, now = this.parts.clock.now()) { return until !== undefined && now >= endOf(until, this.parts.store.options().zone); }
  /** An order of this name. A new one takes its place. */
  named(name) { return this.parts.schedule.orders().find((job) => job.name.toLowerCase() === name.toLowerCase()); }

  /** Sets it up, after the yes. old: the one that it takes the place of. @returns {{ ok: boolean, text: string, id?: string }} */
  add({ name, what, time, words, order, note }, old) {
    const { ok, text, id } = this.parts.schedule.addOrder({ name, what, ...time, order: { ...order, since: this.parts.clock.now() } }, old), lacks = missing(order), when = this.when({ order, words, ...time });
    return !ok ? { ok, text } : { ok, id, text: [
      `Set: ${order.on ? 'when ' : ''}${when}. ${order.on ? `Nothing runs now. It starts at most ${MOST.starts} times in 24 hours, and pauses itself when the same thing comes back after ${MOST.tries} tries.` : `The first time is ${this.parts.schedule.nextOf(id)}.`} ${order.until ? `It ends ${endsOf(order)}` : 'It has no end'}. The person can pause and remove it in the app, under Schedules. The id is ${id}.`,
      note, order.on === 'internet' && this.#remote && 'Your AI service is on the internet too, so the order starts as soon as the connection is back. Tell the person that.',
      lacks && `${called(this.parts.name, true)} does not let you ${lacks.lacks.join(' or ')} yet. Tell the person to run this line on the server, in the folder they installed Beeko from: ${lacks.line}`,
    ].filter(Boolean).join('\n') };
  }

  // ---- What starts them ----

  /** What the orders wait for. The rounds then look at it even when the person switched its messages off. A page is looked at by the schedule itself. @returns {{ on: string, target?: string }[]} */
  wants() { return this.parts.schedule.orders().filter(({ on, order }) => on && order.on && order.on !== 'page').map(({ order: { on, target } }) => ({ on, ...(target && { target }) })); }

  /** What the rounds see right now, every 5 minutes, also when it is the same as before. It does not wait for a run.
   *  @param {Event[]} events @returns {(Event & { tells?: boolean, told?: boolean, tried?: boolean })[]} those that an order takes care of, at every look as long as it does.
   *  No alarm comes for them within the first hour. tried: its last run did not help, and it waits before the next one. tells: the order writes when it is done, so the rounds do not say that it is over. told: the order paused itself and said so, so the person knows that it is wrong */
  happened(events) {
    const { schedule, clock } = this.parts, now = clock.now(), cared = new Map(), before = JSON.stringify(schedule.orders());
    for (const job of schedule.orders()) {
      if (!job.order.on || job.order.on === 'page') continue;
      for (const [event, how] of this.#look(job, events.filter((event) => this.#fits(job.order, event)), now)) {
        const { tells, told, tried } = cared.get(event) ?? { told: true, tried: true };
        cared.set(event, { tells: tells || how.tells, told: told && how.told, tried: tried && how.tried }); // Another order may still be at it.
      }
    }
    if (JSON.stringify(schedule.orders()) !== before) schedule.keep();
    return [...cared].map(([event, { tells, told, tried }]) => ({ ...event, ...(told ? { told: true } : { ...(tells && { tells: true }), ...(tried && { tried: true }) }) }));
  }
  #fits({ on, target, state, below }, event) {
    if (event.on !== on || (target !== undefined && String(event.target).toLowerCase() !== target.toLowerCase())) return false;
    if (on === 'device') return !state || String(event.value).toLowerCase() === state;
    return on === 'disk' ? event.value < below : on === 'certificate' ? event.value <= below : on === 'internet' ? event.value >= below : true;
  }
  /** @returns {[Event, { tells?: boolean, told?: boolean, tried?: boolean }][]} */
  #look(job, events, now) {
    const { order } = job, there = new Set(events.map(keyOf)), cared = [];
    order.starts = order.starts.filter((at) => now - at < DAY);
    if (order.off) order.off = order.off.filter((key) => there.has(key)); // Gone in between: when it comes back it is news again.
    for (const [key, cause] of Object.entries(order.causes)) {
      if (there.has(key)) {
        if (cause.over !== undefined || ONCE.includes(order.on)) this.#again(cause, now);
        delete cause.over;
      } else {
        const waited = cause.waits;
        delete cause.waits;
        cause.over ??= now;
        if (waited && job.on) { this.#again(cause, now); this.#next(job, waited, now); }
        if (now - cause.over > DAY) delete order.causes[key];
      }
    }
    for (const event of events) {
      const key = keyOf(event), { [key]: cause } = order.causes, last = cause?.tries.at(-1);
      if (order.off?.includes(key)) { cared.push([event, { told: true }]); continue; }
      if (!job.on || this.isOver(order, now) || this.#itself(order, event, now)) continue;
      if (event.on === 'mail' && event.confirmed !== true) { this.#doubt(job, now); continue; }
      const tells = { tells: order.tell === 'always' || (order.tell === 'changes' && cause?.did?.at(-1)?.length !== 0) };
      if (order.now?.key === key || order.queue.some((one) => one.key === key)) cared.push([event, tells]); // It is at it.
      else if (event.on === 'mail' && cause?.tries.length) cared.push([event, tells]); // The mailbox names a new mail for up to an hour, but each one counts once.
      else if (event.on === 'internet' && this.#remote) { (order.causes[key] ??= { tries: [] }).waits = { ...kept(event), text: 'It is back now.' }; cared.push([event, tells]); }
      else if (!ONCE.includes(event.on) && last + GAP[event.on] > now) cared.push([event, { ...tells, ...(order.runs.at(-1)?.bad && { tried: true }) }]);
      else {
        const what = this.#next(job, event, now);
        if (what) cared.push([event, what === 'stopped' ? { told: true } : tells]);
      }
    }
    return cared;
  }
  /** Starts it, or says why not. */
  #next(job, event, now) {
    const { starts, causes: { [keyOf(event)]: cause } } = job.order;
    if (cause?.tries.length >= MOST.tries) { this.#stop(job, event, now); return 'stopped'; }
    if (starts.length >= MOST.starts) return void this.#full(job, event, now);
    this.#start(job, event, now);
    return 'started';
  }
  /** It was over for a while. What was tried more than a day ago does not count any more. */
  #again(cause, now) {
    const tries = cause.tries.filter((at) => now - at < DAY);
    Object.assign(cause, { tries, did: tries.length ? cause.did?.slice(-tries.length) : undefined });
  }
  /** The next change of a device that the order changed itself. Without this, "when the pump changes, turn it on" would start itself. */
  #itself(order, { on, target, value }, now) {
    const own = on === 'device' && order.own?.[target];
    if (!own) return false;
    delete order.own[target];
    return now < own.until && (!own.state || own.state === String(value));
  }
  #start(job, event, now) {
    const { order } = job, key = keyOf(event);
    (order.causes[key] ??= { tries: [] }).tries.push(now);
    order.starts.push(now);
    order.queue.push({ key, at: now, event: kept(event) });
    this.parts.schedule.begin(job); // Does nothing while it runs. ended() then goes on with the next.
  }
  /** The page of an order has changed. The schedule looks at it. @param {string} text what is gone and what is new */
  changed(job, text) {
    const { order } = job, now = this.parts.clock.now();
    order.starts = order.starts.filter((at) => now - at < DAY);
    const event = { on: 'page', target: order.target, source: 'page', id: createHash('sha256').update(text).digest('hex').slice(0, 12), text };
    if (order.starts.length >= MOST.starts) this.#full(job, event, now); else this.#start(job, event, now);
  }

  // ---- What it says without a run ----

  /** Anybody can write a sender into a mail. Once a day, because a stranger could send thousands. */
  #doubt(job, now) {
    const { order, name } = job;
    if (now - order.doubted < DAY) return;
    order.doubted = now;
    this.#say(job, { text: `A mail says that it is from ${order.target}, but the mail service did not confirm the sender. So your order "${name}" did nothing with it.` }, 'news', `Your order "${name}" waits for mails from ${order.target}.`);
  }
  /** Its page did not answer three times in a row. Said once, until it answers again. */
  blind(job, why) {
    const { order: { target }, name } = job;
    this.#say(job, { text: `I cannot look at ${target} for your order "${name}". ${why} I try again every hour.`, outside: true, seen: [plainAddress(target)?.hostname ?? target] }, 'news', `Your order "${name}" waits for a change of this page.`);
  }
  /** The fifth start in a day. For what is wrong with the server the alarm of the rounds comes, because the order does not take care of it now. */
  #full(job, { on }, now) {
    const { order, name } = job, { zone } = this.parts.store.options();
    if (!ONCE.includes(on) || now - order.full < DAY) return;
    order.full = now;
    this.#say(job, { text: `Your order "${name}" has run ${MOST.starts} times in 24 hours, so it did not start again. The next time it can is ${whenText(order.starts[0] + DAY, now, zone)}.` }, 'news', `An order starts at most ${MOST.starts} times in 24 hours by itself.`);
  }
  /** Its last day is over. The schedule has switched it off. */
  over(job) {
    const { order, name } = job;
    order.queue = [];
    this.#say(job, { text: `Your order "${name}" has ended, because it was only for the time until ${untilText(order.until)}. Tell me when you want it again.` }, 'news', `You agreed to your order "${name}" until ${untilText(order.until)}.`);
  }
  /** Three times, and it is there again. */
  #stop(job, event, now) {
    const { order, name } = job, key = keyOf(event), did = order.causes[key].did ?? [], [first = []] = did, lacks = missing(order);
    const same = first.length > 0 && did.length >= MOST.tries && did.every((one) => one.join() === first.join()), short = (text) => text.replace(/\.service\b/g, '');
    const still = {
      service: same && first.length === 1 && first[0].endsWith(` ${event.target}`) ? 'it still fails' : `${short(event.target ?? '')} still fails`, disk: `the disk ${event.target} still has only ${event.value} percent free`,
      certificate: `the certificate of ${event.target} ${event.value < 0 ? 'has ended' : `still ends in ${plural(event.value, 'day')}`}`, internet: this.#remote ? 'the internet was gone once more' : 'the internet is still gone', device: `${same && first.length === 1 && first[0].endsWith(` ${event.target}`) ? 'it' : event.target} has changed again`,
    }[event.on];
    /** me: "I" in the chat, and the name on the page of the order. */
    const says = (me) => [
      `${me} ${same ? listed(first.map((one) => short(small(one)))) : `ran your order "${name}"`} three times, and ${still}. ${me} stopped trying. ${me === 'I' ? 'Look at it with me?' : 'It needs a look from you.'}`,
      lacks && `${called(this.parts.name, true)} does not let me ${lacks.lacks.join(' or ')} yet. This line allows it: ${lacks.line}`,
    ].filter(Boolean).join('\n\n'), text = says('I');
    Object.assign(job, { on: false, last: { at: now, outcome: 'blocked', message: says(this.parts.store.agentName()).slice(0, 600), outside: true } });
    Object.assign(order, { off: [key], queue: [] });
    this.#say(job, { text, outside: true, seen: [event.target].filter(Boolean) }, 'alarm', `Your order "${name}" started three times for the same reason.`);
  }
  #say(job, message, ring, why, asked) { this.parts.schedule.tell(job, { ...message, ring, why }, asked); }

  // ---- A run ----

  /** What a run starts with. What happened may hold words of a stranger, so it is fenced and the run carries the mark. @returns {{ text: string, outside: boolean, seen: string[] }} */
  message(job, now) {
    const { order, name, what, zone } = job, lacks = missing(order), me = this.parts.store.agentName();
    if (!order.now && order.queue.length) order.now = order.queue.shift();
    order.began = now;
    const { event } = order.now ?? {}, seen = event ? { mail: [`a mail from ${order.target}`], page: [plainAddress(event.target)?.hostname ?? event.target], device: [`the state of ${event.target}`] }[event.on] ?? [] : [];
    this.#open.set(job.id, { deeds: 0, seen, did: [] });
    return {
      outside: Boolean(event || order.outside), seen,
      text: [
        `${stamp(now, zone)} Standing order "${name}". The person agreed to it, and it runs without them. In it, "you" is the person:\n${what}`,
        event ? `It starts now because of this:\n${fence(FROM[event.on], factOf(event, now - order.now.at))}` : order.on && 'The person started it by hand, so nothing has to be wrong.',
        rightsIn(order).length ? `You may do exactly this without asking, up to ${MOST.deeds} times in this run:\n${rightsIn(order).map(({ how }) => `- ${how}`).join('\n')}\nEverything else asks the person first. Do only what the order needs, and do not look for another way when something does not work.` : 'You may only look. Everything that changes something asks the person first.',
        lacks && `${called(this.parts.name, true)} does not let ${me} ${lacks.lacks.join(' or ')} yet. When it fails, tell the person that this line allows it: ${lacks.line}`,
        `End with one or two sentences for the person: what was wrong, what you did, and what is true now. They hear from you ${TELLS[order.tell]}.`,
      ].filter(Boolean).join('\n\n'),
    };
  }

  /** Whether this is a run of an order. What the person allowed for all other times does not count in it, because its card says that everything else asks. @returns {boolean} */
  holds(run) { return this.#open.has(run.job?.id) && !run.helper; }
  /** Whether this run may do this without a card: only in a run of this order, only what stands in it word for word, and all kinds together at most 20 times. This is the one place where that is counted. @returns {boolean} */
  may(run, act) {
    const id = run.job?.id, open = this.#open.get(id), job = open && !run.helper && this.parts.schedule.orders().find((one) => one.id === id);
    if (!job?.on || this.isOver(job.order)) return false;
    const { level } = act, isCommand = act.kind === 'command', right = rightsIn(job.order).find((one) => flat(one.act) === flat(act));
    if (!right || !(level === 'ask' || level === 'free' || (level === 'serious' && act.kind === 'unit'))) {
      if (isCommand) open.strange = true; // The person may allow it, and then what it prints counts like a page.
      return false;
    }
    // A command counts only while the run has read nothing but what started it, and what its own commands said.
    if (isCommand && (open.strange || [...run.seen].some((name) => !open.seen.includes(name) && !(open.ran && OUTPUT.includes(name))))) return false;
    if (open.deeds >= MOST.deeds) return false;
    open.deeds++;
    if (isCommand) open.ran = true;
    open.did.push(right.did);
    if (act.kind === 'home') this.#mine(job.order, act);
    return true;
  }
  #mine(order, { device, action }) { (order.own ??= {})[device] = { ...(CERTAIN[action] && { state: CERTAIN[action] }), until: this.parts.clock.now() + 11 * MINUTE }; } // Two looks of the rounds.

  /** What is true after a run, by code. A renewal can end without an error and renew nothing, and an AI can say "done" all the same. Only for an order that may do something about it.
   *  @returns {Promise<{ ok: boolean, text: string }|undefined>} ok: what started it is no longer so. text: without a full stop */
  async after({ order: { on, target, below, rights, now: cause } }, { outcome }) {
    const { platform, clock, url } = this.parts, event = cause?.event;
    if (!event || !rights.length || !['done', 'nothing_new'].includes(outcome) || !['certificate', 'service', 'disk'].includes(on)) return undefined;
    const now = clock.now(), health = await within(20_000, platform.health({ url, now, quick: true })).catch(() => null), same = (name) => String(name).toLowerCase() === String(event.target).toLowerCase();
    if (on === 'service') return health?.services?.failed.some(({ unit }) => same(unit)) ? { ok: false, text: `${target} still fails` } : undefined; // That it runs is what run_command looks at.
    if (on === 'disk') {
      const disk = health?.disks.find(({ place }) => same(place)), free = disk && Math.round((disk.free / disk.size) * 100);
      return disk && { ok: free >= below, text: `The disk ${disk.place} ${free >= below ? 'has' : 'still has only'} ${free} percent free` };
    }
    const one = health?.certificates.find(({ name, ends }) => ends !== null && same(name)), days = one && Math.floor((one.ends - now) / DAY);
    return one && { ok: days > below, text: `The certificate of ${one.name} ${days < 0 ? 'has ended' : `${days > below ? 'ends' : 'still ends'} in ${plural(days, 'day')}`}` };
  }

  /** The run is over. asked: the person started it and waits. @param {any} job @param {Awaited<ReturnType<import('../run.js').Runs['runJob']>>} result */
  ended(job, { outcome, message = '', outside = false, seen, again = false, steps, files, cost, used, check, sources, after }, asked) {
    const { order, name } = job, { schedule, clock, store } = this.parts, now = clock.now(), { zone } = store.options(), { began = now, now: cause } = order, open = this.#open.get(job.id);
    this.#open.delete(job.id);
    delete order.now;
    delete order.began;
    const stopped = outcome === 'stopped', { says, changed, clean } = deedsOf(steps, stopped), bad = outcome === 'failed' || outcome === 'blocked';
    const entry = cause && order.causes[cause.key], still = after?.ok === false ? after.text : (check?.looked ?? []).find((_, i) => check.fine?.[i] === false);
    /** Something did not work, whatever the AI says about it. A second way that got there in the end is fine. */
    const wrong = !stopped && (bad || still !== undefined || (!clean && !after?.ok));
    // A light needs no right, so may() did not hear of it.
    const own = order.on === 'device' && steps?.some(({ where, state }) => where === 'home' && state === 'done') && order.rights.find(({ act }) => act.device === order.target)?.act;
    if (own && !order.own?.[own.device]) this.#mine(order, own);
    // The AI service did not answer, so nothing was tried. That must not use up the three tries, or an order is off after an evening without the service.
    const idle = again && Boolean(cause) && !changed && now - cause.at < DAY;
    if (idle && ONCE.includes(order.on)) order.queue.unshift(cause); // Nobody tells it a second time.
    else if (idle) { entry?.tries.pop(); order.starts.pop(); if (entry && !entry.tries.length) delete order.causes[cause.key]; } // It is still wrong at the next look, and starts again.
    else if (entry) (entry.did ??= []).push(clean && !bad ? [...new Set(open?.did ?? [])] : []);
    const quietIdle = idle && now - order.idle < DAY && !asked; // Said once a day.
    if (!idle) delete order.idle; else if (!quietIdle) order.idle = now;
    if (!quietIdle) order.runs = [...order.runs, {
      at: began, text: `${says.join(', ').slice(0, 200) || (bad || stopped ? 'Did nothing' : 'Changed nothing')}${stopped ? '. It was stopped' : bad ? '. It did not get to its end' : still ? `. ${still}` : ''}`,
      ...(wrong && { bad: true }), ...(cause ? { why: whyOf(cause.event) } : asked && { why: 'you started it' }),
    }].slice(-MOST.runs);
    job.last = { at: now, outcome: stopped ? 'failed' : outcome, message: stopped ? 'Stopped.' : message.slice(0, 600), outside };
    // One that starts at a time has nothing that would pause it, so five failures in a row do. A run that ends well and got nothing done is one too.
    job.fails = !order.on && (bad || (wrong && !changed)) ? (job.fails ?? 0) + 1 : 0;
    const over = job.fails >= 5 && job.on;
    if (over) Object.assign(job, { on: false, last: { ...job.last, outcome: 'blocked' } });
    const quiet = quietIdle || ({ always: false, changes: !changed && !wrong, problems: !wrong }[order.tell] && !asked);
    if (!stopped && !quiet) {
      const words = outcome !== 'nothing_new' && message.trim(), paused = over ? '\n\nThat was the fifth time in a row, so I paused it.' : '';
      const text = bad ? `I could not ${idle ? 'start' : 'finish'} your order "${name}". ${message}${idle ? ' I go on trying.' : ''}` : words || (says.length ? `I ran your order "${name}": ${listed(says.map(small), 5)}.` : `I ran your order "${name}". There was nothing to do.`);
      this.#say(job, { text: `${text}${paused}`, outside, seen, files, steps, cost, used, check: checked(check, after), sources }, over ? 'alarm' : 'news', `Your order "${name}" ran at ${whenText(began, now, zone)}.`, asked);
    }
    if (order.queue.length && job.on) schedule.begin(job);
  }
  /** The person paused it, or started it again. */
  switched(job, on) {
    const { order } = job;
    order.queue = [];
    delete order.off;
    if (on) Object.assign(order, { causes: {}, starts: [], own: {}, doubted: undefined, full: undefined, idle: undefined });
  }
}

/** What was true at the end stands with everything else that was looked at. When it is still wrong, that is the first thing to read. */
function checked(check, after) {
  if (!after) return check;
  const { state = 'done', text = CHECKED.only, looked = [], fine = looked.map(() => null) } = check ?? {};
  return { ...(after.ok ? { state, text } : { state: 'failed', text: CHECKED.wrong(small(after.text)) }), looked: [...looked, after.text], fine: [...fine, after.ok] };
}
const keyOf = ({ source, id }) => `${source}:${id}`;
/** What is kept of an event. */
const kept = ({ on, target, value, source, id, text }) => ({ on, target, value, source, id, ...(text && { text: String(text).slice(0, 4000) }) });
const FROM = { certificate: 'this server', service: 'this server', disk: 'this server', internet: 'this server', mail: 'a mail', page: 'a page on the web', device: 'the devices in the home' };
/** The same behind "because", for the page. */
const whyOf = ({ on, target, value }) => line({
  certificate: () => `the certificate of ${target} ${value < 0 ? 'had ended' : `had ${plural(value, 'day')} left`}`, service: () => `${target} had failed`, disk: () => `the disk ${target} had ${value} percent free`,
  internet: () => `the internet was gone for ${plural(value, 'minute')}`, mail: () => `a mail from ${target} came`, page: () => `${plainAddress(target)?.hostname ?? target} had changed`, device: () => `${target} was ${value}`,
}[on](), 160);
/** What happened, for the AI. */
function factOf({ on, target, value, text }, ago) {
  const fact = {
    certificate: () => `The certificate of ${target} ${value < 0 ? 'has ended' : `ends in ${plural(value, 'day')}`}.`, service: () => `${target} has failed.`, disk: () => `The disk ${target} has ${value} percent free.`,
    internet: () => `The internet was gone for ${plural(value, 'minute')}.`, mail: () => `A mail from ${target} came. The mail service confirmed the sender.`, page: () => `${target} has changed.`, device: () => `${target} is ${value} now.`,
  }[on]();
  return [fact, ago > 2 * MINUTE && `That was ${plural(Math.round(ago / MINUTE), 'minute')} ago.`, text].filter(Boolean).join('\n');
}
