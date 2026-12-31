// The sentences on the pages, and small decisions about lists. No elements here, so all of it is tested without a browser.
import { clock, inClock, when } from '../parts.js';

export { inClock };

/** "Today 14:05" in the middle of a sentence. */
export const inside = (text) => text.replace(/^(Today|Tomorrow|Yesterday)\b/, (word) => word.toLowerCase());
const day = (at, now) => inside(when(at, { time: false, now }));
const moment = (at, now) => `${day(at, now)} ${clock(at)}`;
const plain = (text = '') => text.replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim();
const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// ---- Schedules ----

export const jobIcon = (job) => (isCheckIn(job) ? 'chat' : { reminder: 'bell', task: 'clock', watch: 'eye' }[job.kind] ?? 'clock');
/** A check-in is set by its times under Schedules. The server refuses to remove it here. */
export const isCheckIn = (job) => job.id.startsWith('checkin-');
/** The line under the time in words. card: this schedule waits for an answer of the person. */
export function nextLine(job, { card = false, now } = {}) {
  if (card) return 'Waiting for your answer';
  if (job.running) return 'Working on it now';
  if (!job.on) return 'Paused';
  return job.next ? `Next: ${day(job.next, now)}, ${clock(job.next)}` : 'No next time';
}
const endings = { done: ['check', 'Done'], nothing_new: ['check', 'Nothing new'], blocked: ['lock', 'Could not finish'], failed: ['warn', 'Did not work'] };
/** How it went the last time: { icon, title, text }, or null when it never ran. */
export function lastTime({ last }, now) {
  if (!last?.at) return null;
  const [icon, title] = endings[last.outcome] ?? endings.done, text = plain(last.message);
  return { icon, title: `${title} ${moment(last.at, now)}`, text: text === title ? '' : text };
}

// ---- Memory ----

export const saidOn = (fact, now) => when(`${fact.date}T12:00`, { time: false, now });
export function reminds({ when: words = [] }) {
  if (!words.length) return '';
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;
  return `It comes up when you mention ${list}.`;
}
const fold = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Every word of the search has to be in the line or in the words that bring it back. */
export function fits(fact, search) {
  const all = fold([fact.text, ...(fact.when ?? [])].join(' '));
  return fold(search).split(/\s+/).every((word) => all.includes(word));
}
/** The server names a line after its words, so a changed line has a new id. This finds which one it was: [old id, new id] or null. */
export function renamed(before, now) {
  if (before.length !== now.length) return null;
  const others = before.flatMap((item, i) => (item.id === now[i].id ? [] : [[item.id, now[i].id]]));
  return others.length === 1 && !now.some((item) => item.id === others[0][0]) ? others[0] : null;
}

// ---- Skills, phones, permissions, services ----

/** "find-and-send" reads as "Find and send". */
export const skillName = (name) => upper(name.replaceAll('-', ' ')).replace(/openclaw|pi hole|searxng|uptime kuma|adguard/i, (own) => ({ openclaw: 'OpenClaw', adguard: 'AdGuard Home', 'pi hole': 'Pi-hole', searxng: 'SearXNG' })[own.toLowerCase()] ?? 'Uptime Kuma');
const NEEDS = { proxmox: 'Proxmox', portainer: 'Portainer', 'pi-hole': 'Pi-hole', adguard: 'AdGuard Home', 'uptime-kuma': 'Uptime Kuma', 'inbox-zero': 'your mail', 'book-it': 'the browser' };
/** What a skill that came with Beeko still needs, such as "Needs Portainer under Connections.", or ''. last: what the server sent. Before it has sent it, nothing is said. Pure. */
export function lacksFor({ name, mine }, { connections, browser } = {}) {
  const what = !mine && NEEDS[name], all = connections?.connections;
  if (!what || (name === 'book-it' ? !browser || ['ready', 'old'].includes(browser.state) : !all || all.some((one) => (name === 'inbox-zero' ? one.kind === 'mail' : one.kind === 'home' && one.name === what)))) return '';
  return `Needs ${what} under Connections.`;
}
export const phoneLine = (phone, now) => (phone.thisOne ? 'This phone' : phone.here ? 'Connected now' : `Last here ${moment(phone.lastSeen, now)}`);
export const phoneSince = (phone, now) => `Connected for the first time ${day(phone.pairedAt, now).replace(/^(?!today|yesterday)/, 'on ')}.`;
export const allowedIcon = (kind) => ({ folder: 'folder', file: 'file', newfiles: 'folder', command: 'server', app: 'open', site: 'link', home: 'bulb' })[kind] ?? 'check';
export const allowedLine = (entry, now) => (entry.lastUsed > entry.at ? `Last used ${day(entry.lastUsed, now)}` : `Allowed ${day(entry.at, now)}`);
/** "api.example.com", for people. */
export function host(address = '') { try { return new URL(address).hostname; } catch { return address; } }
/** demo: the AI of the demo is part of it, whatever its address says. */
export const service = (settings, demo = false) => (!settings?.ready ? 'Not connected yet' : demo ? 'Part of the demo' : settings.local ? 'Self-hosted' : host(settings.baseUrl));

// ---- The server, under the menu ----

const reach = { online: 'Connected', connecting: 'Connecting', offline: 'Offline', denied: 'This phone was removed' };
const whys = { unknown: 'It does not know this phone', 'old computer': 'Beeko there needs an update', 'old app': 'This app needs an update' };
/** why: the reason that the connection gave, see shared/connection.js. */
export const reachLine = ({ link, why }) => (link === 'offline' && whys[why]) || (reach[link] ?? '');

// ---- Settings ----

export const quietLine = (quiet) => (quiet ? inClock(`${quiet.from} to ${quiet.to}`) : 'Off');
export const checkInLine = (times) => (times.length ? inClock(`Every day at ${times.join(' and ')}`) : 'Off');
export const namesLines = ({ person, beeko }) => ({ title: `Agent: ${beeko}`, text: `Your name: ${person || 'not set'}` });
/** The times in order, without empty and double ones. The server takes two at most. */
export const tidyTimes = (times) => [...new Set(times.filter((time) => /^\d\d:\d\d$/.test(time)))].sort().slice(0, 2);
export const speeds = [[0.85, 'Slow'], [1, 'Normal'], [1.2, 'Quick'], [1.45, 'Fast']];
export const speedOf = (value) => speeds.reduce((best, one) => (Math.abs(one[0] - value) < Math.abs(best[0] - value) ? one : best))[0];
