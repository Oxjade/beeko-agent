// Saving somebody in the contacts. It only adds: what stands there stays, and somebody is changed or removed in the person's own contacts app.
import { brief, listed, quoted } from '../checks.js';
import { hash, no, works } from './common.js';
import { everywhere, idFor, seenAs, using } from './tools-calendar.js';

/** @typedef {import('../tools/index.js').ToolBody} ToolBody */
const MOST = 5, MAIL = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]+$/, PHONE = /^\+?[\d\s()./-]{3,30}$/;
const tidy = (text) => text.replace(/[\s\p{C}]+/gu, ' ').trim(), digits = (text) => text.replace(/\D/g, ''), refuse = (text) => ({ level: 'refuse', text });
const row = (name, all) => all.length > 0 && `${name}: ${all.join(', ')}`;

/** @type {ToolBody} */
export const contactsAdd = {
  name: 'contacts_add', verb: 'writing', changes: true, seconds: 60, where: 'web', works: works('calendar', 'draft'),
  title: ({ name, id }) => `Saving ${quoted(tidy(name ?? seenAs(id)?.title ?? 'somebody'))} in the contacts`,
  about: ({ id, name }) => seenAs(id)?.address ?? name,
  async rule({ id, name = '', work = '', mails = [], phones = [] }, here) {
    const { connections, signal, run } = here, wanted = { name: tidy(name), work: tidy(work), mails: [...new Set(mails.map((one) => tidy(one).toLowerCase()))], phones: [...new Set(phones.map(tidy))] };
    if (run.job) return refuse('Not saved. A scheduled run saves nobody in the contacts. Tell the person what you found.');
    for (const one of wanted.mails) if (!MAIL.test(one)) no(`Not saved. ${quoted(one)} is not a mail address.`);
    for (const one of wanted.phones) if (!PHONE.test(one) || digits(one).length < 3) no(`Not saved. ${quoted(one)} is not a phone number.`);
    if (wanted.mails.length + wanted.phones.length > MOST || wanted.name.length > 100 || wanted.work.length > 100) no(`Not saved. ${MOST} addresses and numbers at once are the most, and a name has up to 100 characters.`);
    if (!wanted.mails.length && !wanted.phones.length) no('Not saved. Say a mail address or a phone number.');
    const seen = id && (seenAs(id) ?? no('Look with contacts_find first and take the id from there.')), one = seen ? connections.one(seen.one) : connections.all('calendar').find((item) => !item.problem && item.may !== 'read');
    if (!one || one.may === 'read') return refuse('Not saved. Beeko may only read these contacts. The person can allow it to change something under Connections in the app.');
    if (!seen && !wanted.name) no('Not saved. Say the name.');
    return using(connections, one, async (line) => {
      const old = seen && await line.contact(seen.address, signal), fresh = old ? { ...wanted, name: old.name, work: old.work ? '' : wanted.work, mails: wanted.mails.filter((mail) => !old.mails.includes(mail)), phones: wanted.phones.filter((tel) => !old.phones.some((had) => digits(had) === digits(tel))) } : wanted;
      if (old && !fresh.mails.length && !fresh.phones.length) return { level: 'free', found: { result: { ok: true, known: true, text: 'All of it stands there already. Nothing was changed.', done: 'It was there already' } } };
      if (!old && !(await line.places(signal)).books[0]) no('There is no address book at this connection.');
      // Somebody with the same name: the person may have meant them. And who stands in the contacts counts as known, so an address that only a mail named must not come in unseen.
      const twins = old ? [] : (await everywhere(connections, (other) => other.contacts(fresh.name, signal), 8000).catch(() => ({ found: [] }))).found.filter((person) => person.name.toLowerCase() === fresh.name.toLowerCase());
      const said = run.said.join('\n').toLowerCase(), strange = [...fresh.mails.filter((mail) => !said.includes(mail)), ...fresh.phones.filter((tel) => !digits(said).includes(digits(tel).replace(/^0+/, '')))], read = run.outside || run.roomOutside;
      return {
        level: 'ask', found: { one, line, address: seen?.address, etag: old?.etag, fresh }, same: hash(old?.text ?? '') + JSON.stringify([one.id, fresh]),
        card: {
          about: 'contacts', title: old ? `Add this to ${quoted(old.name || 'this person')} in your contacts?` : `Save ${quoted(fresh.name)} in your contacts?`, exact: [row('Mail', fresh.mails), row('Phone', fresh.phones), row('Works at', [fresh.work].filter(Boolean))].filter(Boolean).join('\n'),
          ...(old && { detail: `There now: ${listed([...old.mails, ...old.phones].map(brief), 4) || 'only the name'}. That stays.` }),
          warning: [twins.length && `You already have ${quoted(fresh.name)}${twins[0].mails[0] ?? twins[0].phones[0] ? ` with ${brief(twins[0].mails[0] ?? twins[0].phones[0])}` : ''}.`, read && strange.length && `You did not write ${listed(strange.map(brief))}, it comes from something Beeko read.`].filter(Boolean).join(' ') || undefined,
        },
      };
    });
  },
  async run(args, here) {
    const { result, one, line, address, etag, fresh } = here.rule.found;
    if (result) return result;
    return using(here.connections, one, async () => {
      const at = await line.saveContact(fresh, address, etag, here.signal), there = await line.contact(at, here.signal), whole = [...fresh.mails, ...fresh.phones].every((what) => [...there.mails, ...there.phones].includes(what));
      if (!whole) no('The address book took it, but it does not stand there. Look with contacts_find.');
      return { ok: true, did: [[at, { one: one.id, name: there.name, has: [...fresh.mails, ...fresh.phones] }]], text: `Saved. Now it is: ${[there.name, ...there.mails, ...there.phones].join(' | ')} | id ${idFor({ one: one.id, address: at, etag: there.etag, title: there.name }, 'who')}`, done: `Saved ${quoted(there.name)} in the contacts`, outside: 'the contacts of the person', seen: 'your contacts' };
    });
  },
  async check(address, { one, name, has }, here) {
    const line = await here.connections.line(here.connections.one(one)), there = await line.contact(address, here.signal).catch((error) => (error.status === 404 ? null : Promise.reject(error))), ok = Boolean(there) && has.every((what) => [...there.mails, ...there.phones].includes(what));
    return { ok, text: ok ? `${quoted(name)} is in your contacts` : `${quoted(name)} is not in your contacts like that` };
  },
};
