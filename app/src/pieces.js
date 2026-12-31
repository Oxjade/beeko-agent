// How much of an answer is asked from the server at once. A piece comes only when all of it is made, so it has to be ready before the sound
// that is there runs out. Little sound waiting: a short piece in 5 rounds. Much: a longer one in 8. The server tells by its speed what "short" is.
import { lettersIn, wide, work } from '../../shared/voices.js';
import { leans } from './aloud.js';

export const MOST = 120, LEAST = 28;             // Letters of spoken text. More than MOST is rarely in work, so an interruption leaves little behind.
export const WHOLE = 60;                         // A sentence up to here is never cut: every cut is heard, and a small silence between two sentences is not.
const FIRST = 45, LONG = 100;                    // The first piece, because the person waits for it. And so far a good place may be before a sentence is cut at a worse one.
const SPARE = 0.25, RICH = 3;                    // Seconds that stay in hand. With so much waiting there is time for 8 rounds.
const SLOW = 1.25, WAIT = 3.2;                   // A server this much slower than the measured one begins with as much as it can make in so many seconds, or silences follow inside the first sentence.

/** Learns how quick this server is, as a factor on what was measured, see work() in voices.js. One slow piece counts at once, quick ones count slowly. */
export class Pace {
  #k = 1;
  /** sound: seconds that came. took: seconds from asking to the first part of it. */
  learn(sound, quick, took) { const k = took / work(sound, quick); this.#k = Math.min(4, Math.max(0.3, k > this.#k ? (k + this.#k) / 2 : this.#k * 0.8 + k * 0.2)); }
  get factor() { return this.#k; }
  /** The first piece of an answer. how: { lang, speed } of the sentence. */
  first(how) { return { quick: true, most: Math.max(Math.round(FIRST / wide(how?.lang)), this.#k > SLOW ? lettersIn(WAIT / this.#k, true, how) : 0) }; }
  /** ahead: seconds of sound and pause that still play. @returns {{ most: number, quick: boolean }} */
  next(ahead, how) {
    const quick = ahead < RICH, times = wide(how?.lang);
    return { quick, most: Math.round(Math.min(MOST / times, Math.max(LEAST / times, lettersIn((ahead - SPARE) / this.#k, quick, how)))) };
  }
}

const COMMA = /[,;:](?=\s)|[、，；：]/g;
const TURN = /\s(?=(?:and|or|but|because|which|und|oder|aber|weil|y|o|pero|porque|et|ou|mais|parce que)\s)/giu;
const PLACE = /\s(?=(?:in|on|at|for|from|with|without|after|before|until|since|between|during|through|into|im|am|auf|für|von|mit|ohne|nach|vor|bis|seit|zwischen|während|durch|en|para|desde|con|sin|después|antes|hasta|entre|durante|por|dans|sur|pour|depuis|avec|sans|après|avant|pendant)\s)/giu;
/** Cuts one piece off: after a comma, or before a word like "and" or "because". Only when a hundred letters have no such place it is before a word like "after", and at the very last between two
 *  other words. Never inside a word, and never after a word that leans on the next one ("the", "your", "on"). times: how much longer a letter sounds, see wide().
 *  @returns {[string, string]} the piece and what is left */
export function cut(text, most, times = 1) {
  const whole = Math.max(most, WHOLE / times), long = LONG / times; if (text.length <= whole) return [text, ''];
  const good = (rule, more = 0) => [...text.matchAll(rule)].map((found) => found.index + more).filter((i) => i >= 24 / times && i <= long && text.length - i >= 12 / times && !leans(text.slice(0, i)));
  const near = (places, to = most) => places.findLast((i) => i <= to), next = (places) => near(places, whole) ?? places[0], commas = good(COMMA, 1), turns = good(TURN);
  const at = near(commas) ?? near(turns) ?? [...commas, ...turns].sort((a, b) => a - b)[0] ?? (text.length > long ? next(good(PLACE)) ?? next(good(/\s/g)) : undefined);
  if (!at) return [text, ''];
  const piece = text.slice(0, at).trim();
  return [/[、，；：]$/.test(piece) ? piece : `${piece.replace(/[,;:]$/, '')},`, text.slice(at).trim()];
}
