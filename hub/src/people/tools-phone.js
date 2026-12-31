// ask_phone: borrows one thing from a phone, for this one question. There is no card for it here: the phone that lends asks, and it does that each time.
// Only for its calendar the person can allow it there for always, and that does not count once Beeko has read what others wrote.
import { chmod, mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import { randomId } from '../../../shared/protocol.js';
import { listed } from '../checks.js';
import { offer } from '../tools/files.js';
import { cell, contactText, daysFor, eventsText } from './phone-book.js';

/** @typedef {import('./lend.js').Lent} Lent */
const refuse = (text) => ({ level: 'refuse', text }), NOT_AGAIN = 'Do not ask for it again unless the person wants it.';
const THING = { place: 'its place', photo: 'a photo', contact: 'one of its contacts', calendar: 'its calendar' };
/** What the marks of the outside text are called, for the person. */
const SEEN = { photo: 'your photo', contact: 'the notes of a contact', calendar: "your phone's calendar" };
/** What the person said no to in a run. An AI that a page has told to insist gets no second chance. @type {WeakMap<import('../run.js').Run, Set<string>>} */
const refused = new WeakMap();

/** Who has nothing to do with the phone wrote something that Beeko has read. What came from this calendar itself is known to it already. */
function warningOf({ outside, seen, seenBefore }, me) {
  if (!outside) return undefined;
  const others = [...new Set([...seen, ...seenBefore])].filter((name) => name !== SEEN.calendar);
  if (others.length) return `${me} read ${listed(others)} before asking this.`;
  return seen.size ? undefined : `${me} read something that others wrote before asking this.`;
}
const WHY = {
  no: (what) => `Not done. The person said no on their phone. ${NOT_AGAIN}`,
  denied: (what) => `Not done. The settings of the phone do not allow Beeko ${{ place: 'its place', photo: 'the camera', contact: 'the contacts', calendar: 'the calendar' }[what]}. The person can change that there.`,
  none: (what) => `Not done. ${{ place: 'The phone could not find out where it is.', photo: 'The phone has no camera that works.', contact: 'The phone could not open its contacts.', calendar: 'The phone could not open its calendar.' }[what]}`,
  late: () => 'Not done. Nobody answered on the phone for 10 minutes. Tell the person what you still need.',
  away: () => 'Not done. The phone went away before it answered. Tell the person to open the app and to ask again.',
  removed: () => 'Not done. That phone was removed from the list.',
  closed: () => 'Not done. The question was closed, for example because the person sent a new message.',
};
const DONE = { no: 'You said no', denied: 'Not allowed in the settings of your phone', late: 'You did not answer', away: 'Your phone went away', closed: 'Not done' };

/** What the answer has to hold. The phone may be in the wrong hands, and its app may be another one. @param {Lent} lent */
const holds = {
  place: ({ lat, lon }) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180, photo: ({ photo = '' }) => /^\/9j\/[\w+/]+={0,2}$/.test(photo), // A JPEG as base64.
  contact: ({ contact }) => Boolean(contact), calendar: ({ events }) => Boolean(events),
};
/** @type {Record<string, (lent: Lent, question: any, here: import('../tools/index.js').Here) => any>} */
const take = {
  place({ lat, lon, near = 0 }, { exact }) {
    const places = exact ? 5 : 3, around = Math.max(exact ? 1 : 100, Math.round(near)); // Three places behind the point are about 100 m.
    return {
      text: `The phone is at latitude ${lat.toFixed(places)}, longitude ${lon.toFixed(places)}, right to about ${around < 1000 ? `${around} m` : `${Math.round(around / 1000)} km`}.${around > 1500 ? ' That is only a rough place, so do not say how far a street is from it.' : ''} This is private: use it only for what you asked it for.`,
      done: 'Your phone sent its place',
    };
  },
  async photo({ photo }, question, { store, log, settings }) {
    const folder = store.path('outputs');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const file = `${await realpath(folder)}/photo-${randomId(6)}.jpg`;
    await writeFile(file, Buffer.from(photo, 'base64'), { mode: 0o600 });
    await chmod(file, 0o600);
    const { images } = settings();
    return {
      text: `The person took a photo. It is in the chat, and here: ${file}${images ? '' : '\nThe AI model in use cannot see pictures, so you do not know what is on it. Say that when it matters.'}`,
      done: 'You took a photo', files: [offer(log, file, await stat(file))], ...(images && { image: file }), outside: 'a photo of the phone', seen: SEEN.photo,
    };
  },
  contact({ contact }, { name }, { people }) {
    const who = cell(contact.name, 80) || 'Somebody without a name';
    for (const number of contact.numbers ?? []) people.given(`${who}, ${number}`, name); // The person chose it, so a text or a call may go there after a card.
    return { text: `The person chose this contact: ${contactText(contact)}`, done: `You chose ${who}`, ...(contact.notes?.trim() && { outside: 'a contact of the phone, whose notes somebody else may have written', seen: SEEN.contact }) };
  },
  calendar({ events }, { from, to }, { store }) {
    const days = from === to ? `on ${from}` : `from ${from} to ${to}`;
    if (!events.length) return { text: `Nothing is in the calendar of the phone ${days}.`, done: 'Looked at the calendar of your phone' };
    return { text: eventsText(events, store.options().zone), done: `Found ${events.length} in the calendar of your phone`, outside: 'the calendar of the phone, where others can write invitations', seen: SEEN.calendar };
  },
};

/** @type {import('../tools/index.js').ToolBody} */
export const askPhone = {
  name: 'ask_phone', verb: 'waiting', changes: false, seconds: 60,
  title: ({ what }) => `Asking your phone for ${THING[what] ?? 'something'}`,
  rule({ what, why, exact, name, from, to }, { lend, run, store, clock }) {
    const me = store.agentName(), said = cell(why, 200), open = lend.inFront(run), phone = open.find(({ can }) => can?.includes(what));
    if (refused.get(run)?.has(what)) return refuse(`The person already said no to that. ${NOT_AGAIN}`);
    if (!said) return refuse('Say what it is for, with why.');
    if (!open.length) return refuse('No phone is open right now, so nobody can be asked. Tell the person to open the app and to ask again.');
    if (!phone) {
      return refuse({ contact: 'This needs the phone app. Ask for the number or the address in the chat.', calendar: 'This needs the phone app. The browser that is open cannot read the calendar of the phone.' }[what]
        ?? `The app that is open cannot send ${THING[what]}. A browser can do that only over HTTPS. Say that, and ask the person to write it.`);
    }
    const question = {
      what, why: said, ...(what === 'place' && exact && { exact }), ...(what === 'contact' && cell(name, 60) && { name: cell(name, 60) }), ...(what === 'calendar' && daysFor({ from, to }, clock.now(), store.options().zone)),
      ...(run.job && { job: run.job.name }), ...(warningOf(run, me) && { warning: warningOf(run, me) }),
    };
    return { level: 'free', found: { phone, question } };
  },
  async run(args, here) {
    const { rule: { found: { phone, question } }, lend, run } = here, { what } = question;
    /** @type {Lent} */
    const lent = await lend.ask(phone, question, here);
    here.signal.throwIfAborted();
    if (lent.ok && !holds[what](lent)) return { ok: false, text: 'Not done. The phone sent something that cannot be read.', done: 'Your phone sent something that cannot be read' };
    if (lent.ok) return { ok: true, ...await take[what](lent, question, here) };
    if (['no', 'late'].includes(lent.why)) { run.declines++; refused.set(run, (refused.get(run) ?? new Set()).add(what)); }
    const why = Object.hasOwn(WHY, lent.why ?? '') ? lent.why : 'none';
    return { ok: false, text: WHY[why](what), done: DONE[why] ?? `Did not work: ${askPhone.title(question)}` };
  },
};
