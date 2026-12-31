// Services in the home that another machine reaches, because this server stands somewhere else. The token lies on that machine and never here, and that machine decides what needs a yes: see arm.js.
import { isId } from '../../../shared/checks.js';
import { randomId } from '../../../shared/protocol.js';
import { readYes } from '../../../shared/yes.js';
import { PlainError } from '../checks.js';
import { labelOf, nameOf } from './joined.js';

const no = (text) => { throw new PlainError(text); };
const line = (text, most) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, most);
const TRY_MS = 60_000;

/** What a machine says about its services. It may be a lie, so only what is known here counts. undefined: its Beeko is too old for that. */
export const servicesFrom = (list) => (Array.isArray(list) ? list.slice(0, 20).filter((one) => isId(one?.id) && line(one.name, 60)).map(({ id, name, type, text, problem, certificate: paper }) => ({
  id, name: line(name, 60), text: line(text, 200), ...(/^[a-z-]{1,20}$/.test(type) && { type }), ...(problem && { problem: line(problem, 300) }),
  ...(paper && { certificate: { text: line(paper.text, 120), state: ['new', 'changed'].includes(paper.state) ? paper.state : 'ok', ...(paper.was && { was: line(paper.was, 120) }) } }),
})) : undefined);

/** All of them, each with the machine that reaches it. @param {import('../server.js').Parts} parts */
export const farServices = ({ machines }) => (machines?.all() ?? []).filter(({ use, services }) => use && services).flatMap((machine) => machine.services.map((one) => ({ ...one, machine })));
/** For the list on the phones. */
export const farShown = (parts) => farServices(parts).map(({ id, name, text, problem, certificate, machine }) => ({
  id, kind: 'home', name, text, through: nameOf(machine), may: 'send', ...(problem && { problem }), ...(certificate && { tools: [{ name: 'certificate', title: 'Certificate', ...certificate, reads: true, on: true }] }),
}));

/** Connects one there, gives it a new token, agrees to its certificate, or takes it away. Taking away needs no yes there. Everything else needs the signature of a phone that this machine knows.
 *  @param {import('../server.js').Parts} parts @param {any} wanted setConnection @param {any} phone @param {string[]} taken the names that are in use here */
export async function setFar(parts, wanted, phone, taken) {
  const { machines, store, allow, clock } = parts, old = wanted.id && farServices(parts).find(({ id }) => id === wanted.id), one = old?.machine ?? machines.find(wanted.machine);
  if (!one?.use || !one.key) no('That machine is no longer there.');
  const name = nameOf(one);
  if (!one.services) no(`${name} has an older Beeko that cannot do this yet. Update it there.`);
  const ask = (question, ms) => machines.ask(one.id, { step: 'service', ...question }, { ms }).catch(() => no(machines.isHere(one.id) ? `${name} did not answer. Look here again in a moment.` : `${name} is offline. Nothing was changed there.`));
  if (wanted.remove) { await ask({ remove: old.id }); return parts.told(`disconnected ${old.name} from ${name}`, phone); }
  const agreed = wanted.accept && old?.certificate?.text;
  if (wanted.accept && (!agreed || phone.looked?.get(old.id) !== agreed)) no('The certificate changed just now, or your phone was away. Look at it again.');
  const known = wanted.tested && !wanted.app ? wanted.name : wanted.app, free = known && taken.some((other) => other.toLowerCase() === known.toLowerCase()) ? `${known} at ${name}`.slice(0, 40) : wanted.app;
  const { tested, address, user, password } = wanted;
  const said = await ask({ now: clock.now(), wanted: { tested, address, user, password, app: free, ...(old && { id: old.id }), ...(agreed && { accept: agreed }) } });
  if (said.error) no(line(said.error, 600));
  const yes = readYes(said.text);
  if (!yes || yes.hub !== store.id() || yes.machine !== labelOf(one) || yes.tool !== 'service') no(`${name} answered something that Beeko does not understand. Update Beeko there and on this server.`);
  let proof, signer;
  const rule = {
    level: 'signed', sign: { id: yes.id, text: said.text, by: 'tap' }, card: { about: 'connection', title: yes.title, exact: yes.exact, machine: yes.machine },
    fit: (shown, by) => machines.trust.fit(machines.find(one.id) ?? one, by, shown, true),
    prove(by, given) { const error = machines.trust.approves(machines.find(one.id) ?? one, by, { text: said.text, by: 'tap', strict: true }, given); if (!error) [proof, signer] = [given, by]; return error; },
  };
  const run = { id: 'machines', own: true, message: { id: randomId() }, seen: new Set(), seenBefore: new Set(), outside: false, roomOutside: false, said: [], request: [] };
  const { ok, why } = await allow.check({ name: 'service', rule: () => rule }, {}, { ...parts, run, signal: AbortSignal.timeout(Math.max(1000, yes.until - clock.now())), waiting() {} });
  if (!ok) no(why === 'You said no' ? 'You said no, so nothing was changed.' : 'Nothing was changed, because nobody said yes to the card.');
  const done = await ask({ yes: { id: String(said.id), proof } }, TRY_MS);
  if (done.error || done.ok !== true) no(line(done.error, 600) || `${name} did not take that.`);
  parts.told(agreed ? `agreed to the certificate of ${old.name} on ${name}` : `connected ${line(done.name, 60)} through ${name}`, signer);
}
