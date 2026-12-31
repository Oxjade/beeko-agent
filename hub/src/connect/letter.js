// What a mail says: its text as a person sees it, and what its head tells about the sender.
// Anybody can send a mail, so everything here goes through a text once. No pattern may try the same letters again and again.
import { PlainError } from '../checks.js';
import { pageToText } from '../web.js';

// ---- The page as text ----

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'title', 'textarea', 'iframe', 'template', 'svg']); // Nothing of it is text of the mail.
const ALONE = new Set(['p', 'li', 'td', 'th', 'tr', 'dt', 'dd']); // Often not closed: the next one closes them.
const LINES = new Set('address article aside blockquote br center dd div dl dt footer form h1 h2 h3 h4 h5 h6 header hr li main ol p pre section table tr ul'.split(' '));
const MOST_LINK = 200, MOST_LINKS = 500, MOST_HIDDEN = 500, MOST_CSS = 300_000;
/** So many rules of a style sheet are held against the parts of one mail. A large newsletter needs a tenth of it. */
const MOST_STEPS = 20_000_000, MOST_NAME = 300, MOST_ABOVE = 12;
/** Before every line that stands in the mail and that nobody sees when they open it. Orders to an AI are hidden there, and also harmless first words of newsletters. */
export const HIDDEN = '[hidden on the page]';

/** Letters that nobody can see are gone. The two that some scripts need stay between their letters. */
const clean = (text) => text.replace(/[^\P{C}\n\t\u200C\u200D]|\u034F|\u00AD/gu, '').replace(/(^|\s)[\u200C\u200D]+(?=\s|$)/gu, '$1').replace(/[\u115F\u1160\u2800\u3164\uFFA0]/gu, ' ');
/** The page reader knows the names of most signs already. Newsletters fill up their first line with those that have no width. */
const decode = (text) => (text.includes('&') ? pageToText(`<pre>x${text.replaceAll('<', '&lt;').replace(/&(zwnj|zwj|lrm|rlm);/g, '').replace(/&(ensp|emsp|thinsp);/g, ' ')}x</pre>`, '').text.slice(1, -1) : text);

const NAMES = { black: '000', white: 'fff', snow: 'fffafa', ivory: 'fffff0', ghostwhite: 'f8f8ff', whitesmoke: 'f5f5f5', floralwhite: 'fffaf0', mintcream: 'f5fffa', azure: 'f0ffff', aliceblue: 'f0f8ff', seashell: 'fff5ee', honeydew: 'f0fff0', oldlace: 'fdf5e6', linen: 'faf0e6', lavenderblush: 'fff0f5' };
/** A colour as [red, green, blue], 'clear' for one that lets everything through, and null for one that nobody has to know here. */
function colour(text = '') {
  const one = text.trim().toLowerCase(), hex = /^#?([\da-f]{3,8})$/.exec(NAMES[one] ?? (one.startsWith('#') || /^[\da-f]{6}$/.test(one) ? one : ''))?.[1];
  if (one === 'transparent') return 'clear';
  if (hex) { const long = hex.length < 6 ? [...hex].map((sign) => sign + sign).join('') : hex; return long.length === 8 && parseInt(long.slice(6), 16) < 26 ? 'clear' : [0, 2, 4].map((at) => parseInt(long.slice(at, at + 2), 16)); }
  const [, kind, inside] = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(one) ?? [], parts = inside?.split(/[\s,/]+/).filter(Boolean) ?? [];
  if (parts.length < 3) return null;
  const share = (part, whole) => (part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part) / whole);
  if (parts[3] && share(parts[3], 1) < 0.1) return 'clear';
  if (kind === 'rgb') return parts.slice(0, 3).map((part) => share(part, 255) * 255);
  const light = share(parts[2], 100); return light > 0.95 || light < 0.05 || share(parts[1], 100) < 0.05 ? Array(3).fill(light * 255) : null;
}
/** The first colour in "background: #fff url(...) no-repeat". With a picture nobody can tell. */
const backOf = (text) => (/url\(|gradient/i.test(text) ? null : colour(/#[\da-f]{3,8}|(?:rgb|hsl)a?\([^)]*\)/i.exec(text)?.[0] ?? text.trim().split(/\s+/)[0]));
/** In pixels. @param {string} text @param {number} from what one em is */
function size(text, from) {
  const [, number, unit = ''] = /(?:^|\s)(-?[\d.]+)(px|pt|em|rem|%|vw|vh)?(?=$|[\s/;!])/i.exec(text) ?? [];
  return number === undefined ? undefined : parseFloat(number) * ({ pt: 4 / 3, em: from, rem: 16, '%': from / 100, vw: 4, vh: 7 }[unit.toLowerCase()] ?? 1);
}
/** What a style can say about being seen, see seen(). */
const TOLD = new Set('display visibility opacity overflow position transform font font-size color background background-color height max-height width max-width left top right text-indent margin-left clip clip-path'.split(' '));
const styleOf = (text) => Object.fromEntries(text.toLowerCase().split(';').map((part) => { const at = part.indexOf(':'); return [part.slice(0, at).trim(), part.slice(at + 1, at + 300).replace(/!\s*important/, '').trim()]; }).filter(([name]) => TOLD.has(name)));

/** Reads what a style says about being seen, on top of what the parent has. gone: also for everything inside. */
function seen(parent, style) {
  const { display, visibility, opacity, overflow = '', position, transform = '' } = style, now = { ...parent }, far = (name) => size(style[name] ?? '', 16) <= -500;
  now.size = size(style['font-size'] ?? '', parent.size) ?? size(style.font ?? '', parent.size) ?? parent.size;
  if (style.color !== undefined && style.color !== 'inherit') now.colour = colour(style.color);
  for (const name of ['background', 'background-color']) if (style[name] !== undefined) { const back = backOf(style[name]); if (back !== 'clear') now.back = back; }
  if (visibility) now.veiled = /hidden|collapse/.test(visibility);
  const none = (name) => /^0(\.0+)?(px|pt|em|%)?$/.test(style[name] ?? '');
  now.gone = parent.gone || display === 'none' || (opacity !== undefined && parseFloat(opacity) < 0.05) || (/hidden|clip/.test(overflow) && ['height', 'max-height', 'width', 'max-width'].some(none))
    || (/absolute|fixed/.test(position ?? '') && ['left', 'top', 'right'].some(far)) || far('text-indent') || far('margin-left') || /scale\(0(\.0*)?\)/.test(transform) || /rect\(0(px)?[\s,]+0(px)?[\s,]+0/.test(style.clip ?? '') || /inset\((50|100)%/.test(style['clip-path'] ?? '');
  return now;
}
const isAlike = (one, other) => one && other && one.every((part, i) => Math.abs(part - other[i]) < 28);
const isHidden = ({ gone, veiled, size: height, colour: front, back }) => gone || veiled || height < 3 || front === 'clear' || isAlike(front, back);

/** The rules of a style sheet that a mail can hide something with, by the class, id or name they end in. What holds only for small screens is left out. */
function sheet(css, rules, depth = 0) {
  for (let at = 0, open; (open = css.indexOf('{', at)) >= 0;) {
    const names = css.slice(at, open).trim(); let end = css.indexOf('}', open);
    if (names.startsWith('@')) {
      let inside = 1; end = open + 1;
      while (inside && end < css.length) { if (css[end] === '{') inside++; else if (css[end] === '}') inside--; end++; }
      if (depth < 5 && /^@media\s+(only\s+)?(all|screen)$/i.test(names)) sheet(css.slice(open + 1, end - 1), rules, depth + 1);
      at = end; continue;
    }
    if (end < 0) break;
    at = end + 1;
    if (!/display|visib|opacity|color|background|font|height|width|indent|left|top|clip|transform/i.test(css.slice(open, end))) continue;
    const style = styleOf(css.slice(open + 1, end));
    for (const name of names.split(',')) {
      if (name.length > MOST_NAME || /[:[+~]/.test(name)) continue;
      const parts = name.trim().toLowerCase().split(/[\s>]+/), own = parts.pop(), key = /[.#][\w-]+/.exec(own)?.[0] ?? own;
      if (key && parts.length <= MOST_ABOVE) rules.set(key, [...rules.get(key) ?? [], { own: wants(own), above: parts.map(wants), style }].slice(-20));
    }
  }
}
/** Notes in a style sheet are no rules. */
function withoutNotes(css) {
  let text = '';
  for (let at = 0; at < css.length;) {
    const from = css.indexOf('/*', at), end = from < 0 ? -1 : css.indexOf('*/', from + 2);
    text += css.slice(at, from < 0 ? css.length : from);
    if (end < 0) break;
    at = end + 2;
  }
  return text.replace(/<!--|-->/g, '');
}
/** "td.small" taken apart once, because it is held against every part of the mail. */
const wants = (name) => { const all = name.match(/^[a-z][\w-]*|[.#][\w-]+/g) ?? [], of = (sign) => all.filter((part) => part[0] === sign).map((part) => part.slice(1)); return { name: all.find((part) => /^[a-z]/.test(part)), classes: of('.'), ids: of('#') }; };
const fits = (wanted, element) => (!wanted.name || element.name === wanted.name) && wanted.ids.every((id) => id === element.id) && wanted.classes.every((one) => element.classes.has(one));

/** Where a tag ends. A ">" inside quotes does not count, unless the quote is never closed. */
function tagEnd(html, from) {
  for (let i = from, quote = ''; i < html.length; i++) {
    if (quote) { if (html[i] === quote) quote = ''; } else if (html[i] === '>') return i; else if (html[i] === '"' || html[i] === "'") quote = html[i];
  }
  return html.indexOf('>', from);
}
function attributes(tag) {
  const found = Object.create(null);
  if (tag.length > 1) for (const [, name, double, single, bare] of tag.slice(0, 8000).matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) found[name.toLowerCase()] ??= decode(double ?? single ?? bare ?? '');
  return found;
}
/** Collects lines. What is hidden stands on lines of its own, each with the mark, so nothing in it can look like something that is seen. */
class Lines {
  all = []; line = ''; filled = false; hidden = false; quotes = 0;
  end() {
    const line = this.line.replace(/\s+/g, ' ').trim(); let from = 0, to = line.length;
    while (from < to && /[ |]/.test(line[from])) from++; // The edges of a table.
    while (to > from && /[ |]/.test(line[to - 1])) to--;
    const text = line.slice(from, to);
    if (text) this.all.push(`${'> '.repeat(Math.min(this.quotes, 3))}${this.hidden ? `${HIDDEN} ${text.length > MOST_HIDDEN ? `${text.slice(0, MOST_HIDDEN)} [... ${text.length - MOST_HIDDEN} more letters]` : text}` : text}`);
    Object.assign(this, { line: '', filled: false });
  }
  add(text, hidden) {
    if (!text.trim()) { if (this.line) this.line += ' '; return; }
    if (hidden !== this.hidden) { this.end(); this.hidden = hidden; }
    this.line += text; this.filled = true;
  }
  break() { if (this.hidden) this.line += ' '; else this.end(); }
}

/** The text of an HTML mail, as somebody sees it who opens it. Walks through it once. One that takes too many steps is given up with an error.
 *  @param {string} html @returns {string} */
export function pageText(html) {
  const low = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase()), page = new Lines(), rules = new Map(), count = Object.create(null); // Unlike toLowerCase, this never changes the length.
  for (let at = 0, room = MOST_CSS; (at = low.indexOf('<style', at)) >= 0 && room > 0;) {
    const from = html.indexOf('>', at) + 1, end = low.indexOf('</style', from);
    if (!from || end < 0) break;
    sheet(withoutNotes(html.slice(from, Math.min(end, from + room))), rules);
    room -= end - from; at = end;
  }
  /** @type {any[]} */
  const open = [{ name: '', classes: new Set(), size: 16, colour: [0, 0, 0], back: [255, 255, 255], gone: false, veiled: false }];
  let links = 0, steps = 0;
  /** Whether a rule holds for this element: it fits itself, and something above it fits each name that stands before. */
  const holds = ({ own, above }, element) => {
    if (++steps > MOST_STEPS) throw new PlainError('This mail could not be read.');
    return fits(own, element) && above.every((part) => open.some((one) => { steps++; return fits(part, one); }));
  };
  const say = (raw) => { const text = clean(decode(raw)).replace(/\s+/g, ' '); page.add(text, isHidden(open.at(-1))); };
  const leave = () => {
    const { name, link, from } = open.pop();
    if (link && !isHidden(open.at(-1)) && !page.hidden && page.line.slice(from).trim() !== link) page.add(link.length > MOST_LINK ? ` (long address at ${new URL(link).hostname})` : ` (${link})`, false);
    if (LINES.has(name)) page.break();
    if (name === 'blockquote') page.quotes--;
    count[name]--;
  };
  const enter = (name, tag) => {
    if (ALONE.has(name) && open.at(-1).name === name) leave();
    const given = attributes(tag), element = { name, classes: new Set((given.class ?? '').toLowerCase().split(/\s+/).filter(Boolean)), id: (given.id ?? '').toLowerCase() }, parent = open.at(-1);
    const old = { ...(given.background && { background: 'url()' }), ...(given.bgcolor && { 'background-color': given.bgcolor }), ...((given.color ?? given.text) && { color: given.color ?? given.text }), ...(name === 'font' && given.size === '0' && { 'font-size': '1px' }) };
    const fit = rules.size ? [name, '*', ...[...element.classes].map((one) => `.${one}`), element.id && `#${element.id}`].flatMap((key) => rules.get(key) ?? []).filter((rule) => holds(rule, element)) : [];
    const state = { ...seen(parent, Object.assign({}, old, ...fit.map(({ style }) => style), given.style ? styleOf(given.style) : null)), ...element };
    if ('hidden' in given) state.gone = true;
    if (LINES.has(name)) page.break();
    if (name === 'img' && given.alt?.trim()) page.add(` [picture: ${clean(given.alt).replace(/\s+/g, ' ').trim().slice(0, 200)}] `, isHidden(state));
    if (VOID.has(name)) return;
    if (name === 'a' && /^\s*https?:/i.test(given.href ?? '') && ++links <= MOST_LINKS) Object.assign(state, { link: URL.parse(given.href.trim())?.href, from: page.line.length });
    if (name === 'blockquote') page.quotes++;
    open.push(state);
    count[name] = (count[name] ?? 0) + 1;
    if (name === 'li') page.add('- ', isHidden(state));
    if ((name === 'td' || name === 'th') && page.filled) page.add(' | ', page.hidden);
  };

  for (let at = 0; at < html.length;) {
    const next = html.indexOf('<', at);
    say(html.slice(at, next < 0 ? html.length : next));
    if (next < 0) break;
    if (/[!?]/.test(html[next + 1] ?? '')) {
      const isNote = html.startsWith('<!--', next), end = html.indexOf(isNote ? '-->' : '>', next + (isNote ? 4 : 1));
      if (end < 0) break;
      at = end + (isNote ? 3 : 1); continue;
    }
    const [, closing, name] = /^<(\/?)([a-z][a-z\d:-]*)/.exec(low.slice(next, next + 40)) ?? [];
    if (!name) { page.add('<', isHidden(open.at(-1))); at = next + 1; continue; }
    const end = tagEnd(html, next + 1 + name.length);
    if (end < 0) break;
    at = end + 1;
    if (closing) { while (count[name] > 0) { const last = open.at(-1).name; leave(); if (last === name) break; } continue; }
    if (RAW.has(name)) { const close = low.indexOf(`</${name}`, at); if (close < 0) break; at = close; continue; }
    enter(name, html.slice(next + 1 + name.length, end));
  }
  while (open.length > 1) leave();
  page.end();
  return page.all.join('\n');
}
/** A mail without HTML. */
export const plainText = (text) => clean(text.replace(/\r\n?/g, '\n')).split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{4,}/g, '\n\n\n').trim();
/** The addresses in a text. It is cut at the signs between the words first, and what is longer than an address can be is none. */
export const addressesIn = (text) => String(text ?? '').split(/[\s<>"(),;:]+/).filter((word) => word.length <= 320 && word.indexOf('@', 1) > 0 && word.indexOf('@', 1) < word.length - 1).map((word) => word.toLowerCase());

// ---- The head ----

/** What Beeko asks for of a head, beside the envelope. */
export const HEADS = ['authentication-results', 'auto-submitted', 'feedback-id', 'from', 'list-id', 'list-unsubscribe', 'precedence'];
/** The lines of a head from the top, as [name, value]. @param {Buffer|undefined} bytes */
export const headsIn = (bytes) => (bytes?.toString() ?? '').replace(/\r?\n(?=[ \t])/g, ' ').split(/\r?\n/).filter((line) => line.includes(':')).map((line) => [line.slice(0, line.indexOf(':')).trim().toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]);

const MACHINE = /^(no[._-]?reply|do[._-]?not[._-]?reply|newsletters?|news|mailer-daemon|postmaster|bounces?|notifications?|notify|alerts?|updates?|offers?|marketing|auto(mated)?|system)([._+-].*)?$/i;
/** Whether no person wrote this mail to this person: a newsletter, a list, a receipt, an answer by a machine. @param {[string, string][]} heads @param {string} from the address */
export function isAutomatic(heads, from) {
  const has = (name, fits = /./) => heads.some(([own, value]) => own === name && fits.test(value));
  return has('list-unsubscribe') || has('list-id') || has('feedback-id') || has('precedence', /bulk|list|junk|auto/i) || (has('auto-submitted') && !has('auto-submitted', /^no\b/i)) || MACHINE.test(from.split('@')[0]);
}

/** The pieces of a head line between its semicolons, without notes in brackets and texts in quotes: a sender can put any words there, also "dmarc=pass". */
function pieces(value) {
  const all = ['']; let depth = 0, quoted = false;
  for (let i = 0; i < value.length; i++) {
    const sign = value[i];
    if (sign === '\\' && (depth || quoted)) i++;
    else if (quoted) quoted = sign !== '"';
    else if (sign === '(') depth++;
    else if (depth) depth -= sign === ')';
    else if (sign === '"') { quoted = true; all[all.length - 1] += '"'; } else if (sign === ';') all.push(''); else all[all.length - 1] += sign;
  }
  return all.map((piece) => piece.trim().toLowerCase());
}
/** The names of the servers that have written what they think of the sender, from the top. */
export const judgesOf = (heads) => heads.filter(([name]) => name === 'authentication-results').map(([, value]) => { const [first, ...results] = pieces(value); return { name: first.split(/\s/)[0], results }; });
/** What the server that received this mail says about the sender (DMARC). It writes that at the very top. What stands further down, or under another name, may come from the sender.
 *  failed: the sender did not pass its check. A real mail can fail it too, when a list or a forward has changed it on the way. unknown: it said nothing, or nobody knows whether it was that server.
 *  @param {[string, string][]} heads @param {string} from the address of the sender @param {{ fits: (name: string) => boolean, each?: boolean }} [own] what the server calls itself. each: it writes one line for each thing it looked at, all of them on top
 *  @returns {'confirmed'|'failed'|'unknown'} */
export function senderIs(heads, from, own) {
  const isResult = (one) => /^dmarc\s*=/.test(one), judges = judgesOf(heads), top = judges[0]?.name, of = (more) => { const end = judges.findIndex(({ name }) => !more(name)); return judges.slice(0, end < 0 ? undefined : end); };
  // Any of the lines that the server on top has written, whether its name is known or not: whoever wrote a mail does not write this about themselves.
  if (of((name) => name === top || (own?.each && own.fits(name))).some((one) => one.results.some((result) => /^dmarc\s*=\s*fail\b/.test(result)))) return 'failed';
  const theirs = own ? of(own.fits) : [], results = (own?.each ? theirs.find((one) => one.results.some(isResult)) : theirs[0])?.results.filter(isResult) ?? [];
  if (!own || results.length !== 1 || heads.filter(([name]) => name === 'from').length !== 1) return 'unknown'; // Two senders in one mail: nobody knows which of them was looked at.
  const domain = from.split('@')[1], about = /\bheader\.from\s*=\s*([^\s;"]+)/.exec(results[0])?.[1].replace(/^.*@/, '');
  return /^dmarc\s*=\s*pass\b/.test(results[0]) && about && domain && (domain === about || domain.endsWith(`.${about}`)) ? 'confirmed' : 'unknown';
}
