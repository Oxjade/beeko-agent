// A page for Node with only what el() and text.js use. It is enough to look at what they build.
// Import still.js first. paper() puts it in place, and html(node) writes a node down.
class Node {
  constructor(name) { this.nodeName = name; this.childNodes = []; this.parent = null; }
  get nodes() { return this.childNodes; }
  get isConnected() { return true; }
  get textContent() { return this.childNodes.map((node) => node.textContent).join(''); }
  set textContent(words) { this.childNodes = []; if (words) this.append(words); }
  append(...nodes) { this.place(this.childNodes.length, nodes); }
  place(at, nodes) {
    for (const node of nodes) {
      const list = node instanceof Fragment ? [...node.childNodes] : [typeof node === 'object' ? node : new Text(String(node))];
      for (const item of list) { item.remove(); item.parent = this; this.childNodes.splice(at++, 0, item); }
    }
  }
  remove() { if (this.parent) this.parent.childNodes.splice(this.parent.childNodes.indexOf(this), 1); this.parent = null; }
  before(...nodes) { this.parent.place(this.parent.childNodes.indexOf(this), nodes); }
  after(...nodes) { this.parent.place(this.parent.childNodes.indexOf(this) + 1, nodes); }
  replaceWith(...nodes) { this.after(...nodes); this.remove(); }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
}
class Text extends Node { constructor(words) { super('#text'); this.words = words; } get textContent() { return this.words; } }
class Fragment extends Node { constructor() { super('#fragment'); } }
class Element extends Node {
  constructor(name) { super(name); this.attributes = {}; this.heard = {}; const values = this.values = {}; this.style = { setProperty(key, value) { values[key] = value; } }; }
  get className() { return this.attributes.class ?? ''; }
  set className(names) { this.attributes.class = names; }
  get classList() { const list = () => this.className.split(' ').filter(Boolean); return { contains: (name) => list().includes(name), add: (...names) => { if (names.some((name) => /\s/.test(name) || !name)) throw new Error('One name at a time, a browser says.'); this.className = [...new Set([...list(), ...names])].join(' '); }, remove: (name) => { this.className = list().filter((item) => item !== name).join(' '); }, toggle: (name, on = !list().includes(name)) => { this.className = [...list().filter((item) => item !== name), ...(on ? [name] : [])].join(' '); } }; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key] ?? null; }
  addEventListener(type, fn) { this.heard[type] = fn; }
  focus() { globalThis.document.activeElement = this; }
  get children() { return this.childNodes.filter((node) => node instanceof Element); }
  get firstElementChild() { return this.children[0] ?? null; }
  /** Names and classes, one inside the other, and several with commas. */
  querySelectorAll(query) {
    const is = (node, word) => (word[0] === '.' ? node.classList?.contains(word.slice(1)) : node.nodeName === word), ways = query.split(',').map((one) => one.trim().split(' ')), out = [];
    const isIn = (node, words) => { for (let at = node.parent, left = [...words]; ; at = at.parent) { if (!left.length) return true; if (!at) return false; if (is(at, left.at(-1))) left.pop(); } };
    const visit = (node) => { for (const child of node.childNodes) { if (ways.some((words) => is(child, words.at(-1)) && isIn(child, words.slice(0, -1)))) out.push(child); visit(child); } };
    visit(this); return out;
  }
  querySelector(query) { return this.querySelectorAll(query)[0] ?? null; }
}
Fragment.prototype.querySelectorAll = Element.prototype.querySelectorAll;
Fragment.prototype.querySelector = Element.prototype.querySelector;

export function paper() { Object.assign(globalThis.document, { createElement: (name) => new Element(name), createElementNS: (_, name) => new Element(name), createTextNode: (words) => new Text(words), createDocumentFragment: () => new Fragment() }); }

const plain = (words) => words.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/** Tags, classes and addresses. The pieces of words that fade in are written as plain words. */
export function html(node) {
  if (node instanceof Text) return plain(node.words);
  const inside = node.childNodes.map(html).join('');
  if (node instanceof Fragment || (node.nodeName === 'span' && node.className === 'fresh')) return inside;
  const names = node.className.split(' ').filter((name) => name && name !== 'fresh').join(' '), href = node.getAttribute('href');
  return `<${node.nodeName}${names ? ` ${names}` : ''}${href ? ` ${href}` : ''}>${inside}</${node.nodeName}>`;
}
