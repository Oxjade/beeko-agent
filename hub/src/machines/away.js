// The rounds look at the other machines too: one that should always be there and is not, a disk that is almost full, a service that failed.
import { longText, overText, problemsOf, whenText } from '../health.js';
import { serverItem } from '../itself/sources.js';
import { nameOf } from './joined.js';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, HEALTH_MS = 20_000, MOST = 20;
const PLACE = /^[\w./@+-]{0,80}$/, UNIT = /^[\w.@:\\-]{1,80}$/;
/** One with SSH keeps no line. It is only asked when there is something to do. */
const all = (parts) => parts.machines?.all().filter(({ ssh, use }) => !ssh && use) ?? [];

/** What a machine says about itself. Only numbers, places and names of services count, and the sentences are from here: a machine that lies must not write to the person.
 *  @param {any} said @param {number} now @returns {any} what problemsOf() reads, or null */
export function healthOf(said, now) {
  const { disks, memory, failed } = Object(said), amount = (one) => Number.isFinite(one) && one >= 0, part = (one) => amount(one?.free) && one.size > 0 && one.size < 1e18 && one.free <= one.size;
  if (!Array.isArray(disks)) return null;
  return {
    disks: disks.slice(0, MOST).filter((one) => part(one) && typeof one.place === 'string' && PLACE.test(one.place)).map(({ place, free, size, files }) => ({ place, free, size, files: amount(files) && files <= 100 ? files : null })),
    memory: part(memory) ? { free: memory.free, size: memory.size, swapFree: 0, swapSize: 0, killed: null } : null,
    services: Array.isArray(failed) ? { systemd: true, failed: failed.slice(0, MOST).filter((one) => typeof one?.unit === 'string' && UNIT.test(one.unit)).map(({ unit, since, again }) => ({ unit, since: amount(since) && since <= now + DAY ? since : null, why: 'stopped with an error', again: Number.isInteger(again) && again > 0 && again < 1e6 ? again : 0 })) } : null,
    containers: null, certificates: [], load: null, updates: null, restart: null,
  };
}

/** @param {import('../server.js').Parts} parts @returns {import('../itself/sources.js').Source} */
const source = (parts) => {
  const health = async (one, now, signal) => healthOf(await parts.machines.ask(one.id, { step: 'health' }, { signal, ms: HEALTH_MS }).catch(() => null), now);
  const found = async ({ now, zone, open = [], signal }) => (await Promise.all(all(parts).map(async (one) => {
    const name = nameOf(one), mine = `${one.id}/`;
    if (!parts.machines.isHere(one.id)) {
      // A PC that somebody turns off in the evening is no news. One that runs Beeko as a service should be there.
      return one.service ? [{ id: `gone:${one.id}`, level: 'now', slow: 10 * MINUTE, outside: false, what: name, keep: { machine: one.id, from: one.seen }, text: `${name} has not answered since ${whenText(one.seen, now, zone)}. It is off, or its line is down.` }] : [];
    }
    const state = await health(one, now, signal);
    return !state ? [] : problemsOf(state, now, { open: open.filter((id) => id.startsWith(mine)).map((id) => id.slice(mine.length)), zone }).filter(({ level }) => level === 'bad').map((problem) => {
      const { event, ...item } = serverItem(problem, name); // A standing order is about the services and disks of this server.
      return { ...item, id: `${mine}${item.id}`, keep: { machine: one.id, ...item.keep } };
    });
  }))).flat();
  return {
    name: 'machines', news: found,
    /** Nothing is over as long as nobody can ask it, and also not when the person took it out. */
    async over({ machine, from, ...problem }, { at, gone }) {
      const one = all(parts).find(({ id }) => id === machine);
      if (!one || !parts.machines.isHere(machine)) return null;
      if (from !== undefined) return `${nameOf(one)} is there again. It was gone for ${longText(gone - from)}.`;
      const state = await health(one, gone);
      return state && overText({ ...problem, since: problem.since ?? at }, state, gone, { service: async () => null, server: nameOf(one) });
    },
    async brief(from) { return (await found(from)).filter(({ slow, keep }) => !slow || (keep.from !== undefined && from.now - keep.from >= slow)).map((one) => ({ ...one, warn: true })); },
  };
};
/** @param {import('../server.js').Parts} parts */
export const sources = (parts) => (all(parts).length ? [source(parts)] : []);
