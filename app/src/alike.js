// Letters and signs that only look like the ones on a keyboard. What they are is decided by where they stand, not by a list of
// alphabets: a Cyrillic word in a Russian name is ordinary, one Cyrillic letter in "paypal" is not.

const ASCII = /^[\0-\x7F]*$/, WORD = /[\p{L}\p{M}\p{N}]+/gu, LETTER = /\p{L}/u, LATIN = /\p{Script=Latin}/u, COMMON = /[\p{Script=Common}\p{Script=Inherited}]/u;
const WRITTEN = /[\p{L}\p{Nd}]/u, PLAIN = /[A-Za-z0-9]/, DIGIT = /\p{Nd}/u, MARK = /\p{M}/u, SIGN = /[\p{P}\p{S}\p{No}\p{Lm}]/u, PICTURE = /\p{Extended_Pictographic}/u;
// Latin letters that languages really use. Others, such as the "a" of phonetics or small capitals, only pretend to be ours.
const OURS = /[\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u0130\u0132-\u0137\u0139-\u0148\u014A-\u017E\u0181\u0186\u0189\u018A\u018F-\u0194\u0198\u0199\u01A0\u01A1\u01AF\u01B0\u01B2-\u01B4\u01CD-\u01DC\u01E6-\u01F5\u01F8-\u021F\u0226-\u0233\u0253-\u0259\u025B\u0263\u0272\u028B\u1E00-\u1EFF]/u;
// Written without spaces, also right beside our letters: Chinese, Japanese, Korean, Thai and its neighbours.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u30FC\u3005\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/u;
const STROKE = /[\u4E00\u4E28\u4E36\u4E3F\u3007\u30CE\u30FC\u3161\u3163\u30FB]/u; // Those among them that pass for a dash, a bar, a dot, a zero or a slash.
// Words made only of these can pass as ours without any letter of ours in them.
const TWINS = /^[АВЕЅІЈКМНОРСТХҮԌԚԜаеіјорсухѕһԁԛԝӏѵΑΒΕΖΗΙΚΜΝΟΡΤΥΧοαικνρυϲϹϳ]+$/u;
const QUOTE = /[\u2018-\u201F\u2032-\u2037\u00AB\u00BB\u2039\u203A\uFF02\uFF07]/u; // They end where nobody expects it, also in a sentence of another language.
const WIDE = /[\uFF01-\uFF5E]/u;
/** Signs that pass for a part of an address or a path in any text. */
const FANCY = /[\u{1D400}-\u{1D7FF}\u2160-\u217F\u01C0-\u01C3\u037E\u0589\u05C3\u2024\u2044\u2215\u2216\u2223\u2236\u29F5\u29F8\u29F9\uA789]/u;

/**
 * The places in a line where something only looks like ours.
 * prose: a sentence, a file name or the text of a file, where dashes and curly quotes are at home. Without it, for commands and addresses,
 * every sign that is not on a keyboard counts, unless it stands among words of another language.
 */
export function alike(line, { prose = false } = {}) {
  const found = new Set();
  if (ASCII.test(line)) return found;
  const words = [...line.matchAll(WORD)].map(({ 0: text, index }) => ({ text, index, ours: LATIN.test(text), others: [...text].filter((char) => LETTER.test(char) && !LATIN.test(char) && !COMMON.test(char)).length }));
  const foreign = words.filter(({ others }) => others), spoken = foreign.some(({ others }) => others > 1); // spoken: there is a real word of another language.
  const mask = words.some(({ ours }) => ours) && foreign.length > 0 && foreign.every(({ text, ours }) => !ours && TWINS.test(text)); // "сору" for "copy".
  const turkish = /[ğĞşŞİ]/.test(line); // There the i without a dot is a letter of its own.
  for (const word of words) {
    const all = [...word.text];
    let at = word.index;
    all.forEach((char, i) => {
      if (!ASCII.test(char) && !MARK.test(char) && odd(char, word, all[i - 1], all[i + 1])) found.add(at);
      at += char.length;
    });
  }
  function odd(char, { ours, others }, before = '', behind = '') {
    if (FANCY.test(char)) return true;
    if (UNSPACED.test(char)) {
      const among = [before, behind].some((next) => UNSPACED.test(next) && !WIDE.test(next));
      return WIDE.test(char) ? !spoken && !among : STROKE.test(char) ? !among : false;
    }
    if (LATIN.test(char)) return !OURS.test(char) && !(prose && (/[ªº]/.test(char) || (char === 'ı' && turkish)));
    if (DIGIT.test(char)) return !spoken || PLAIN.test(before) || PLAIN.test(behind);
    if (COMMON.test(char)) return !prose && !SIGN.test(char); // Signs are looked at below.
    return ours || mask || (others === 1 && !spoken);
  }

  // ---- Signs. Two are at home when the nearest letters on both sides belong to another language ----
  const signs = [], near = new Map();
  let at = 0, last = null;
  for (const char of line) {
    if (WRITTEN.test(char) && !COMMON.test(char) && !found.has(at)) { for (const sign of signs.splice(0)) near.get(sign)[1] = home(char); last = home(char); }
    else if (!ASCII.test(char) && SIGN.test(char) && !found.has(at) && !UNSPACED.test(char)) { near.set(at, [last, null]); signs.push(at); }
    else if (PLAIN.test(char)) { for (const sign of signs.splice(0)) near.get(sign)[1] = false; last = false; }
    at += char.length;
  }
  for (const [place, [before, behind]] of near) {
    const char = String.fromCodePoint(line.codePointAt(place)), among = (before ?? behind) && (behind ?? before);
    if (PICTURE.test(char) && !/[\u2049\u203C\u2795\u2796]/u.test(char)) continue;
    if (FANCY.test(char) || WIDE.test(char) ? !among && !bracket(line, place, char) : !prose && (QUOTE.test(char) || (!among && !bracket(line, place, char)))) found.add(place);
  }
  return found;
}
/** Does this letter belong to another language? */
const home = (char) => !LATIN.test(char) || UNSPACED.test(char);
/** A wide bracket right around words of another language, as in a Japanese file name. */
function bracket(line, place, char) {
  const inside = /\p{Ps}/u.test(char) ? line[place + 1] : /\p{Pe}/u.test(char) ? line[place - 1] : '';
  return Boolean(inside) && UNSPACED.test(inside);
}
