// What the tools of mail, calendar and services share.
import { createHash } from 'node:crypto';
import { PlainError } from '../checks.js';

export const no = (text) => { throw new PlainError(text); };
/** Whether an error says that nobody is there, and not that the question was wrong. */
export const isAway = (error) => error.status >= 500 || error.status === 429 || error.why !== undefined || error.name === 'TimeoutError';
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const when = (date, zone, whole) => date.toLocaleString('sv-SE', { timeZone: zone, ...(whole ? { dateStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' }) });
export const zoneOf = (here) => here.store.options().zone || 'UTC';
export const works = (kind, may) => (parts) => Boolean(parts.connections?.has(kind, may)); // "npm run prompt" builds the list without a server.
/** Whether the person knows this address: written to before, or in the contacts. names: what it is called in the contacts and on the mails that they wrote. What a mail calls its sender does not count. */
export const knows = (here, line) => {
  const cards = async (address) => { if (!here.connections.has('calendar')) return []; const { line: dav } = await here.connections.first('calendar'); return (await dav.contacts(address).catch(() => [])).filter((one) => one.mails.includes(address.toLowerCase())); };
  return {
    before: async (address) => await line.wroteTo(address) || (await cards(address)).length > 0,
    names: async (address) => [...(await cards(address)).flatMap(({ name, nick }) => [name, nick]), ...await line.namesOf?.(address).catch(() => []) ?? []].filter(Boolean),
  };
};
