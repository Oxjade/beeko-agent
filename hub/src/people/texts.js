// What a text costs, and what an answer to it means.
/** The signs of the small alphabet of texts (GSM 03.38), and those of its second table, which count twice. One sign more, and a part holds only 70 instead of 160. */
const SMALL = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'),
  TWICE = new Set('^{}\\[~]|€');
/** Signs that a computer likes and that cost more: curly quotes, long dashes, three dots in one. The same text with plain ones. */
export const plainSigns = (text) =>
  text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2000-\u200A\u202F]/g, ' ')
    .replace(/[\u200B\u2060\uFEFF]/g, '');
/** How many parts a text is sent and paid in. */
export function textParts(text) {
  let size = 0,
    small = true;
  for (const sign of text)
    if (SMALL.has(sign)) size++;
    else if (TWICE.has(sign)) size += 2;
    else {
      small = false;
      break;
    }
  if (!small) {
    size = text.length;
    return size <= 70 ? 1 : Math.ceil(size / 67);
  }
  return size <= 160 ? 1 : Math.ceil(size / 153);
}
const WORD = /^(?:stop|stopp|stop ?all|unsubscribe|cancel|end|quit|revoke|opt[ -]?out|arr[êe]t|alto|baja)$/;
const ASKS =
  /\b(?:unsubscribe|opt(?:ing)?[ -]?(?:me )?out|remove me|take me off)\b|\b(?:stop|quit|don'?t|do not|never|no more)\s+(?:\w+\s+){0,2}?(?:text(?:s|ing)?|messag(?:e|es|ing)|writ(?:e|ing)|contact(?:ing)?|send(?:ing)?)\b|^(?:please\s+)?stop(?:\s+(?:it|this|that|now|please))*$|\bnicht mehr (?:schreiben|anschreiben)\b|\bkeine (?:nachrichten|sms) mehr\b/;
/** Whether somebody does not want any more texts. "I'll stop by at five" is not that, and neither is "don't text after ten". */
export function stops(text) {
  const plain = plainSigns(String(text))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!]+$/, '');
  return (
    WORD.test(plain) ||
    (plain.length <= 90 &&
      !plain.endsWith('?') &&
      ASKS.test(plain) &&
      !/\b(?:text|write|message|send)\w* (?:\w+ ){0,3}(?:before|after|until|till|while|when|if)\b|\bif you (?:don'?t|do not)\b|\bdon'?t stop\b/.test(plain))
  );
}
