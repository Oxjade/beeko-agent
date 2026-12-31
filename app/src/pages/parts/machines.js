// On the page Connections: the other machines and the services in the home.
import { after, now as moved } from '../../../../look/motion.js';
import { serverSays } from '../../called.js';
import { el } from '../../dom.js';
import { group, pending, row, when } from '../../parts.js';
import { under } from '../leaf.js';
import { list, living } from '../living.js';
import { inside } from '../words.js';

/** The services that Beeko has a list of paths for: { id, name, text, address, token }. token: where the person makes one, in the words of that service. */
export const HOME = [
  { id: 'proxmox', name: 'Proxmox', text: 'Virtual machines and containers', address: 'https://proxmox.home:8006', token: 'You make it in Proxmox under Datacenter, Permissions, API Tokens. It looks like beeko@pve!phone=1a2b3c4d-…' },
  { id: 'portainer', name: 'Portainer', text: 'Docker containers', address: 'https://nas.home:9443', token: 'You make it in Portainer under My account, Access tokens.' },
  { id: 'pi-hole', name: 'Pi-hole', text: 'Blocks ads for every device at home', address: 'http://pi.hole', token: 'Pi-hole calls it an app password. You make it in the settings under Web interface / API.' },
  { id: 'adguard', name: 'AdGuard Home', text: 'Blocks ads and trackers at home', address: 'http://adguard.home:3000', user: true, token: 'The name and the password that open the page of AdGuard Home. It has no tokens.' },
  { id: 'uptime-kuma', name: 'Uptime Kuma', text: 'Watches if your services run', address: 'http://nas.home:3001', token: 'You make it in Uptime Kuma in the settings, under API Keys.' },
];

/** No wheel turns and no empty row shines for longer than this. In milliseconds. */
export const SOON = 10_000;
/** The clock of the movement falls behind on a slow phone, and there ten seconds would become twenty. */
const clock = () => (globalThis.beekoManual ? moved() * 1000 : performance.now());
/** Calls fn once so many real milliseconds are over. Only those count in which counts() is true, and no jump, as after a phone slept. Gives what calls it off. */
export function limit(ms, fn, counts = () => true) {
  let left = ms, last = clock(), off = null;
  const look = () => { const time = clock(); if (counts()) left -= Math.min(1000, time - last); last = time; if (left > 0) next(); else fn(); };
  const next = () => { off = after(Math.min(left, 500), look); };
  next();
  return () => off();
}
/** " since 14:32", " since yesterday 14:32", or nothing when it was never there. */
export const since = ({ seen }, now) => (seen > 0 ? ` since ${inside(when(seen, { now })).replace(/^today\s/, '')}` : '');
export const stateOf = (one, now) => (one.here ? (one.version ? 'Online' : 'With SSH') : !one.version && wrong(one) ? 'Not connected' : `Offline${since(one, now)}`);
export const mayOf = (one) => (one.use === false ? 'Beeko does not use it' : one.may === 'change' ? 'Can change things after your yes' : 'Only looks');
/** The sentence for a machine that does not answer. One without a Beeko of its own is only asked when there is something to do, and keeps no line. */
export const offLine = (one, now) => (one.version ? `${one.name} is off or not connected${since(one, now)}. Beeko tries again by itself when it is back.` : `${one.name} did not answer when Beeko last tried. It tries again with your next question about it.`);
/** What the hub says is wrong, without what the page says itself in the time of the phone. */
export const wrong = ({ problem = '' }) => (/^off or\b/i.test(problem) ? '' : problem);
/** What the person has to look at, or ''. no: why that machine takes no yes of this phone. knows: whether it has the keys of it. */
export const needs = (one) => (wrong(one) && serverSays(wrong(one))) || (one.no ? 'It takes no yes from this phone.' : one.knows === false ? 'It does not know this phone yet.' : '');
/**
 * Which ones there are: { own, others }. The server itself may stand first, with its own name. Any other machine that calls itself so
 * stays among the others, so that none can hide behind the name of the server. Pure.
 */
export function sorted(machines, server) {
  const own = machines[0] && machines[0].name === server ? machines[0] : null;
  return { own, others: own ? machines.slice(1) : machines };
}
/** The rows of the group "Machines". open: what a tap opens. The two names with a space in them cannot be the id of a machine. Pure. */
export function machinesOf(machines, server, now) {
  const { own, others } = sorted(machines, server);
  return [
    { id: 'this server', title: server || 'Your server', text: 'This server', may: '', needs: own && wrong(own) ? serverSays(wrong(own)) : '', open: own && typeof own.speed === 'boolean' ? { id: own.id } : null },
    ...others.map((one) => ({ id: one.id, title: one.name, text: stateOf(one, now), may: mayOf(one), needs: needs(one), open: { id: one.id } })),
    { id: 'one more', icon: 'plus', title: 'Add a machine', text: 'Another computer or server', may: '', needs: '', open: {} },
  ];
}

const waits = ({ tools = [] }) => tools.some(({ name, state }) => name === 'certificate' && (state === 'new' || state === 'changed'));
/** The rows of the group "Services at home". Pure. */
export function servicesOf(connections) {
  const mine = connections.filter(({ kind }) => kind === 'home');
  return [
    ...mine.map((one) => ({ id: one.id, title: one.name, text: one.through ? `${one.text}, through ${one.through}` : one.text === one.name ? 'Connected' : one.text, needs: (one.through && one.problem ? serverSays(one.problem) : one.problem) || (waits(one) ? 'Its certificate waits for your yes.' : ''), open: { id: one.id } })),
    { id: 'one more', title: 'Add a service at home', text: 'Proxmox, Portainer, Pi-hole, AdGuard Home, Uptime Kuma and others', needs: '', open: {} },
  ];
}
/** The rows of the page "Add a service at home": what is not connected yet, and any other by its address. Pure. */
export const homesOf = (connections) => [
  ...HOME.filter(({ name }) => !connections.some((one) => one.kind === 'home' && one.name === name)).map(({ id, name, text }) => ({ id, title: name, text, open: { known: id } })),
  { id: 'one more', title: 'Another service at home', text: 'By its address, when it has an API', open: { other: true } },
];

/** The page with the services at home that can be added. */
export async function atHome(app) {
  const { services } = await import('../machine.js');
  if (!app.places.has('homes')) app.open('homes', services(app), { kind: 'push' });
}
/** Opens one page of ../machine.js: 'machine' for one that is there or a new one, 'service' for a service at home. */
export async function open(app, page, what) {
  if (page === 'service' && !Object.keys(what).length) return atHome(app);
  const make = (await import('../machine.js'))[page];
  if (app.places.has('machine')) return; // A second tap, while the page was on its way.
  app.open('machine', make(app, what), { kind: 'push' });
}

/** @returns {Node[]} the groups with their rows. An empty list hides it. place.keep(off) ends what watches. */
export function rows(app, place) {
  const { hub } = app;
  /** A group that follows a list. sign: for the rows that bring none. What is not connected yet has a plus. */
  function follow(title, note, page, sign, size) {
    const whole = group({ title, note }), box = whole.querySelector('.rows'), wait = pending(size);
    const lines = list({ box, make(first) {
      let now = first;
      const line = row({ icon: now.icon ?? (now.open && !now.open.id ? 'plus' : sign), title: now.title, text: ' ', ...(now.open && { onclick: () => now.open && open(app, page, now.open), more: true }) }), [name, small] = line.querySelectorAll('b, small'), may = under(line), problem = under(line), mine = living(line);
      problem.classList.add('needs');
      mine.update = (next) => {
        now = next;
        name.textContent = now.title; small.textContent = now.text;
        may.textContent = now.may ?? ''; may.hidden = !now.may; problem.textContent = now.needs; problem.hidden = !now.needs;
      };
      mine.update(first);
      return mine;
    }, key: ({ id, open: way }) => `${id}${way ? '' : ' still'}` });
    const late = el('p.soft', {}, `This has not arrived yet. It comes by itself when ${app.called()} answers.`);
    box.replaceWith(wait);
    place.keep(lines.end, limit(SOON, () => { if (!wait.isConnected) return; wait.replaceWith(late); }));
    return { whole, show(all) { for (const one of [wait, late]) one.replaceWith(box); lines.show(all); } };
  }
  const where = el('span', {});
  const machines = follow('Machines', 'Every question to you names the machine it is about.', 'machine', 'server', 3), services = follow('Services at home', where, 'service', 'network', 4);
  place.keep(
    hub.follow(({ link }) => link, (link) => { if (link === 'online') hub.tell({ type: 'getMachines' }); }),
    hub.follow(({ last }) => last.machines?.machines, (all) => all && machines.show(machinesOf(all, hub.state.hubName))),
    hub.follow(({ last }) => last.connections?.connections, (all) => { if (all) services.show(servicesOf(all)); where.textContent = `Their tokens stay on ${app.called()}${all?.some(({ through }) => through) ? ' or on the machine that reaches them' : ''}. The AI service never gets them.`; }),
  );
  return hub.state.abilities.includes('connect') ? [machines.whole, services.whole] : [machines.whole]; // The list of connections belongs to that ability, and asks for itself.
}
