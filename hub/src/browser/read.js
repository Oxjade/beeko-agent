// A page as short text with numbers. It is read from the tree that Chromium makes for blind people, frames and shadow roots included, so it holds what a person gets to know and not the code of the page.
import { PlainError } from '../checks.js';

const CLICKS = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'gridcell', 'treeitem', 'combobox', 'popupbutton', 'disclosuretriangle', 'summary']);
const FIELDS = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'listbox', 'date', 'time', 'datetime', 'inputtime', 'slider', 'colorwell', 'textfieldwithcombobox', 'comboboxselect', 'comboboxmenubutton']);
const NAMES = { textbox: 'field', searchbox: 'search field', combobox: 'choice', popupbutton: 'choice', comboboxselect: 'choice', comboboxmenubutton: 'choice', textfieldwithcombobox: 'field', spinbutton: 'number', date: 'date', inputtime: 'time', time: 'time', gridcell: 'cell', disclosuretriangle: 'button' };
const CHOICES = new Set(['popupbutton', 'comboboxselect', 'comboboxmenubutton', 'listbox']);
const BLOCKS = new Set(['paragraph', 'listitem', 'list', 'table', 'grid', 'main', 'navigation', 'banner', 'contentinfo', 'region', 'form', 'dialog', 'alertdialog', 'alert', 'status', 'group', 'article', 'section', 'search', 'complementary', 'radiogroup', 'blockquote', 'figure', 'legend', 'separator', 'tablist', 'menu', 'menubar']);
const PLACES = { navigation: 'menu', contentinfo: 'footer', dialog: 'dialog', alertdialog: 'dialog', alert: 'alert', main: 'main', banner: 'top' };
const NOTHING = new Set(['InlineTextBox', 'ListMarker', 'LineBreak', 'image', 'img']);

const READ_MS = 40_000;    // A very long page on a small server takes its time. That is no page that hangs.
const LINE = 1000;
const LOST = 'No page is open. Open one first.';
const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** What only the page itself knows: which text nobody can see, what lies over the rest, and which fields are for files or for secrets. */
async function looks(browser, id) {
  const found = { gone: new Set(), over: new Set(), secret: new Set(), files: new Map(), seen: new Set() };
  const { documents, strings } = await browser.ask('DOMSnapshot.captureSnapshot', { computedStyles: ['opacity', 'font-size', 'position'] }, id, READ_MS);
  for (const { nodes, layout } of documents) {
    const at = new Map(layout.nodeIndex.map((node, index) => [node, index])), clear = new Map();
    const style = (index, which) => strings[layout.styles[index]?.[which]];
    const seeThrough = (node) => {
      const chain = [];
      for (; node >= 0 && !clear.has(node); node = nodes.parentIndex[node] ?? -1) { chain.push(node); if (at.has(node) && Number(style(at.get(node), 0) ?? 1) < 0.05) { clear.set(node, true); break; } }
      const value = clear.get(node) ?? false;
      for (const one of chain) clear.set(one, value);
      return value;
    };
    layout.nodeIndex.forEach((node, index) => {
      const [x, y, width, height] = layout.bounds[index], own = nodes.backendNodeId[node];
      if (style(index, 2) === 'fixed') found.over.add(own);
      if (parseFloat(style(index, 1) ?? '16') < 3 || x + width < 0 || y + height < 0 || seeThrough(node)) found.gone.add(own);
    });
    nodes.nodeName.forEach((name, node) => {
      if (strings[name] !== 'INPUT') return;
      const given = {}, list = nodes.attributes[node] ?? [];
      for (let i = 0; i < list.length; i += 2) given[strings[list[i]]] = strings[list[i + 1]];
      if (/^file$/i.test(given.type)) found.files.set(nodes.backendNodeId[node], clean(given['aria-label'] || given.name || given.id || ''));
      if (/^password$/i.test(given.type) || /^(cc-|one-time-code|current-password|new-password)/.test(given.autocomplete ?? '')) found.secret.add(nodes.backendNodeId[node]);
    });
  }
  return found;
}

class Reader {
  #looks = new Map();
  constructor(browser) { this.browser = browser; this.page = browser.page; this.out = []; }

  /** Reads one document: of a session, or of a frame in the same session. */
  async read(id, frame, place) {
    const { browser, page } = this;
    this.#looks.set(id, this.#looks.get(id) ?? looks(browser, id));
    const look = await this.#looks.get(id);
    const { nodes } = await browser.ask('Accessibility.getFullAXTree', frame ? { frameId: frame } : {}, id, READ_MS);
    const by = new Map(nodes.map((node) => [node.nodeId, node])), frames = new Map();
    for (const { role, backendDOMNodeId: own } of nodes) {
      if (role?.value !== 'Iframe' || !own) continue;
      const { node } = await browser.ask('DOM.describeNode', { backendNodeId: own }, id).catch(() => ({}));
      if (node?.frameId) frames.set(own, node.frameId);
    }
    const walk = new Walk({ id, look, by, page, browser, out: this.out, place });
    walk.all(nodes);
    // The frames were left as empty places. Now what is in them comes there.
    for (let at = 0; at < this.out.length; at++) {
      const { inside } = this.out[at];
      if (inside === undefined) continue;
      const frameId = frames.get(inside), own = [...browser.sessions].find(([, { type, targetId }]) => type === 'iframe' && targetId === frameId);
      const rest = this.out.splice(at);
      rest.shift();
      if (own) own[1].owner = inside;
      if (frameId) await this.read(own?.[0] ?? id, own ? undefined : frameId, 'frame').catch((error) => { if (browser.lost || browser.page !== page) throw error; this.out.push({ text: '(This frame could not be read.)', place: 'frame' }); });
      at = this.out.length - 1;
      this.out.push(...rest);
    }
    if (!frame) walk.files();
    return this.out;
  }
}

/** One way through the tree of one document. */
class Walk {
  line = ''; places = [];
  constructor(given) { Object.assign(this, given); }

  all(nodes) {
    const root = nodes.find((node) => !node.parentId) ?? nodes[0];
    if (root) this.walk(root.nodeId, false);
    this.end();
  }
  /** A field for files is often hidden behind a button of the page. That button would open a window which nobody here can use. */
  files() { for (const [own, name] of this.look.files) if (!this.look.seen.has(own)) this.push(`[${this.number(own)}] file field "${name}"`); }

  push(text) {
    const place = this.places.at(-1) ?? this.place ?? '';
    while (text.length > LINE) { const at = text.lastIndexOf(' ', LINE); this.out.push({ text: text.slice(0, at > 0 ? at : LINE), place }); text = text.slice(at > 0 ? at : LINE).trim(); }
    if (text) this.out.push({ text, place });
  }
  end() { const text = this.line.trim(); this.line = ''; if (text && text !== '-') this.push(text); }
  add(text) { if (text) this.line += (this.line && !/[\s|]$/.test(this.line) && !/^[,.;:!?)]/.test(text) ? ' ' : '') + text; }

  /** The number of something. It stays as long as the page lives. The entries of a menu keep theirs on the next page of the site, when they say the same and lead to the same place. */
  number(own, node, label = '') {
    const { page, id } = this, key = `${id}:${own}`;
    if (page.nodes.has(key)) return page.nodes.get(key);
    const place = this.places.at(-1), url = this.props(node).url;
    const steady = url && ['menu', 'footer', 'top'].includes(place) ? `${place} ${label} ${url}` : '';
    let number = steady && page.steady.get(steady);
    if (!number || page.refs.has(number)) number = this.browser.number();
    if (steady) page.steady.set(steady, number);
    page.nodes.set(key, number);
    page.refs.set(number, { page: id, node: own });
    return number;
  }
  props(node) { return Object.fromEntries((node?.properties ?? []).map(({ name, value }) => [name, value.value])); }
  hidden(node) { return this.look.gone.has(node.backendDOMNodeId); }
  below(node, visit) { for (const id of node.childIds ?? []) { const child = this.by.get(id); if (child && visit(child) !== false) this.below(child, visit); } }
  /** The words inside, for something without a name. */
  words(node) { const parts = []; this.below(node, (child) => { if (child.role?.value === 'StaticText') { if (!this.hidden(child)) parts.push(clean(child.name?.value)); return false; } }); return clean(parts.join(' ')); }
  options(node) { const found = []; this.below(node, (child) => { if (['option', 'menuitem'].includes(child.role?.value)) { found.push(clean(child.name?.value)); return false; } }); return found; }

  walk(id, table) {
    const node = this.by.get(id);
    if (!node) return;
    const role = node.ignored ? 'none' : node.role?.value ?? 'none', low = role.toLowerCase(), name = clean(node.name?.value), own = node.backendDOMNodeId, inside = node.childIds ?? [];
    const go = () => inside.forEach((child) => this.walk(child, table));
    if (NOTHING.has(role) || (this.hidden(node) && !inside.length)) return;
    if (role === 'StaticText') { if (!this.hidden(node)) this.add(name); return; }
    if (role === 'Iframe') { this.end(); this.out.push({ text: `(frame ${name || 'without a name'})`, place: 'frame' }, { inside: own }); return; }
    if (this.look.files.has(own)) { this.end(); this.look.seen.add(own); return this.push(`[${this.number(own)}] file field "${name || this.look.files.get(own)}"`); }
    if (low === 'gridcell' && !this.props(node).focusable) return go();
    if (low === 'option' && !table) return; // Shown with its choice.
    if (FIELDS.has(low) || CLICKS.has(low)) return this.control(node, low, name);
    if (role === 'heading') { this.end(); this.line = `${'#'.repeat(Math.min(this.props(node).level ?? 2, 3))} `; if (inside.length) go(); else this.add(name); return this.end(); }
    if (low === 'row') { this.end(); inside.forEach((child, index) => { if (index) this.line += ' | '; this.walk(child, true); }); return this.end(); }
    if (role === 'LabelText') { this.below(node, (child) => { const kind = child.role?.value?.toLowerCase(); if (FIELDS.has(kind) || CLICKS.has(kind) || this.look.files.has(child.backendDOMNodeId)) { this.walk(child.nodeId, table); return false; } }); return; } // The control says its own name.
    const over = this.look.over.has(own), place = over ? 'over' : PLACES[role], block = over || (BLOCKS.has(role) && !table);
    if (block) this.end();
    if (place) this.places.push(place);
    if (role === 'alert' || PLACES[role] === 'dialog') this.add(`(${place}${name && role !== 'alert' ? `: ${name}` : ''})`);
    if (role === 'listitem') this.line = '- ';
    go();
    if (block) this.end();
    if (place) this.places.pop();
  }

  /** Something that can be used. The words on it are what the person sees, so a different hidden name is not passed on. */
  control(node, low, name) {
    const own = node.backendDOMNodeId, props = this.props(node), field = FIELDS.has(low), seen = this.words(node), kind = low === 'combobox' && props.editable ? 'field' : NAMES[low] ?? low; // A search box that offers words while somebody types is a field and not only a choice.
    const label = field ? name : seen.length > 3 ? seen : (name || seen).slice(0, 60), number = this.number(own, node, label), mine = this.page.mine.has(number);
    let text = low === 'link' ? `[${number}] ${label.slice(0, 300) || '(picture)'}` : `[${number}] ${kind} "${label.slice(0, 120)}"`;
    if (field) {
      const value = clean(node.value?.value), options = this.options(node);
      if (CHOICES.has(low) || (low === 'combobox' && options.length)) text += ` = "${value.slice(0, 80)}" of ${options.slice(0, 12).map((one) => one.slice(0, 80)).join(', ')}${options.length > 12 ? ` and ${options.length - 12} more` : ''}`;
      else if (value) text += !this.look.secret.has(own) && (mine || kind === 'date' || kind === 'time') ? ` = "${value.slice(0, 80)}"` : ' (filled)';
    }
    if (props.checked !== undefined) text += [true, 'true'].includes(props.checked) ? ' on' : ' off';
    if (props.required && !node.value?.value && ![true, 'true'].includes(props.checked)) text += ' required';
    if (props.disabled) text += ' disabled';
    if (props.expanded === true) text += ' open';
    if (props.selected === true) text += ' selected';
    if (props.invalid && props.invalid !== 'false' && mine) text += ' wrong';
    if (field) this.end();
    this.add(text);
    if (field) this.end();
  }
}

const MANY = 40_000;             // so many nodes. The tree of a larger page would keep the server busy for seconds, and nobody else would get an answer
/** The first words and links of such a page, as they stand there. Nothing gets a number, so nothing here can be pressed. */
const FIRST = `(() => {
  const out = [], until = performance.now() + 700, SKIP = /^(script|style|noscript|template|svg|iframe|select)$/i, BLOCK = /^(p|div|li|tr|h[1-6]|br|ul|ol|table|section|article|header|footer|nav|main|pre|form|label|button)$/i;
  let line = '', size = 0;
  const push = (text) => { text = text.replace(/\\s+/g, ' ').trim().slice(0, 400); if (text) { out.push(text); size += text.length; } }, end = () => { push(line); line = ''; };
  const walk = document.createTreeWalker(document.body, 5, (node) => node.nodeType === 1 && (SKIP.test(node.tagName) || !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) ? 2 : 1);
  for (let node = walk.nextNode(); node && size < 40000 && performance.now() < until; node = walk.nextNode()) {
    if (node.nodeType === 3) { line += node.data; continue; }
    if (node.tagName === 'A' && /^https?:/.test(node.href)) { end(); push('link "' + node.textContent.trim().slice(0, 120) + '" ' + node.href.slice(0, 250)); while (node.lastChild) node = node.lastChild; walk.currentNode = node; continue; }
    if (BLOCK.test(node.tagName)) end();
  }
  end();
  return out;
})()`;
/** The whole page as { text, place }. @param {import('./browser.js').Browser} browser @returns {Promise<{ text: string, place: string }[]>} */
export async function linesOf(browser) {
  const { page } = browser;
  page.reading = true;
  try {
    // The browser counts them itself, so no page can say that it is small.
    const { nodes } = await browser.ask('Memory.getDOMCounters', {}, page.id).catch(() => ({ nodes: 0 }));
    if (nodes > MANY) {
      const { result } = await browser.ask('Runtime.evaluate', { expression: FIRST, returnByValue: true }, page.id), words = Array.isArray(result?.value) ? result.value : [];
      return [`(This page has ${nodes.toLocaleString('en-US')} parts, which is too much to read all of it. These are its first words and links. Nothing here has a number, so nothing can be pressed. Open a link by its address, or a page of the site that shows less.)`, ...words.map(String)].map((text) => ({ text: clean(text), place: '' }));
    }
    return (await new Reader(browser).read(page.id)).filter(({ text }) => text);
  } finally { page.reading = false; }
}

function cut(lines, budget, from = 0) {
  const out = [];
  let size = 0;
  for (let at = from; at < lines.length; at++) {
    const { text } = lines[at];
    if (size && size + text.length > budget) { out.push(`... ${lines.length - at} more lines. Go on with from: ${at}, or name words to find.`); break; }
    out.push(text);
    size += text.length + 1;
  }
  return out.join('\n');
}
const joined = (lines) => lines.map(({ text }) => text).join(' ');

/** @param {import('./browser.js').Browser} browser */
export async function viewOf(browser, { budget = 5000, words = '', from = 0, changes = false } = {}) {
  if (browser.lost) return browser.lost;
  const { page } = browser;
  if (!page || !(/^(https?|blob|data):/.test(page.url) || (page.opener && page.url === 'about:blank'))) return LOST;
  if (page.dialog) return `The page asks: "${browser.hide(clean(page.dialog.message)).slice(0, 300)}" Nothing else works until this is answered.`;
  let lines, title, busy;
  try {
    const { result } = await browser.ask('Runtime.evaluate', { expression: '[document.title, document.querySelectorAll("[aria-busy=true]").length]', returnByValue: true }, page.id);
    [title, busy] = result.value ?? ['', 0];
    lines = (await linesOf(browser)).map((line) => ({ ...line, text: browser.hide(line.text) }));
  } catch (error) {
    if (browser.lost) return browser.lost;
    if (error instanceof PlainError) return error.message;
    if (browser.page !== page || browser.closed) return browser.closed ? 'The browser stopped. Open the page again.' : viewOf(browser, { budget, words, from });
    throw error;
  }
  // After the person had the browser, what follows the question mark can be what they typed.
  const address = browser.hide(page.bare === page.docs ? page.url.replace(/[?#].*$/s, '') : page.url), said = page.notes.splice(0);
  const head = [`${browser.hide(clean(title)).slice(0, 200)} - ${address.slice(0, 500)}`.replace(/^ - /, ''), ...said.map((text) => `The page said: "${browser.hide(clean(text)).slice(0, 300)}"`), busy ? '(Still loading. Look again with seconds: 3)' : ''].filter(Boolean).join('\n');
  const old = page.shown?.docs === page.docs ? page.shown.lines : null, before = new Map();
  for (const { text } of old ?? []) before.set(text, (before.get(text) ?? 0) + 1);
  page.shown = { docs: page.docs, lines };

  if (words) {
    const want = words.toLowerCase().split(/\s+/).filter(Boolean), found = lines.filter(({ text }) => { const low = text.replace(/\[\d+\] /g, '').toLowerCase(); return want.every((word) => low.includes(word)); });
    return `${head}\n${found.length} of ${lines.length} lines have "${words}":\n${cut(found, budget, from)}`;
  }
  if (changes && old) {
    const fresh = lines.filter(({ text }) => { const count = before.get(text) ?? 0; if (count) before.set(text, count - 1); return !count; });
    const gone = [...before].filter(([, count]) => count > 0).map(([text]) => text.slice(0, 80));
    if (!fresh.length && !gone.length) return `${head}\nNothing on the page changed.`;
    if (fresh.length + gone.length < lines.length * 0.7) return `${head}\nNew on the page:\n${cut(fresh, budget) || '(nothing)'}${gone.length ? `\nGone: ${gone.slice(0, 4).join(' / ')}${gone.length > 4 ? ` and ${gone.length - 4} more lines` : ''}` : ''}`;
  }
  // The menu and the foot are the same on every page of a site: their first words are enough, and only once.
  const main = lines.filter(({ place }) => !['menu', 'footer', 'top', 'over'].includes(place)), over = joined(lines.filter(({ place }) => place === 'over'));
  const short = (place, most) => {
    const text = joined(lines.filter((line) => line.place === place));
    if (!text) return '';
    if (page.said.get(place) === text) return `(${place}) as before`;
    page.said.set(place, text);
    const end = text.lastIndexOf('[', most);
    return `(${place}) ${text.length > most ? `${text.slice(0, end > 0 ? end : most)}... ${(text.match(/\[\d+\]/g) ?? []).length} links in all` : text}`;
  };
  return [head, over && `(over the page) ${over.slice(0, 600)}`, short('top', 420), short('menu', 420), cut(main, budget, from), short('footer', 160)].filter(Boolean).join('\n');
}
