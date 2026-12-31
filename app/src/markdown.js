// Reads the light Markdown an AI writes and gives a tree of plain objects. It makes no elements and knows no HTML.
// Each kind of search looks at a character only a few times, so a broken or hostile text cannot slow the phone down.
//
// Blocks:  { t: 'p' | 'head' | 'quote' | 'li' | 'cell', kids }, { t: 'list' | 'table' | 'row', kids }, { t: 'pre', lang, kids }, { t: 'rule' }
// Inside:  { t: 'text', text }, { t: 'strong' | 'em' | 's' | 'code', kids }, { t: 'br' }, { t: 'a', href, site, bare, lies, kids }

const HIDDEN = /[\u202A-\u202E\u2066-\u2069\u200B\uFEFF\u0000-\u0008\u000B-\u001F\u007F]/g; // Marks that turn text round, or cannot be seen.
const FENCE = /^(\s*)(`{3,}|~{3,})([^`]*)$/, HEAD = /^ {0,3}(#{1,6})\s+(\S.*)$/, ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(\S.*)$/, QUOTE = /^ {0,3}>/;
const UNFINISHED = /^\s*(?:[-*+•]|\d{1,3}[.)]?|#{1,6}|>+|[-*_=]{2,}|[`~]+[^`]*)\s*$/; // A last line that may still turn into something else.
const isRule = (line) => /^(-{3,}|\*{3,}|_{3,})$/.test(line.trim().replace(/[ \t]/g, ''));
const cellsOf = (line) => { const cells = line.trim().replace(/\\\|/g, '\u0001').split('|').map((cell) => cell.replaceAll('\u0001', '|').trim()); if (!cells[0]) cells.shift(); if (cells.length && !cells.at(-1)) cells.pop(); return cells; };
const isTable = (line, next) => line.includes('|') && next !== undefined && /^[\s|:-]*$/.test(next) && next.includes('-') && cellsOf(next).every((cell) => /^:?-+:?$/.test(cell)) && cellsOf(next).length === cellsOf(line).length;
const width = (space) => space.replaceAll('\t', '    ').length;
const text = (words) => ({ t: 'text', text: words });

/** open: the text is still being written. What may still change its meaning is then held back, and a bold word is bold before its end has come.
 *  before: the tree of an earlier part of the same text. What did not change is given back as the same object. */
export function parse(source, { open = false, before = [], deep = 0 } = {}) {
  const lines = source.replace(/\r\n?/g, '\n').replace(HIDDEN, '').split('\n');
  if (open) holdBack(lines);
  const found = [], from = (start, end) => lines.slice(start, end).join('\n');
  let i = 0;
  const starts = (at, inText) => { // Does another block start on this line?
    const line = lines[at], item = ITEM.exec(line);
    return FENCE.test(line) || HEAD.test(line) || isRule(line) || QUOTE.test(line) || (item && (!inText || !/^\d/.test(item[2]) || /^1\D/.test(item[2]))) || isTable(line, lines[at + 1]);
  };
  while (i < lines.length) {
    const line = lines[i], start = i;
    let match;
    if (!line.trim()) { i += 1; continue; }
    if ((match = FENCE.exec(line))) {
      const [, space, fence, info] = match, end = new RegExp(`^\\s*\\${fence[0]}{${fence.length},}\\s*$`);
      while (++i < lines.length && !end.test(lines[i]));
      const body = lines.slice(start + 1, i).map((row) => row.slice(Math.min(space.length, row.length - row.trimStart().length)));
      found.push({ t: 'pre', lang: info.trim().split(/\s/)[0].slice(0, 20), raw: body.join('\n') });
      i += 1;
    } else if ((match = HEAD.exec(line))) {
      let words = match[2].trimEnd();
      while (words.endsWith('#')) words = words.slice(0, -1);
      found.push({ t: 'head', raw: words.trimEnd() || match[2] });
      i += 1;
    } else if (isRule(line)) { found.push({ t: 'rule', raw: '' }); i += 1; } else if (QUOTE.test(line) && deep < 3) {
      while (i < lines.length && QUOTE.test(lines[i])) i += 1;
      found.push({ t: 'quote', raw: lines.slice(start, i).map((row) => row.replace(/^ {0,3}> ?/, '')).join('\n') });
    } else if (isTable(line, lines[i + 1])) {
      i += 2;
      while (i < lines.length && lines[i].includes('|')) i += 1;
      found.push({ t: 'table', raw: from(start, i) });
    } else if (ITEM.test(line)) {
      const items = [], steps = [];
      for (; i < lines.length; i++) {
        const row = lines[i];
        if (!row.trim()) { // A list goes on after an empty line when the next words are an item, or stand further in.
          let next = i + 1;
          while (next < lines.length && !lines[next].trim()) next += 1;
          if (next === lines.length || !(ITEM.test(lines[next]) || /^\s{2,}\S/.test(lines[next])) || FENCE.test(lines[next])) break;
          i = next - 1;
        } else if (!isRule(row) && (match = ITEM.exec(row))) {
          const far = width(match[1]);
          while (steps.length && far < steps.at(-1)) steps.pop();
          if (!steps.length || far > steps.at(-1) + 1) steps.push(far);
          const box = /^\[([ xX])\]\s+(\S.*)$/.exec(match[3]);
          items.push({ t: 'li', depth: Math.min(4, steps.length - 1), mark: /^\d/.test(match[2]) ? match[2] : '', ...(box && { ticked: box[1] !== ' ' }), raw: box ? box[2] : match[3] });
        } else if (/^\s{2,}\S/.test(row) && !FENCE.test(row)) items.at(-1).raw += `\n${row.trim()}`;
        else break;
      }
      found.push({ t: 'list', raw: from(start, i), items });
    } else {
      while (++i < lines.length && lines[i].trim() && !starts(i, true));
      found.push({ t: 'p', raw: from(start, i) });
    }
  }
  return found.map((block, at) => finish(block, before[at], open && at === found.length - 1, deep));
}

const same = (a, b) => a && a.t === b.t && a.raw === b.raw && !a.open && !b.open && a.depth === b.depth && a.mark === b.mark && a.ticked === b.ticked && a.lang === b.lang;
function finish(block, old, open, deep) {
  const { t, raw, items } = block;
  block.open = open;
  if (same(old, block)) return old;
  if (t === 'list') { block.kids = items.map((item, at) => finish(item, old?.t === 'list' ? old.kids[at] : null, open && at === items.length - 1, deep)); delete block.items; } else if (t === 'pre') block.kids = raw ? [text(raw)] : [];
  else if (t === 'quote') block.kids = parse(raw, { open, before: old?.t === 'quote' ? old.kids : [], deep: deep + 1 });
  else if (t === 'table') {
    const rows = raw.split('\n'), wide = cellsOf(rows[0]).length;
    block.kids = rows.filter((row, at) => at !== 1).map((row, at) => ({ t: 'row', head: at === 0, kids: cellsOf(row).slice(0, wide).map((cell, i, all) => ({ t: 'cell', head: at === 0, kids: inline(cell, open && at === rows.length - 2 && i === all.length - 1) })) }));
  } else if (t !== 'rule') block.kids = inline(raw, open);
  return block;
}

/** Takes away the last line, or the start of a table, while nobody can know yet what it will be. */
function holdBack(lines) {
  const last = lines.length - 1;
  if (UNFINISHED.test(lines[last])) { lines[last] = ''; return; }
  let start = last;
  while (start > 0 && lines[start - 1].trimStart().startsWith('|')) start -= 1;
  if (lines[start].trimStart().startsWith('|') && last - start < 2 && !(last - start === 1 && lines[last] === '')) lines.fill('', start);
}

const SPACE = /\s/, WORD = /[\p{L}\p{N}]/u, LATIN = /[0-9A-Za-z_]/, MARK = /[!-/:-@[-`{-~]/, KIND = { '**': 'strong', __: 'strong', '*': 'em', _: 'em', '~~': 's' };
const TAIL = /(?:[*_~`\\]{1,3}|!?\[[^\][\n]{0,300}(?:\](?:\([^()\s]{0,1000}(?:\([^()\s]{0,200}\)?[^()\s]{0,200})?)?)?)$/; // An ending that may still become bold, code or a link.
const WEB = /https?:\/\/[^\s<>"`|\\]{1,2000}|www\.[^\s<>"`|\\]{4,2000}/iy, POINTED = /<(https?:\/\/[^\s<>]{1,2000})>/iy, BREAK = /<br\s{0,3}\/?>/iy;
const looking = (test, words, at) => { test.lastIndex = at; return test.exec(words); };

export function inline(words, open = false, links = true) {
  if (open) words = words.replace(TAIL, '');
  const stack = [{ mark: '', kids: [] }], ticks = new Map(), pairs = new Map();
  for (const { 0: run, index } of words.matchAll(/`+/g)) { if (!ticks.has(run.length)) ticks.set(run.length, []); ticks.get(run.length).push(index); }
  if (links) { const waiting = []; for (let at = 0; at < words.length; at++) { const c = words[at]; if (c === '\\') at += 1; else if (c === '[') waiting.push(at); else if (c === ']' && waiting.length) pairs.set(waiting.pop(), at); } }

  let plain = '';
  const into = (kids, kid) => { const last = kids.at(-1); if (kid.t === 'text' && last?.t === 'text') last.text += kid.text; else kids.push(kid); };
  const flush = () => { if (plain) into(stack.at(-1).kids, text(plain)); plain = ''; };
  const add = (kid) => { flush(); into(stack.at(-1).kids, kid); };
  const literal = () => { const { mark, kids } = stack.pop(); into(stack.at(-1).kids, text(mark)); for (const kid of kids) into(stack.at(-1).kids, kid); };
  const link = (address, kids) => { const known = readAddress(address); if (known) add({ t: 'a', ...known, bare: !kids, lies: kids ? lies(wordsOf(kids), known) : Boolean(known.odd), kids: kids ?? [text(known.short)] }); return known; };

  for (let i = 0; i < words.length;) {
    const c = words[i], prev = words[i - 1];
    if (c === '\n') { plain = plain.trimEnd(); add({ t: 'br' }); i += 1; while (words[i] === ' ' || words[i] === '\t') i += 1; continue; }
    if (c === '\\' && i + 1 < words.length && MARK.test(words[i + 1])) { plain += words[i + 1]; i += 2; continue; }
    if (c === '`') {
      let n = 1;
      while (words[i + n] === '`') n += 1;
      const list = ticks.get(n);
      while (list.length && list[0] <= i) list.shift();
      const end = list[0] ?? (open && n < 3 ? words.length : -1);
      if (end < 0) { plain += words.slice(i, i + n); i += n; continue; }
      let inside = words.slice(i + n, end).replaceAll('\n', ' ');
      if (inside.length > 2 && inside.startsWith(' ') && inside.endsWith(' ')) inside = inside.slice(1, -1);
      if (inside) add({ t: 'code', kids: [text(inside)] });
      i = end + (end < words.length ? n : 0);
      continue;
    }
    if (c === '[' && links && pairs.has(i) && words[pairs.get(i) + 1] === '(') {
      const close = pairs.get(i), target = destination(words, close + 2);
      if (target) {
        const kids = inline(words.slice(i + 1, close), false, false);
        if (plain.endsWith('!')) plain = plain.slice(0, -1); // A picture. It is never loaded by itself, because that would tell its owner.
        if (!link(target.address, kids.length ? kids : null)) { flush(); for (const kid of kids) add(kid); plain += ` (${target.address})`; } // Not an address of a web page, so it is only shown.
        i = target.end;
        continue;
      }
    }
    if (c === '<') {
      const line = looking(BREAK, words, i), pointed = links && looking(POINTED, words, i);
      if (line) { add({ t: 'br' }); i += line[0].length; continue; }
      if (pointed && link(pointed[1])) { i += pointed[0].length; continue; }
    }
    if (links && (c === 'h' || c === 'H' || c === 'w' || c === 'W') && !(prev && WORD.test(prev))) {
      const found = looking(WEB, words, i);
      if (found) { const address = trimmed(found[0]) || found[0]; if (!link(address)) plain += address; i += address.length; continue; }
    }
    if (c === '*' || c === '_' || c === '~') {
      let n = 1;
      while (words[i + n] === c) n += 1;
      const next = words[i + n], within = prev && next && LATIN.test(prev) && LATIN.test(next), one = c === '_' || n === 1;
      const opens = next && !SPACE.test(next) && !within && !(one && prev && WORD.test(prev)), closes = prev && !SPACE.test(prev) && !(one && next && WORD.test(next));
      i += n;
      let left = n > 3 || (c === '~' && n !== 2) ? 0 : n;
      if (!left) { plain += c.repeat(n); continue; }
      while (closes && left) {
        let at = left === 2 ? stack.findLastIndex(({ mark }) => mark === c + c) : -1;
        if (at < 1) at = stack.findLastIndex(({ mark }) => mark[0] === c && mark.length <= left);
        if (at < 1 || (at === stack.length - 1 && !plain && !stack[at].kids.length)) break;
        flush();
        while (stack.length - 1 > at) literal();
        const { mark, kids } = stack.pop();
        stack.at(-1).kids.push({ t: KIND[mark], kids });
        left -= mark.length;
      }
      if (left && opens && stack.length < 8) { flush(); if (left > 1) stack.push({ mark: c + c, kids: [] }); if (left % 2) stack.push({ mark: c, kids: [] }); } else plain += c.repeat(left);
      continue;
    }
    plain += c;
    i += 1;
  }
  flush();
  while (stack.length > 1) {
    const { mark, kids } = stack.at(-1), long = kids.reduce((sum, kid) => sum + (kid.text?.length ?? 40), 0);
    if (!open || long > (mark.length > 1 ? 600 : 160)) literal(); else { stack.pop(); if (kids.length) stack.at(-1).kids.push({ t: KIND[mark], kids }); }
  }
  return stack[0].kids;
}

/** The part in round brackets after a link's words. */
function destination(words, from) {
  let i = from, deep = 0;
  while (words[i] === ' ') i += 1;
  const pointed = words[i] === '<', start = pointed ? ++i : i;
  for (; i < words.length && i - start < 2000; i++) {
    const c = words[i];
    if (pointed ? c === '>' : SPACE.test(c)) break;
    if (!pointed && c === '(' && ++deep > 4) return null;
    if (!pointed && c === ')' && --deep < 0) break;
  }
  const address = words.slice(start, i);
  if (pointed) i += 1;
  if (SPACE.test(words[i] ?? '')) { const end = words.indexOf(')', i); if (end < 0 || end - i > 300) return null; i = end; } // A title, which nobody sees on a phone.
  return address && words[i] === ')' ? { address, end: i + 1 } : null;
}
function trimmed(address) {
  let end = address.length, inside = 0;
  for (const c of address) inside += c === '(' ? 1 : c === ')' ? -1 : 0;
  for (; end; end--) {
    const c = address[end - 1];
    if (c === ')' && inside < 0) inside += 1; else if (!/[.,;:!?'"*_~\]}…]/.test(c)) break;
  }
  return address.slice(0, end);
}

/** What an address really is, or null when it is not a web page. site is the name the phone will connect to, never what the text says. */
export function readAddress(raw) {
  if (raw.length > 2000 || !/^(https?:\/\/|www\.)/i.test(raw)) return null;
  let url;
  try { url = new URL(/^www\./i.test(raw) ? `https://${raw}` : raw); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || !url.hostname) return null;
  const site = url.host.replace(/^www\./, ''), path = plainPath(url.pathname + url.search + url.hash);
  return { href: url.href, site, short: path === '/' ? site : `${site}${path.length > 28 ? `${path.slice(0, 25)}…` : path}`, odd: Boolean(url.username || url.password || /(^|\.)xn--/.test(url.hostname)) };
}
function plainPath(path) { try { const plain = decodeURI(path); return /[\s\p{C}]/u.test(plain) ? path : plain; } catch { return path; } }

/** Do the words of a link name another site than the one it leads to? */
export function lies(words, { site, odd }) {
  if (odd) return true;
  const real = site.replace(/:\d+$/, '');
  return (asBrowser(words.slice(0, 400)).match(NAMED) ?? []).some((name) => {
    try {
      const { hostname, host, port } = new URL(/^https?:/i.test(name) ? name : `http://${name}`), named = hostname.replace(/^www\./, '');
      return port && port !== '80' && port !== '443' ? host.replace(/^www\./, '') !== site : named !== real && !real.endsWith(`.${named}`);
    } catch { return true; }
  });
}
/** Words as a browser would read them in an address: dots that only look like one become one, and signs nobody can see are left out. */
const asBrowser = (words) => words.normalize('NFKC').replace(/[\u3002\u00B7\u2024\u2027\u2219\u22C5\u30FB\uA78F]/g, '.').replace(/[\p{Cf}\p{DI}]/gu, '');
// A whole address, a number address, this computer, or a name with dots.
const NAMED = /https?:\/\/[^\s<>"“”'`]+|(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?![\d.])|\blocalhost\b(?::\d{1,5})?|(?:[\p{L}\p{M}\p{N}-]{1,63}\.){1,8}\p{L}[\p{L}\p{M}\p{N}-]{1,23}(?::\d{2,5})?/giu;
/** The words of a tree, without any marks. */
export const wordsOf = (kids) => kids.map((kid) => (kid.t === 'text' ? kid.text : kid.t === 'br' ? '\n' : wordsOf(kid.kids ?? []))).join('');
