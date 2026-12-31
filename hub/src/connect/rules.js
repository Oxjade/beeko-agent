// What may leave in the name of the person.
import { plural } from '../allow.js';
import { brief, listed } from '../checks.js';
import { JOINED } from '../lists.js';
import { addressesIn } from './letter.js';

const addressesOf = (text) => new Set(addressesIn(text.replaceAll("'", ' ')).map((one) => one.replace(/[.!?]+$/, '')));
const RUN = 6, DIGITS = 5;
/** What cannot be the same by chance: six words in a row, and every long number, such as a code. */
function pieces(text) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], all = new Set(words.filter((word) => word.length >= DIGITS && /^\d+$/.test(word)));
  for (let i = RUN; i <= words.length; i++) all.add(words.slice(i - RUN, i).join(' '));
  return all;
}
/** What the AI got from outside in this chat: what it read, and what came in by itself, such as a mail in a message of the rounds. Each part of such a message stands alone, because its words are from somebody else.
 *  @returns {{ json: { seen: string[], text: string } }[]} */
const outsideIn = ({ run, log }) => (log?.rows(run.room) ?? []).flatMap((row) => {
  const { kind, outside, json } = row;
  if (kind === 'beeko') return outside ? json.sources?.map(({ name, text }) => ({ json: { seen: [name], text } })) ?? [] : [];
  return json.seen?.length && (kind === 'result' || outside) ? [row] : [];
});
const theirsIn = (about) => ({ json }) => [about].flat().some((one) => json.seen.includes(one));
/** The names of other things the AI read in this chat and now writes to somebody. A mail can ask to be told what stands in the next one. @param {string|string[]} about what may be repeated, because they wrote it */
export function repeated(text, about, here) {
  const { run } = here, mine = pieces(text), rows = outsideIn(here), isTheirs = theirsIn(about);
  if (!rows.length || !mine.size) return [];
  for (const known of [run.said.join('\n'), ...rows.filter(isTheirs).map(({ json }) => json.text)]) for (const piece of pieces(known)) mine.delete(piece);
  return [...new Set(rows.filter((row) => !isTheirs(row) && mine.size && !mine.isDisjointFrom(pieces(row.json.text))).flatMap(({ json }) => json.seen))];
}

const pagesIn = (text) => [...text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"'()[\]]+/gi)].map(([link]) => link.toLowerCase().replace(/^https?:\/\//, '').replace(/[.,;:!?/]+$/, ''));
const namesIn = (text) => new Set([...addressesOf(text), ...pagesIn(text)]), hostOf = (name) => name.split(/[/?#]/)[0];
/** Says which addresses and pages in a text come only from something that was read. A mail can ask to be passed on, or to be put into the calendar, with a page of its own in it.
 *  @param {{ known?: string, about?: string|string[] }} [may] known: a text that may name them. about: what may name them, because its words only go back to where they came from */
export function borrowed(text, here, { known = '', about } = {}) {
  const mine = namesIn(text), rows = outsideIn(here), sources = new Set();
  for (const words of [here.run.said.join('\n'), known, ...rows.filter(theirsIn(about)).map(({ json }) => json.text)]) for (const name of namesIn(words)) mine.delete(name);
  const found = [...mine].filter((name) => rows.filter(({ json }) => json.text.toLowerCase().includes(hostOf(name))).map(({ json }) => json.seen.forEach((one) => sources.add(one))).length);
  return found.length > 0 && `It names ${listed(found.map(brief))}. You did not write that, it comes from ${listed([...sources])}.`;
}
/** Those of the known receivers that nobody asked for: the person named neither the address nor the name, and they did not write what was read. Whatever came from outside can be the reason, also a file or an entry in the calendar. */
async function unasked(everyone, answerTo, typed, { names }, here) {
  const read = outsideIn(here).flatMap(({ json }) => json.seen), wrote = new Set(read.map((name) => /^(?:a mail|an invitation) from (\S+)$/.exec(name)?.[1].toLowerCase()));
  if (!read.length && !answerTo) return [];
  const flat = (text) => text.normalize('NFC').toLowerCase(), wordsOf = (text) => text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [], said = flat(here.run.said.join('\n')), words = new Set(wordsOf(said)); // \p{M}: without its signs a Thai name would fall into single letters.
  const isNamed = (name) => { const all = wordsOf(flat(name)); return all.some((word) => ((word.length > 2 || all.length === 1) && words.has(word)) || (JOINED.test(word) && said.includes(word))); };
  const rest = everyone.filter(([key]) => !typed.has(key) && key !== answerTo.toLowerCase() && (answerTo || !wrote.has(key)) && !isNamed(key.split('@')[0])), out = [];
  for (const [key, one] of rest) if (!(await names?.(key) ?? []).some(isNamed)) out.push(one); // "Tell Mum" is as good as her address.
  return out;
}

/** For mail_write with send, and calendar_change with people. Always serious, never "Always allow". An address that only outside text knows is refused, whatever the model says:
 *  a mail that asks to forward things can name a receiver, but only the person can make one.
 *  @param {{ kind: 'mail'|'invitation', from: string, to: string[], cc?: string[], title: string, text: string, files?: { name: string, hash: string, warning?: string }[], answerTo?: string, wants?: string, forged?: boolean, known?: string }} what
 *   answerTo: who wrote the mail that this answers. forged: its sender did not pass the check of the mail service. known: what stands in the event already. wants: where that mail wants its answers, when it is another address
 *  @param {{ before: (address: string) => Promise<boolean>, names?: (address: string) => Promise<string[]> }} known   before: the person wrote to them earlier, or they are a contact. names: what the person calls them
 *  @param {Here} here @returns {Promise<Rule>} */
export async function sendRule({ kind, from, to, cc = [], title, text, files = [], answerTo = '', wants = '', forged = false, known: old = '' }, known, here) {
  const { job, outside, roomOutside, said } = here.run, everyone = [...new Map([...to, ...cc].map((one) => [one.toLowerCase(), one])).entries()], me = here.store.agentName();
  if (job) return { level: 'refuse', text: 'Not sent. A scheduled run writes drafts, and the person sends them.' };
  if (!everyone.length || everyone.length > 20) return { level: 'refuse', text: 'Not sent. One mail goes to 1 to 20 people.' };
  const odd = everyone.find(([, one]) => !/^[^\s\p{C}@<>",;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/iu.test(one));
  if (odd) return { level: 'refuse', text: `Not sent. ${brief(odd[1])} is not a mail address.` };
  const typed = addressesOf(said.join('\n')), fresh = [], isMet = (key) => key === answerTo.toLowerCase() || key === wants.toLowerCase();
  for (const [key, one] of everyone) if (key !== from.toLowerCase() && !await known.before(one)) fresh.push([key, one]);
  if (outside || roomOutside) {
    const untyped = fresh.filter(([key]) => !typed.has(key)), stranger = untyped.filter(([key]) => !isMet(key)).map(([, one]) => one);
    if (stranger.length) return { level: 'refuse', text: `Not sent, and the person was not asked. They never wrote to ${listed(stranger)}, and in this chat only something you read names that address. No card can allow this. Tell them. If they want it, they can write the address in the chat themselves.` };
    if (untyped.length && files.length) return { level: 'refuse', text: `Not sent, and the person was not asked. Files do not go to ${listed(untyped.map(([, one]) => one))}, because the person never wrote there before. If they want it, they can write the address in the chat themselves.` };
  }
  const met = everyone.filter(([key]) => key !== from.toLowerCase() && key !== wants.toLowerCase() && !fresh.some(([one]) => one === key)), unnamed = await unasked(met, answerTo, typed, known, here), isBack = answerTo && everyone.every(([key]) => key === answerTo.toLowerCase());
  const attached = files.map(({ name }) => name), other = fresh.length ? repeated(`${title}\n${text}`, `a mail from ${answerTo.toLowerCase()}`, here) : [];
  return {
    level: 'serious', same: JSON.stringify([from, to, cc, title, text, files.map(({ hash: mark }) => mark)]), ...(unnamed.length && { unnamed: true }),
    card: {
      about: kind === 'mail' ? 'mail' : 'calendar', title: kind === 'mail' ? `Send this mail to ${everyone.length > 1 ? `${everyone.length} people` : everyone[0][1]}?` : `Invite ${everyone.length > 1 ? `${everyone.length} people` : everyone[0][1]}?`,
      exact: [`To: ${to.join(', ')}`, cc.length && `Copy to: ${cc.join(', ')}`, `Subject: ${title}`, attached.length && `Files: ${attached.join(', ')}`, '', text].filter((part) => part !== false && part !== 0).join('\n'),
      detail: `It goes out from ${from} and cannot be taken back.`,
      warning: plural([
        fresh.length && `You have not written to ${listed(fresh.map(([, one]) => one), 20)} before.`, wants && everyone.some(([key]) => key === wants.toLowerCase()) && `The mail from ${answerTo} wants its answer at another address, ${wants}.`,
        forged && `The mail service could not confirm that the mail you answer is really from ${answerTo}.`, unnamed.length && `You did not name ${listed(unnamed, 20)}.`, borrowed(`${title}\n${text}`, here, { known: [old, from, ...everyone.map(([key]) => key)].join('\n'), ...(isBack && { about: `a mail from ${answerTo.toLowerCase()}` }) }),
        other.length && `It repeats words from ${listed(other)}.`, attached.length && `${me} attaches ${listed(attached.map(brief))}.`, ...files.map(({ warning }) => warning),
      ]) || undefined,
    },
  };
}
