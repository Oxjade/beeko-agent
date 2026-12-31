// Cuts an answer into sentences for the voice, while the answer is still being written. Marks go, blocks of code and tables stay in the
// chat. What is left is still written for the eye: forScreen() in say.js shows it, forEar() says it.

import { clipOf, LINES } from '../../shared/lines.js';
import { MAX } from '../../shared/protocol.js';

export const LINK = LINES.link, CODE = LINES.code, COMMAND = LINES.command, TABLE = LINES.table, REST = LINES.rest;
export const notices = [LINK, CODE, COMMAND, TABLE, REST];
/** What the voice says of a message. The brief of the morning is a card with many lines, and has one sentence for the ear. */
export const heard = ({ text, brief }) => brief?.spoken || text;
const LONG = 200, FIRST = 90; // Longer sentences are cut at a comma. The very first one sooner, because the person waits for it.
const ITEMS = 5; // Nobody remembers more of a list by ear.
const NOT_THE_END = /(^|[\s("“])(mr|mrs|ms|dr|st|prof|vs|e\.g|i\.e|approx|fig|nr|z\. ?b|d\. ?h|ca|bzw|usw|inkl|ggf|evtl|p\. ?ej|p\. ?ex|ad es|sra?|dra?|mme?|incl|excl|\p{Lu})$/iu;
/** Words that lean on the next one. A voice that stops after "the", "your" or "on" sounds as if it had been cut off. */
const LEANS = new RegExp(`(^|[\\s("“'’-])(${[
  'the|an?|this|that|these|those|my|your|our|his|her|its|their|to|of|for|from|with|without|in|on|at|by|as|into|onto|over|under|about|after|before|than|via|per|no|not|every|each|some|any|all|one|both|very|more|most|only|even|just|and|or|but|if|when|while|because|which|who|is|are|was|were|be|been|has|have|had|do|does|did|will|would|can|could|should|must|may|might|i|you|we|they|he|she|it|there',
  'der|die|das|den|dem|des|eine?[mnrs]?|mein(e[mnrs]?)?|dein(e[mnrs]?)?|sein(e[mnrs]?)?|ihr(e[mnrs]?)?|diese[mnrs]?|jede[mnrs]?|keine?[mnrs]?|und|oder|aber|weil|dass|wenn|zu|zum|zur|von|vom|mit|ohne|für|auf|im|am|bei|nach|vor|bis|als|wie|nicht|sehr|nur|ist|sind|war|hat|ich|du|er|sie|es|wir',
  'el|la|los|las|una?|unos|unas|del?|al|con|sin|por|para|en|mi|tu|su|que|y|o|pero|si|no|muy|más|es|son|se|lo|le', 'les?|une?|du|des|aux?|avec|sans|pour|sur|dans|par|mon|ma|mes|ton|ta|tes|son|sa|ses|ce|cette|ces|et|ou|mais|ne|pas|très|plus|est|sont|je|il|elle|nous|vous|ils|qui',
].join('|')})$`, 'iu');
export const leans = (words) => LEANS.test(words.slice(-24).trimEnd());
const SHORT = 16;
/** Is the first sentence of an answer over before the next one could be made, as "Done."? Then both are said as one, when the next one is here already. A sentence that came with the app has its own sound. */
export const goTogether = (one, two) => Boolean(two) && one.length <= SHORT && /[.!?…]$/.test(one) && ![one, two].some((text) => clipOf(text, 'beeko'));
const CLOSERS = '"\'”’»)]*_~', ENDS = '.!?…', ENDS_AT_ONCE = '。！？।؟';
const MONTH = /^(jan|feb|mär|mar|apr|mai|may|jun|jul|aug|sep|okt|oct|nov|dez|dec|des)/i; // "am 24. Dezember" goes on.
const SHELL = /^(```|~~~)\s*(sh|bash|shell|zsh|console|terminal|powershell|cmd)\b|^(```|~~~)[^\n]*\n\s*(\$ |sudo |docker |systemctl |apt |git |ssh |curl )/i;
const DIGITS = /(?:\d[.,:_-]?){40,}\d/g, SIGNS = 200, ADDRESS = 2400; // A run of signs without a space: how many digits nobody listens to, how many signs, and how long an address may be.
const NUMBER = '\uE000', LINE = '\uE001'; // They stand for such a run while the sentences are looked for.
const TOGETHER = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/; // Written without spaces, so a long run is an ordinary sentence.
const START = /^[^\S\n]*(?:(?:#{1,6}|>|[-*+•]|\d{1,3}[.)])[^\S\n]+)*(?:\[[ xX]\][^\S\n]+)?/;

/** Puts one sign in place of every run that nobody can say, so that looking for sentences stays quick whatever an answer holds.
 *  back(i) is where that place was in the text that came in. */
function tame(all) {
  const cuts = []; let text = '', from = 0;
  if (all.length > 40) for (const { 0: run, index } of all.matchAll(/[^\s`|]{41,}/g)) {
    const put = (at, length, by) => { text += all.slice(from, at) + by; from = at + length; cuts.push([text.length, from]); };
    if (run.length > SIGNS && !/[\p{L}\p{N}]/u.test(run)) put(index + SIGNS, run.length - SIGNS, ''); // Nothing in it can be said. What it begins with stays, it may be a rule.
    else for (const found of run.matchAll(DIGITS)) put(index + found.index, found[0].length, NUMBER);
    if (run.length > SIGNS && from <= index && !TOGETHER.test(run) && !(run.includes('://') && run.length < ADDRESS)) put(index, run.replace(/[.,;:!?…)\]}'"”’»*_~]+$/, '').length, LINE);
  }
  if (!cuts.length) return { text: all, back: (i) => i };
  text += all.slice(from);
  return { text, back(i) { let [at, was] = [0, 0]; for (const cut of cuts) { if (cut[0] > i) break; [at, was] = cut; } return was + i - at; } };
}

/** What is given to a voice at once. More than this is not said, and the person hears where the rest is. */
export function fit(said, most = MAX.say) {
  if (said.length <= most) return said;
  const room = most - REST.length - 2, part = said.slice(0, room + 1), at = part.lastIndexOf(' ');
  return `${part.slice(0, at > room / 2 ? at : room).replace(/[\s,;:.–—-]+$/, '')}. ${REST}`;
}

/**
 * @param {string} text @param {boolean} [last] nothing more will come, so everything is given
 * @param {{ items?: number, left?: number, begun?: boolean, over?: boolean, all?: boolean, hidden?: boolean }} [so] what the call before gave back as so.
 *   all: the person asked to hear everything, so long lists are read to the end. hidden: a line of --- begins what is only shown (a spoken question)
 * @returns {{ sentences: string[], ends: number[], rest: string, so: object }} rest may still grow. It is always the end of text, so the next call takes rest plus what came since.
 *   ends: how far in text each sentence reaches, so that an interrupted voice can say how far it came
 */
export function toSpeech(all, last = false, so = {}) {
  const sentences = [], ends = [], { text, back } = tame(all);
  let at = 0, { items = 0, left = 0, begun = false, over = false } = so;
  /** The list is over. What was not read of it is not kept secret. */
  const listed = () => { if (left) sentences.push(`${left} more ${left === 1 ? 'is' : 'are'} in the chat.`); items = left = 0; ended(at); };
  const give = (words, to) => { for (const one of words) if (one && !(notices.includes(one) && sentences.includes(one))) sentences.push(one); ended(to); };
  const ended = (to) => { while (ends.length < sentences.length) ends.push(back(to)); };
  while (at < text.length) {
    if (over) { at = text.length; break; }
    if (/\s/.test(text[at])) { at += 1; continue; }
    const line = text.slice(at, (text.indexOf('\n', at) + 1 || text.length + 1) - 1), whole = last || at + line.length < text.length;
    const fresh = at === 0 || text[at - 1] === '\n';
    if (fresh && /^(`{1,2}|~{1,2}|-{1,2}|\*{1,2}|_{1,2})$/.test(line) && !whole) break; // It may become a fence or a rule.
    if (/^(```|~~~)/.test(line)) {
      const close = text.indexOf(`\n${line.slice(0, 3)}`, at + 3);
      if (close < 0 && !last) break;
      const to = close < 0 ? text.length : text.indexOf('\n', close + 1) + 1 || text.length;
      listed(); give([SHELL.test(text.slice(at)) ? COMMAND : CODE], to);
      at = to;
      continue;
    }
    if (fresh && line.startsWith('|')) { if (!whole) break; listed(); at += line.length; give([TABLE], at); continue; }
    if (fresh && /^([-*_])\s*(\1\s*){2,}$/.test(line)) { if (!whole) break; at += line.length; listed(); if (so.hidden && begun) { over = true; give([REST], at); } continue; }
    const mark = fresh ? START.exec(line)[0] : '', from = at + mark.length, end = endOf(text, from, last, begun ? LONG : FIRST);
    if (end < 0) break;
    const item = /[-*+•\d]/.test(mark), inside = !fresh || /^\s/.test(mark); // A second sentence of an item, or a line under it, belongs to it.
    if (item && !inside) items += 1; else if (fresh && !inside) listed();
    if (items > ITEMS && !so.all) { if (item && !inside) left += 1; } else give(spoken(text.slice(from, end), end < text.length && /[^\S\n]/.test(text[end]) && !/[\s.!?…。！？।؟,;:"'”’»)\]*_~]/.test(text[end - 1])), end);
    begun ||= sentences.length > 0;
    at = end;
  }
  if (last) listed();
  return { sentences, ends, rest: last ? '' : all.slice(back(at)), so: { ...so, items, left, begun, over } };
}

/** Where the sentence that starts at from ends, or -1 while that cannot be known yet. */
function endOf(text, from, last, long = LONG) {
  let comma = 0, space = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') return i;
    if (c === '`') {
      const close = text.indexOf('`', i + 1), line = text.indexOf('\n', i);
      if (close > 0 && (line < 0 || close < line)) { i = close; continue; }
      if (close < 0 && line < 0 && !last) return -1;
    }
    if (c === '[') {
      const link = /^\[[^\]\n]*\]\([^)\s]*\)/.exec(text.slice(i, i + 2400));
      if (link) { i += link[0].length - 1; continue; }
      if (!last && /^\[[^\]\n]*(\](\([^)\s]*)?)?$/.test(text.slice(i, i + 2400))) return -1;
    }
    if (/[hw]/i.test(c) && !/\w/.test(text[i - 1] ?? '')) {
      const address = /^(https?:\/\/|www\.)\S*/i.exec(text.slice(i, i + 2400));
      if (address) {
        i += address[0].replace(/[.,;:!?)\]}'"*_]+$/, '').length - 1; // A full stop behind an address belongs to the sentence.
        continue;
      }
    }
    if (ENDS_AT_ONCE.includes(c)) { while (CLOSERS.includes(text[i + 1] ?? ' ')) i += 1; return i + 1; }
    if (ENDS.includes(c)) {
      let end = i + 1;
      while (end < text.length && (ENDS + CLOSERS).includes(text[end])) end += 1;
      const next = /^\s*(?:[*_"“'‘(«¿¡]*)(\S)/.exec(text.slice(end, end + 40)), line = /^[^\S\n]*\n/.test(text.slice(end, end + 40));
      if (line) return end;
      if (!next) return last ? text.length : -1;
      if (c === '.' && /(^|\D)\d{1,2}$/.test(text.slice(Math.max(from, i - 3), i)) && /\p{L}/u.test(next[1])) { // A date or the end? The next word tells.
        const word = /^\s*(\p{L}+)/u.exec(text.slice(end, end + 40));
        if (word && !last && end + word[0].length >= text.length) return -1;
        if (word && MONTH.test(word[1])) { i = end - 1; continue; }
      }
      if (c === '.' && /\d/.test(next[1]) && /(^|\s)(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$/i.test(text.slice(Math.max(from, i - 6), i))) { i = end - 1; continue; }
      if (/\s/.test(text[end]) && !/\p{Ll}/u.test(next[1]) && !(c === '.' && NOT_THE_END.test(text.slice(Math.max(from, i - 12), i)))) return end;
      i = end - 1;
    }
    if (/\s/.test(text[i + 1] ?? '')) { if (/[,;:]/.test(c) && i - from > (long === FIRST ? 24 : 40)) comma = i + 1; space = i + 1; }
    if (i - from >= long && comma) return comma;
    if (i - from >= LONG && space) { // There is no good place, so it is one between two words, if possible not after "the" or "your".
      for (let k = space; k > from + LONG / 2; k--) if (/\s/.test(text[k]) && !leans(text.slice(Math.max(from, k - 24), k))) return k;
      return space;
    }
  }
  return last ? text.length : -1;
}

/** One piece of the answer without the marks of Markdown. Code keeps its `marks`, because it is said in another way than words. open: it was cut between two words, so the sentence goes on. */
function spoken(raw, open = false) {
  let link = false;
  const kept = [], keep = (text) => `\u0001${kept.push(text) - 1}\u0002`;
  const words = raw
    .replace(/`+([^`]*)`+/g, (_, code) => keep(`\`${code.trim()}\``))
    .replace(/(?<![\w*])\*\.(?=[a-z0-9-]+\.)/gi, keep) // *.example.org
    .replace(/(?:[*\d,/-]+ ){4}[*\d,/-]+/g, (all) => (all.includes('*') ? keep(all) : all)) // The five fields of cron.
    .replace(/!\[([^\]]{0,800})\]\([^)\s]*\)/g, '$1')
    .replace(/\[([^\]]{0,800})\]\([^)\s]*\)/g, (_, label) => { if (/^(https?:|www\.)/i.test(label)) return keep(label); link = true; return label; })
    .replace(/<?\b((?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]}'"*_])>?/gi, (_, address) => keep(address))
    .replace(/<\/?[a-z][^<>]{0,60}>/gi, ' ').replace(/\*+|~~+/g, '').replace(/(^|[^\w])_+|_+(?=[^\w]|$)/g, '$1')
    .replace(/(?![✅✔❌✖⚠🔴🟡🟢])[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{200D}\u{1F1E6}-\u{1F1FF}]\uFE0F?/gu, '')
    .replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s+/g, ' ').replace(/ ([,.!?;:])(?![\w:])/g, '$1').trim().replace(/[\s,;:–—-]+([.!?]*)$/, '$1').replace(/^[\s,;:.–—]+(?!\w)/, '')
    .replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i])
    .replace(/(.?)([\uE000\uE001])(?=(.?))/g, (_, before, sign, after, at) => `${before}${/[\p{L}\p{N}]/u.test(before) ? ' ' : ''}${at || before ? 'a' : 'A'} long ${sign === NUMBER ? 'number' : 'line'}${/[\p{L}\p{N}\uE000\uE001]/u.test(after) ? ' ' : ''}`);
  const good = /[\p{L}\p{N}]/u.test(words) ? words : '';
  if ((open || /[,;]\s*$/.test(raw)) && good) return [`${good.replace(/[.!?]+$/, '')},`, link && LINK]; // Cut in the middle, so the voice stays up.
  return [good && (/[.!?…。！？।؟]["'”’»)]*$/.test(good) ? good : `${good}.`), link && LINK];
}
