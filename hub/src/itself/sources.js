// What the rounds look at by themselves: this server, its line to the internet, and the home. Plain code, so a look costs nothing.
import { PlainError } from '../checks.js';
import { longText, overText, problemsOf, whenText } from '../health.js';
import { called } from '../name.js';
import { daysLeft } from './brief.js';
import { keep, kept } from './kept.js';
import { weather } from './weather.js';

/** Something that a source found.
 *  @typedef {{
 *   id: string,             // the same thing has the same id the next time, so it is told once
 *   level?: 'now'|'ask',    // now: something is wrong, told at once and without AI. ask: only the AI can say whether it matters. Without it, nobody is told and only an order may start
 *   text?: string,          // now: the whole message, one line. ask: what the AI reads, such as "From Ada: Can we move to 15:00?"
 *   what?: string,          // the thing as a noun, for "I will not write about nginx.service on atlas again."
 *   about?: string,         // ask: what "Nothing more about this" is about when that is more than this one thing, such as the sender
 *   slow?: number,          // now: must last this many milliseconds before it counts, such as a busy processor
 *   once?: boolean,         // now: something that happened, so it is never over
 *   wakes?: boolean,        // now: comes in the quiet hours too, such as water in the cellar
 *   keep?: any,             // now: handed to over() later
 *   outside?: false,        // code wrote every letter of it. Everything else counts as text from outside
 *   connection?: string,    // where it came from. When that is gone, nobody hears of this any more, and the AI does not either
 *   open?: { mail: string }|{ event: string },   // what a tap opens
 *   seen?: string,          // whose words these are, for the cards that come later, such as "a mail from sam@new.test"
 *   who?: string, address?: string,   // ask: who wrote it. address: only when the person never wrote there, because a name can be anything
 *   event?: { on: 'certificate'|'service'|'disk'|'internet'|'mail'|'page'|'device', target?: string, value?: string|number, confirmed?: boolean },   // for the standing orders
 *  }} Item */
/** A line of the morning brief. Every line must be clear alone. warn: it is wrong. needs: somebody has to do something. at: an appointment, sorted by it. Infinity: behind the others.
 *  waits: no line yet, but something that waits for an answer, with the fields of an Item. The AI writes one sentence about it, or it is only counted, see sum.
 *  @typedef {{ text: string, spoken?: string, warn?: boolean, needs?: boolean, at?: number, id?: string, what?: string, keep?: any, outside?: false, open?: { card?: string, job?: string, mail?: string, event?: string },
 *   waits?: boolean, connection?: string, who?: string, address?: string, about?: string, seen?: string }} Line */
/** What can be looked at. All of it is plain code. Each one throws a PlainError when it could not look, and ends by itself when the signal says so.
 *  over: the sentence for something that was wrong and is not found any more, or null while nobody can tell. at: when it was found first. gone: when it was missing first.
 *  @typedef {{ now: number, zone: string, signal: AbortSignal, open: string[], wants: { on: string, target?: string }[] }} From   open: ids that the person knows to be wrong. wants: what the standing orders wait for
 *  asks: its news are for the AI, so the brief takes in what came last. sum: one line for some of them that nobody wrote a sentence about. waits: they wait for an answer, and are not only new
 *  @typedef {{ name: string, asks?: boolean, sum?: (items: { who?: string, address?: string }[], waits: boolean) => Line, news?: (from: From) => Promise<Item[]>, brief?: (from: From) => Promise<Line[]>, over?: (keep: any, when: { at: number, gone: number }) => Promise<string|null> }} Source */

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
/** A processor is busy for a moment and memory fills for a moment. Only when it lasts it is trouble. */
const LASTS = 10 * MINUTE;
const line = (text, most) => { const one = String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim(); return one.length > most ? `${one.slice(0, most).trim()}...` : one; };

// ---- This server ----

/** The thing with the name of its server, because the message stands alone in the chat. */
function subject({ id, name }, server) {
  const [, kind, about] = /^([a-z]+):?([^]*)$/.exec(id);
  if (kind === 'service' || kind === 'container') return `${name} on ${server}`;
  if (kind === 'disk' || kind === 'files') return `The disk ${/^\/?$/.test(about) ? '' : `${about} `}of ${server}`;
  if (kind === 'certificate') return name;
  return { memory: `The memory of ${server}`, load: `The processors of ${server}`, killed: server.replace(/^y(?=our server$)/, 'Y') }[kind] ?? name;
}
/** The alarm for a problem that problemsOf() found on this machine. server: its name inside a sentence. @returns {any} */
export function serverItem(problem, server) {
  const { id, name, was, since, loops } = problem, what = subject(problem, server), [, kind, about] = /^([a-z]+):?([^]*)$/.exec(id);
  const words = problem.text.slice(name.length);
  return {
    id, level: 'now', text: line(`${what}${kind === 'disk' ? words.replace(' has ', ' has only ') : words}`, 300), what: kind === 'killed' ? `Programs that ${server} had to end` : what,
    keep: { id, name: kind === 'service' ? name : what, was, since, loops }, ...(kind === 'killed' && { once: true }), ...((kind === 'memory' || kind === 'load') && { slow: LASTS }),
    ...((['memory', 'load', 'killed'].includes(kind) || /^(disk|files):\/?$/.test(id)) && { outside: false }), // Names of services, containers, disks and domains come from others.
    ...(kind === 'service' && { event: { on: 'service', target: about } }),
  };
}

function server(parts) {
  const KEPT = 'itself:server';
  /** The last look, for the sentence about something that is over. */
  let health = null;
  const look = async (from, quick) => {
    const found = await parts.platform.health({ url: parts.url, now: from.now, quick, ending: parts.schedule.ending });
    if (!found?.disks.length && !found?.memory) throw new PlainError(`I could not look at ${called(parts.name)}.`);
    return health = found;
  };
  return {
    name: 'server',
    async news(from) {
      const { now, zone, open } = from, name = called(parts.name), found = await look(from, true), before = kept(parts, KEPT, {});
      const restarted = Boolean(before.boot && found.boot && before.boot !== found.boot), days = { ...before.days };
      // One number a day is enough to see a disk that fills up.
      for (const { place, free } of found.disks) if (!(now - (days[place]?.at(-1)?.at ?? 0) < DAY)) days[place] = [...(days[place] ?? []), { at: now, free }].slice(-14);
      const problems = problemsOf(found, now, { open, killed: restarted ? 0 : before.killed ?? null, zone }).filter(({ level }) => level === 'bad');
      keep(parts, KEPT, { boot: found.boot || before.boot, killed: found.memory?.killed ?? before.killed ?? null, days });
      return [
        ...(restarted ? [{ id: 'restarted', level: 'now', once: true, outside: false, what: `A restart of ${name}`, text: `${called(parts.name, true)} was restarted at ${whenText(now - found.up * 1000, now, zone)}.` }] : []),
        ...problems.map((problem) => serverItem(problem, name)),
        // With the ids of the alarms, because what an order takes care of is found by them.
        ...found.disks.map(({ place, free, size }) => ({ id: `disk:${place}`, event: { on: 'disk', target: place, value: Math.round((free / size) * 100) } })),
        ...found.certificates.filter(({ ends }) => ends !== null).map((one) => ({ id: `certificate:${one.name}`, event: { on: 'certificate', target: one.name, value: Math.floor((one.ends - now) / DAY) } })),
      ];
    },
    async over({ since, ...keep }, { at, gone }) { return health && overText({ ...keep, since: since ?? at }, health, gone, { service: parts.platform.service, server: called(parts.name) }); },
    async brief(from) {
      const { now, zone, open } = from, name = called(parts.name), found = await look(from, false), { days = {} } = kept(parts, KEPT, {});
      const problems = problemsOf(found, now, { open, zone }), wrong = problems.filter(({ id, level }) => level === 'bad' && (open.includes(id) || !['memory', 'load'].includes(id)));
      return [
        ...wrong.map((problem) => ({ ...serverItem(problem, name), warn: true })),
        ...found.disks.filter(({ place }) => !wrong.some(({ id }) => id === `disk:${place}`)).flatMap(({ place }) => {
          const left = daysLeft(days[place] ?? []);
          return left === null || left > 30 ? [] : [{ id: `disk:${place}`, needs: true, text: `${subject({ id: `disk:${place}` }, name)} is full in about ${longText(Math.max(1, left) * DAY)}, if it goes on like this.` }];
        }),
        ...(found.updates?.security ? [{ id: 'updates', outside: false, text: `${found.updates.security === 1 ? '1 update' : `${found.updates.security} updates`} for security ${found.updates.security === 1 ? 'waits' : 'wait'} on ${name}.` }] : []),
        ...(found.restart ? [{ id: 'restart', text: `${called(parts.name, true)} waits for a restart, because of ${line(found.restart, 80)}.`, spoken: `${called(parts.name)} waits for a restart` }] : []),
      ];
    },
  };
}

// ---- The line to the internet ----

/** Asked only when the AI service does not answer, or when it runs at home. Two of them, because one can be blocked. */
const ASKED = [['1.1.1.1', 443], ['8.8.8.8', 443]];
/** Longer than two looks are apart. The machine was asleep or off. */
const ASLEEP = 15 * MINUTE;

function internet(parts) {
  const KEPT = 'itself:internet';
  const reaches = async (signal) => {
    let ai = [];
    try { const { baseUrl } = parts.store.model(), { hostname, port } = new URL(baseUrl); if (!parts.settings().local) ai = [[hostname, Number(port) || (baseUrl.startsWith('https:') ? 443 : 80)]]; } catch { /* No AI service yet. */ }
    for (const [host, port] of [...ai, ...ASKED]) if (await parts.platform.connectTime(host, port, signal) !== null) return true;
    return false;
  };
  return {
    name: 'internet',
    async news({ now, zone, signal }) {
      const online = await reaches(signal), { ever, since: before, looked = before, gone = [] } = kept(parts, KEPT, {}), since = now - looked > ASLEEP ? undefined : before; // Who slept in between knows nothing of that time.
      signal.throwIfAborted();
      if (online) {
        // One look without an answer is a moment. From the second one on it was an outage.
        if (!ever || before) keep(parts, KEPT, { ever: true, gone: [...gone, ...(since && now - since > 6 * MINUTE ? [{ from: since, to: now }] : [])].filter(({ to }) => now - to < DAY).slice(-20) });
        return [];
      }
      if (!ever) return []; // Behind a strict firewall these addresses never answer, and that is no outage.
      keep(parts, KEPT, { ever, gone, since: since ?? now, looked: now });
      if (before && !since) return []; // Right after waking up the network is often not there yet.
      const from = since ?? now, name = called(parts.name);
      return [{
        id: 'gone', level: 'now', slow: 5 * MINUTE, outside: false, keep: { from }, what: `The internet connection of ${name}`,
        text: `${called(parts.name, true)} has had no connection to the internet since ${whenText(from, now, zone)}.`, event: { on: 'internet', value: Math.round((now - from) / MINUTE) },
      }];
    },
    async over({ from }, { gone }) { return `${called(parts.name, true)} is connected to the internet again. It was offline for ${longText(gone - from)}.`; },
    async brief({ now, zone }) {
      const { gone = [] } = kept(parts, KEPT, {}), last = gone.filter(({ to }) => now - to < DAY);
      if (!last.length) return [];
      const lasted = longText(last.reduce((sum, { from, to }) => sum + to - from, 0));
      return [{ id: 'gone', outside: false, text: `${called(parts.name, true)} was offline ${last.length === 1 ? `for ${lasted} at ${whenText(last[0].from, now, zone)}` : `${last.length} times in the last day, for ${lasted} in all`}.` }];
    },
  };
}

// ---- The home ----

/** The sensors that mean danger, by the kind that Home Assistant gives them. */
const DANGER = { smoke: 'smoke', gas: 'gas', carbon_monoxide: 'carbon monoxide', moisture: 'water' };
const LOW = 10; // Percent of a battery.

function home(parts) {
  /** The states of the last look, only for devices that a standing order waits for. @type {Map<string, string>} */
  const before = new Map();
  const states = async (signal) => {
    const { url, token } = parts.store.home();
    const answer = await fetch(`${url}/api/states`, { redirect: 'error', headers: { authorization: `Bearer ${token}` }, signal }).catch(() => { throw new PlainError('Home Assistant did not answer.'); }); // The token must not go anywhere else.
    if (answer.status === 401) throw new PlainError('Home Assistant did not accept the access token.');
    const all = answer.ok ? await answer.json().catch(() => null) : null;
    if (!Array.isArray(all)) throw new PlainError(`Home Assistant answered with error ${answer.status}.`);
    return all.filter((one) => typeof one?.entity_id === 'string').map(({ entity_id: id, state, attributes: more }) => ({ id, kind: id.split('.')[0], is: more?.device_class, state: line(state, 60), name: line(more?.friendly_name || id.replace(/^\w+\./, '').replaceAll('_', ' '), 60) }));
  };
  const danger = ({ id, kind, is, state, name }) => {
    const found = kind === 'binary_sensor' && state === 'on' && Object.hasOwn(DANGER, is) ? `${name} reports ${DANGER[is]}.` : kind === 'alarm_control_panel' && state === 'triggered' ? `The alarm "${name}" went off.` : null;
    return found && { id, level: 'now', wakes: true, text: found, what: name, keep: { name } };
  };
  return {
    name: 'home',
    async news({ signal, wants }) {
      const all = await states(signal), changed = [];
      for (const { target } of wants.filter(({ on }) => on === 'device')) {
        const one = all.find(({ id }) => id === target), was = before.get(target);
        if (!one) continue;
        before.set(target, one.state);
        if (was !== undefined && was !== one.state) changed.push({ id: `changed:${target}`, event: { on: 'device', target, value: one.state } });
      }
      return [...all.map(danger).filter(Boolean), ...changed];
    },
    async over({ name }) { return `${name} is fine again.`; },
    async brief({ signal }) {
      const all = await states(signal);
      return all.flatMap((one) => {
        const { id, kind, is, state, name } = one, wrong = danger(one);
        if (wrong) return [{ ...wrong, warn: true }];
        if ((kind === 'lock' && state === 'unlocked') || (kind === 'cover' && ['garage', 'gate', 'door'].includes(is) && state === 'open')) return [{ id, what: name, needs: true, text: `${name} is ${state}.` }];
        if (is === 'battery' && (kind === 'sensor' ? /^\d+(\.\d+)?$/.test(state) && Number(state) <= LOW : state === 'on')) return [{ id, what: name, text: `${name} is almost empty${kind === 'sensor' ? ` (${Math.round(state)} percent)` : ''}.` }];
        return [];
      });
    },
  };
}

const made = new WeakMap(); // They remember a little between two looks, so each hub has its own ones.
/** @param {import('../server.js').Parts} parts @returns {Source[]} */
export function sources(parts) {
  if (!made.has(parts)) made.set(parts, [server(parts), internet(parts), home(parts), weather(parts)]);
  return made.get(parts).filter(({ name }) => (name === 'home' ? parts.store.home()?.token : name !== 'weather' || parts.rounds.options().weather));
}
