// Numbers the way people say them: "half past seven", "eight fifteen", "one hundred and fifteen". For the check that a result was really said.
const ONES = Object.fromEntries('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ').map((word, i) => [word, i]));
const TENS = Object.fromEntries('twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((word, i) => [word, (i + 2) * 10]));
const ORDER = { first: 1, second: 2, third: 3, fifth: 5, eighth: 8, ninth: 9, twelfth: 12, twentieth: 20, thirtieth: 30 };
const orderOf = (word) => ORDER[word] ?? (/th$/.test(word) ? ONES[word.slice(0, -2)] : undefined);

/** Small words only, numbers as figures. Times always the same: 7:30, whether it was "seven thirty", "half past seven" or "7.30 pm". halves: keeps "am", "pm" and "ohclock" as words of their own. */
export function plainWords(text, { halves = false } = {}) {
  if (halves) text = text.replace(/\b([ap])\.?\s?m\b\.?|(\d)([ap])m\b/gi, (all, half, digit, other) => ` ${digit ?? ''} ${(half ?? other).toLowerCase()}xm `).replace(/\bo['’]?clock\b/gi, ' ohclock ').replace(/\b(?:in the (?:evening|afternoon)|at night|tonight)\b/gi, ' $& pxm ').replace(/\bin the morning\b/gi, ' $& axm ')
    .replace(/\b(?:at )?noon\b/gi, ' 12:00 pxm ').replace(/\bmidnight\b/gi, ' 12:00 axm ').replace(/(\d)\s*[-\u2013]\s*(?=\d)/g, '$1 to ');
  const words = text.toLowerCase().replace(/(\d)[.:](\d\d)\b/g, '$1:$2').replace(/(\d),(\d{3})\b/g, '$1$2').replace(/([a-z])['’]([a-z])/g, '$1$2').replace(/(\d+)(st|nd|rd|th)\b/g, '$1').replace(/[$€£]\s?(\d+(?::\d\d)?)/g, '$1')
    .replace(/\b([ap])\.?\s?m\b\.?/g, ' ').replace(/o'?clock/g, ' ').split(/[^\p{L}\p{N}:]+/u).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i], isNumber = (w) => w !== undefined && (w in ONES || w in TENS || /^\d+$/.test(w));
    const take = () => { // One number below a hundred, from here.
      const w = words[i];
      if (/^\d+$/.test(w)) return +w;
      if (w in TENS) { const next = words[i + 1]; if (next in ONES && ONES[next] && ONES[next] < 10) { i++; return TENS[w] + ONES[next]; } if (orderOf(next) < 10) { i++; return TENS[w] + orderOf(next); } return TENS[w]; }
      return ONES[w];
    };
    if ((word === 'half' || word === 'quarter') && /^(past|to|after|before)$/.test(words[i + 1]) && isNumber(words[i + 2])) {
      const back = /to|before/.test(words[i + 1]); i += 2; const hour = take(); out.push(back ? `${hour === 1 ? 12 : hour - 1}:${word === 'half' ? 30 : 45}` : `${hour}:${word === 'half' ? 30 : 15}`); continue;
    }
    if (/^\d+:\d\d$/.test(word)) { out.push(word.replace(/^0/, '')); continue; }
    if (orderOf(word) !== undefined && !(word === 'second' && /^(a|per|one)$/.test(words[i - 1]))) { out.push(String(orderOf(word))); continue; }
    if (!isNumber(word)) { out.push(word); continue; }
    let value = take();
    if (words[i + 1] === 'hundred') { i++; value *= 100; if (words[i + 1] === 'and' && isNumber(words[i + 2])) i++; if (isNumber(words[i + 1])) { i++; value += take(); } }
    else if (value >= 1 && value <= 24 && words[i + 1] !== undefined && !/^\d{3,}$/.test(words[i + 1])) { // "seven thirty", "eight oh five": a time, or a price such as 15.50
      const next = words[i + 1], from = i;
      if (/^(oh|o)$/.test(next) && isNumber(words[i + 2])) { i += 2; const low = take(); value = `${value}:0${low}`; }
      else if (isNumber(next) && (next in TENS || (ONES[next] ?? +next) >= 10)) { i++; const low = take(); if (low < 60) value = `${value}:${low}`; else i = from; }
    }
    out.push(String(value));
  }
  return out;
}
/** The numbers and times in a text, in order. "one" alone is mostly no number. */
export const numbersIn = (text) => { const words = plainWords(text), said = text.toLowerCase(); return words.filter((word) => /^\d/.test(word) && !(word === '1' && !/\b(1|one (person|people|pm|am|o'clock)|at one|press one)\b/.test(said))); };
