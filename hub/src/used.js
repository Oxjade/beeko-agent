// Which saved facts come up in a reply: those whose own words stand in what Beeko wrote or did. Nobody can see whether the AI leaned on them, so the app says no more than that.
import { JOINED } from './lists.js';
import { fold } from './memory.js';

const FILLERS = new Set(`the and for are was were his her has had have not but you your who how what when where which why all any can our out its one two per via with that this these those from they them
  their there then than will would should could about into only also very some been does doing always never often prefer prefers like likes lives live every
  que los las una uno por con para pero como muy mas dos nos sua seu uma com mais der die das und ein eine einem einer mit von den dem ist sind nicht auf wohnt lebt les des est une pour avec dans pas sur`.split(/\s+/));
const DAYS = /^(mon|tues|wednes|thurs|fri|satur|sun)days?$|^(january|february|march|april|may|june|july|august|september|october|november|december)$/;
/** A place on the disk, the name of a file or an address. Two texts do not hold the same one by chance. */
const placesIn = (text) => (text.match(/[^\s"'“”‘’`(),;<>]+/g) ?? []).map((word) => word.replace(/^~?\/|[/.:!?]+$/g, '')).filter((word) => /[^/.]\.[a-z][a-z0-9]{1,4}$/i.test(word) || (word.length > 7 && /\p{L}[^/]*\/[^/]*\p{L}/u.test(word))).map(fold); // Not "and/or", and no date.
const splitter = new Intl.Segmenter('en', { granularity: 'word' });

/** The words that carry the meaning, each once. name: it is written with a capital inside the sentence. */
function mainWords(text) {
  const found = new Map();
  for (const { segment, index, isWordLike } of splitter.segment(text)) {
    const word = fold(segment);
    if (!isWordLike || found.has(word) || FILLERS.has(word) || (word.length < 3 && !/\d/.test(word) && !JOINED.test(word))) continue;
    found.set(word, index > 0 && /^\p{Lu}/u.test(segment) && !DAYS.test(word));
  }
  return found;
}
/** "hates" is also "hate". */
const alike = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a)));
const holds = (words, word) => words.has(word) || [...words.keys()].some((other) => alike(word, other));

/** Whether a fact comes up in a text. What the person said themselves proves nothing, so only the other words of the fact count.
 *  A fact that was found for this message may be told by one name, or by half of its words. The facts about the person stand in front of the AI all the time,
 *  and one word that they share with an answer says nothing: "Works at Google" and Google Photos, or any noun in German. Of those most words must be there.
 *  @param {{ text: string, close?: boolean }} fact close: it was found for this message
 *  @param {string} text what Beeko wrote @param {string} asked what the person wrote */
export function leansOn({ text: fact, close }, text, asked) {
  const own = placesIn(fact).filter((place) => !fold(asked).includes(place));
  if (own.some((place) => placesIn(text).some((other) => `/${other}/`.includes(`/${place}/`)))) return true;
  const [said, written] = [mainWords(asked), mainWords(text)];
  const fresh = [...mainWords(fact)].filter(([word]) => !holds(said, word));
  const found = fresh.filter(([word]) => holds(written, word) && !/^\d{1,2}$/.test(word)); // A small number stands in many texts.
  if (!found.length) return false;
  return close ? found.some(([, name]) => name) || found.length * 2 >= fresh.length : found.length * 2 > fresh.length;
}
