// Steps on the open page: click, type, choose, a key, scroll, back, and small pictures. A target is { page, node }: the session and the element.
import { PlainError } from '../checks.js';

const KEYS = { Enter: [13, '\r'], Tab: [9], Escape: [27], Backspace: [8], Delete: [46], ArrowDown: [40], ArrowUp: [38], ArrowLeft: [37], ArrowRight: [39], PageDown: [34], PageUp: [33], Home: [36], End: [35], Space: [32, ' '] };
const CARD_PICTURE = 78_000; // The card of a phone takes 80,000 letters.

/** What kind of field this is, as far as typing goes. */
const KIND = `function () {
  if (this.tagName === 'SELECT') return 'select';
  if (['date', 'time', 'month', 'week', 'datetime-local', 'range', 'color'].includes(this.type)) return 'set';
  if (['checkbox', 'radio'].includes(this.type)) return 'check';
  if (this.type === 'file') return 'file';
  const takes = this.isContentEditable || this.tagName === 'TEXTAREA' || (this.tagName === 'INPUT' && !['button', 'submit', 'reset', 'image', 'hidden'].includes(this.type)) || /^(textbox|searchbox|combobox|spinbutton)$/.test(this.getAttribute?.('role') ?? '');
  return takes ? 'text' : 'none';
}`;
const LABEL = `function () { return (this.labels?.[0]?.innerText || this.getAttribute('aria-label') || this.placeholder || this.title || this.name || '').replace(/\\s+/g, ' ').trim().slice(0, 40); }`;
/** The numbers that text can be typed into, for a model that took a wrong one. */
async function fieldsOn(browser) {
  const found = [];
  for (const [number, target] of [...browser.page.refs].slice(-150)) {
    if (found.length > 5) break;
    try { if (await facts(browser, target, KIND) === 'text' && (await browser.ask('DOM.getContentQuads', { backendNodeId: target.node }, target.page)).quads.length) found.push(`[${number}] ${await facts(browser, target, LABEL)}`.trim()); } catch { /* It is gone, or nobody can see it. */ }
  }
  return found;
}
const TELL = `this.dispatchEvent(new Event('input', { bubbles: true })); this.dispatchEvent(new Event('change', { bubbles: true }));`;
export const CHOOSE = `function (words) {
  const want = words.trim().toLowerCase(), all = [...this.options], same = (option) => option.text.replace(/\\s+/g, ' ').trim().toLowerCase();
  const found = all.find((option) => same(option) === want) ?? all.find((option) => same(option).startsWith(want)) ?? all.find((option) => same(option).includes(want));
  if (!found || found.disabled) return false;
  this.value = found.value; ${TELL} return true;
}`;
// The setter of the browser itself, because pages put their own over it and then miss the change.
const SET = `function (value) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(this, value); ${TELL} return this.value; }`;
/** What lies over the middle of an element, or null. */
const OVER = `function () {
  const box = this.getClientRects()[0], x = box.x + box.width / 2, y = box.y + box.height / 2;
  let top = this.getRootNode().elementFromPoint(x, y);
  while (top?.shadowRoot) { const inner = top.shadowRoot.elementFromPoint(x, y); if (!inner || inner === top) break; top = inner; }
  if (!top || top === this || this.contains(top) || top.contains(this) || [...this.labels ?? []].some((label) => label.contains(top))) return null;
  return (top.innerText || top.getAttribute('aria-label') || top.tagName).slice(0, 60);
}`;

const GONE = /No node|detached|Could not find node|does not belong|Cannot find context|Session with given id|not found/i;
/** Runs a function on an element: this is the element. @param {import('./browser.js').Browser} browser */
export async function facts(browser, target, code, ...values) {
  let object;
  try { ({ object } = await browser.ask('DOM.resolveNode', { backendNodeId: target.node }, target.page)); } catch (error) { throw GONE.test(error.message) ? new PlainError('It is no longer on the page.') : error; }
  const { objectId } = object;
  const { result, exceptionDetails } = await browser.ask('Runtime.callFunctionOn', { objectId, functionDeclaration: code, arguments: values.map((value) => ({ value })), returnByValue: true, userGesture: true }, target.page);
  browser.cdp.call('Runtime.releaseObject', { objectId }, target.page).catch(() => {});
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

/** Where to press, counted in the whole window. Throws when something lies over it. */
export async function point(browser, target) {
  let quads;
  try {
    await browser.ask('DOM.scrollIntoViewIfNeeded', { backendNodeId: target.node }, target.page);
    ({ quads } = await browser.ask('DOM.getContentQuads', { backendNodeId: target.node }, target.page));
  } catch (error) { throw error instanceof PlainError ? error : new PlainError(GONE.test(error.message) ? 'It is no longer on the page.' : 'It is not visible.'); }
  if (!quads.length) throw new PlainError('It is not visible.');
  const [q] = quads;
  let [x, y] = [(q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4];
  const over = await facts(browser, target, OVER);
  if (over !== null) throw new PlainError(`"${over.replace(/\s+/g, ' ').trim()}" lies over it. Close that first.`);
  // A frame of another site counts from its own corner.
  for (let session = browser.sessions.get(target.page); session?.type === 'iframe'; session = browser.sessions.get(session.parent)) {
    if (!session.owner) throw new PlainError('It is not visible.');
    const { model } = await browser.ask('DOM.getBoxModel', { backendNodeId: session.owner }, session.parent);
    [x, y] = [x + model.content[0], y + model.content[1]];
  }
  return [x, y];
}
/** The page may ask something while the button goes down. Then the browser answers only after that, so nobody waits for it.
 *  A press may also close its own window, as many sign-ins do. On a slow server no answer comes then, and that is no failure. */
export async function sent(browser, method, params, id) {
  let stop;
  const asked = new Promise((done) => { stop = () => { if (browser.page?.dialog) done(true); }; browser.on('dialog', stop); });
  try { return await Promise.race([browser.ask(method, params, id), asked]) === true; } catch (error) { if (browser.page?.dialog || (params.type && params.type !== 'mouseMoved' && !browser.closed && !browser.sessions.has(id))) return true; throw error; } finally { browser.off('dialog', stop); }
}
export async function press(browser, x, y) {
  const { id } = browser.page;
  for (const [type, clickCount] of [['mouseMoved', 0], ['mousePressed', 1], ['mouseReleased', 1]]) {
    if (await sent(browser, 'Input.dispatchMouseEvent', { type, x, y, button: clickCount ? 'left' : 'none', buttons: type === 'mousePressed' ? 1 : 0, clickCount }, id)) return;
  }
}
export async function key(browser, name, id = browser.page.id) {
  const found = Object.keys(KEYS).find((one) => one.toLowerCase() === name.trim().toLowerCase());
  if (!found) throw new PlainError(`There is no key "${name.slice(0, 20)}". There are: ${Object.keys(KEYS).join(', ')}.`);
  const [code, text] = KEYS[found], event = { key: text === ' ' ? ' ' : found, code: found, windowsVirtualKeyCode: code };
  if (await sent(browser, 'Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, ...(text && { text }) }, id)) return;
  await sent(browser, 'Input.dispatchKeyEvent', { type: 'keyUp', ...event }, id);
}

const DO = {
  async click(browser, { target }) { const at = await point(browser, target); browser.emit('touch', at); await press(browser, ...at); },
  async type(browser, { target, text, on }) {
    const { page } = browser, kind = await facts(browser, target, KIND);
    if (kind === 'check' || kind === 'file') throw new PlainError(kind === 'check' ? 'Click it instead.' : 'This takes a file.');
    if (kind === 'none') { // Without this the words would go nowhere, and the step would still count as done.
      const fields = await fieldsOn(browser);
      throw new PlainError(`That is no field, so nothing was typed. ${fields.length ? `Fields on this page: ${fields.join(', ')}.` : 'There is no field on this page.'}`);
    }
    if (kind === 'select') { if (!await facts(browser, target, CHOOSE, text)) throw new PlainError(`There is no "${text}" to choose.`); }
    else if (kind === 'set') { if (!await facts(browser, target, SET, text)) throw new PlainError('This field does not take that. Write a date as 2027-01-15 and a time as 14:30.'); }
    else {
      browser.emit('touch', await point(browser, target));
      await browser.ask('DOM.focus', { backendNodeId: target.node }, target.page);
      await facts(browser, target, 'function () { if (this.select) this.select(); else getSelection().selectAllChildren(this); }');
      if (text) await sent(browser, 'Input.insertText', { text }, page.id);
      else await key(browser, 'Backspace');
    }
    page.mine.add(on);
  },
  async file(browser, { target, text }) {
    if (await facts(browser, target, KIND) !== 'file') throw new PlainError('This takes no file.');
    const path = browser.files ? await browser.files.lend(text) : text;
    await browser.ask('DOM.setFileInputFiles', { files: [path], backendNodeId: target.node }, target.page);
  },
  key: (browser, { text }) => key(browser, text || 'Enter'),
  scroll: (browser, { text }) => browser.ask('Input.dispatchMouseEvent', { type: 'mouseWheel', x: browser.size[0] / 2, y: browser.size[1] / 2, deltaX: 0, deltaY: text === 'up' ? -800 : 800 }, browser.page.id),
  async back(browser) {
    const { page } = browser, { currentIndex, entries } = await browser.ask('Page.getNavigationHistory', {}, page.id);
    const before = entries.slice(0, currentIndex).findLast(({ url }) => url !== 'about:blank');
    if (!before) throw new PlainError('There is no page before this one.');
    await browser.ask('Page.navigateToHistoryEntry', { entryId: before.id }, page.id);
  },
};
DO.choose = DO.type;

/** One step. @param {import('./browser.js').Browser} browser @param {{ do: string, on?: number, text?: string }} what */
export async function step(browser, { do: what, on, text = '' }) {
  if (browser.lost) throw new PlainError(browser.lost);
  if (browser.page.dialog) throw new PlainError('The page asks something first.');
  const run = Object.hasOwn(DO, what) ? DO[what] : null;
  if (!run) throw new PlainError(`"${what}" is not a step.`);
  const target = browser.page.refs.get(Number(on));
  if (!target && ['click', 'type', 'choose', 'file'].includes(what)) throw new PlainError(on === undefined ? 'It needs the number of what to use.' : `There is no [${on}] on this page now.`);
  await run(browser, { target, text, on: Number(on) });
}

// ---- Pictures. Only for the person: what they typed may stand in them ----

/** A JPEG as base64. most: letters. Then it gets coarser until it fits. */
export async function picture(browser, { clip, quality = 55, most = Infinity } = {}) {
  for (let left = quality; ; left -= 15) {
    const { data } = await browser.ask('Page.captureScreenshot', { format: 'jpeg', quality: left, ...(clip && { clip }) });
    if (data.length <= most) return data;
    if (left <= 15) return null;
  }
}
/** The form that belongs to an element and what it is in, as far as the middle of the element: [left, top, right, bottom]. Null without one. */
const FORM = `function () {
  const all = (this.form ?? this.closest?.('form, [role=form], dialog, [role=dialog], fieldset'))?.getBoundingClientRect(), own = this.getClientRects()[0];
  if (!all?.width || !own) return null;
  const x = own.x + own.width / 2, y = own.y + own.height / 2;
  return [all.left - x, all.top - y, all.right - x, all.bottom - y];
}`;
const MOST = [820, 640], LEAST = [440, 240], EDGE = 18; // The largest and the smallest part of a page on a card, and the room around a form.
/** The part of the window that a card shows: the whole form when it fits, otherwise what stands around the button. Pure.
 *  at: the middle of the button. form: from there, see FORM. */
export function partOf([x, y], form, [wide, high]) {
  const [l, t, r, b] = form ?? [], width = Math.max(LEAST[0], r - l + 2 * EDGE), height = Math.max(LEAST[1], b - t + 2 * EDGE), fits = form && width <= MOST[0] && height <= MOST[1] && l <= 0 && t <= 0 && r >= 0 && b >= 0;
  const size = fits ? [width, height] : [600, 400], [cx, cy] = fits ? [x + (l + r) / 2, y + (t + b) / 2] : [x, y];
  const [w, h] = [Math.min(size[0], wide), Math.min(size[1], high)], within = (middle, long, all) => Math.max(0, Math.min(middle - long / 2, all - long));
  return { x: within(cx, w, wide), y: within(cy, h, high), width: w, height: h };
}
/** The thing that is about to be pressed, with what stands around it, for a card. */
export async function around(browser, target) {
  if (!target) return null;
  const at = await point(browser, target), form = await facts(browser, target, FORM);
  const { cssVisualViewport: { pageX, pageY, clientWidth, clientHeight } } = await browser.ask('Page.getLayoutMetrics'), part = partOf(at, form, [clientWidth, clientHeight]);
  return picture(browser, { clip: { ...part, x: part.x + pageX, y: part.y + pageY, scale: Math.min(1, 600 / part.width) }, quality: 60, most: CARD_PICTURE });
}
