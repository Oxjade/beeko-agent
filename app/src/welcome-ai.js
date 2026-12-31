// Which AI Beeko thinks with. The three ways stand below each other. The one that is chosen opens and the others make room.
import { fullAddress } from '../../shared/address.js';
import { MAX } from '../../shared/protocol.js';
import { guideAt } from './called.js';
import { el } from './dom.js';
import { headline } from './headline.js';
import { icon } from './icons.js';
import { button, field } from './parts.js';
import { round } from './screens.js';
import { loader } from '../../look/signs.js';
import { after } from '../../look/motion.js';

const SERVICE = 'https://api.deepseek.com', KEYS = 'https://platform.deepseek.com/api_keys', LOCAL = 'http://localhost:11434', OLLAMA = 'https://ollama.com';
const link = (href, text) => el('a.out', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
/** Which of the three ways an address belongs to: 0, 1 or 2. */
export const wayOf = ({ baseUrl, local }) => (baseUrl === SERVICE ? 0 : local && /:11434(\/|$)/.test(baseUrl) ? 1 : 2);
/** What is missing or cannot be right, before the server is asked: [the field, the sentence below it], or null. Pure. */
export function gapIn({ baseUrl, model, key = '' }) {
  if (!baseUrl) return ['address', 'Write the address of the service.'];
  let host = '';
  try { const { protocol, hostname } = new URL(baseUrl); if (/^https?:$/.test(protocol)) host = hostname; } catch { /* It is not an address. */ }
  if (!host || baseUrl.length > MAX.address) return ['address', 'That is not a whole address. It looks like https://api.example.com'];
  if (!model.trim()) return ['model', 'Write the name of the model.'];
  if (model.length > MAX.model) return ['model', 'That name is too long. Copy only the name of the model.'];
  return key.length > MAX.key ? ['key', 'That is too long for a key. Copy it again.'] : null;
}
/** Which field a sentence of the server is about: 'address', 'model', 'key', or null when it is about none of them. Pure. */
export function fieldFor(error) {
  const words = error.replace(/".*?"/g, ''); // The name of a model can hold any word.
  return /\baddress\b|\bnot reach\b/i.test(words) ? 'address' : /\bmodel\b/i.test(words) ? 'model' : /\bkey\b/i.test(words) ? 'key' : null;
}
const plain = { autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off' };

export function ai(app) {
  const { settings } = app.hub.state, now = settings?.ready && !app.demo ? settings : null, used = now && wayOf(now); // The AI of the demo is none of these.
  const guide = guideAt(app), STAYS = `Your key goes to ${app.called()} and stays there.`;
  const keyFor = (address) => field({ label: 'Key', type: 'password', autocomplete: 'off', enterkeyhint: 'go', onenter: () => save(), hint: now && now.baseUrl === address ? 'Leave it empty to keep the key you saved.' : STAYS });
  // The server comes with the right model for its first service. When another service was used since, only the person knows it.
  const knows = app.demo || settings?.baseUrl === SERVICE;

  const ways = [
    { icon: 'spark', title: 'DeepSeek', text: 'The thinking happens on their servers. You need an API key.', open: () => {
      const key = keyFor(SERVICE), model = !knows && field({ label: 'Model', hint: 'Its name stands on the website of the service.', ...plain });
      return { fields: [model, key], model, key, more: el('p.soft', {}, 'No key yet? ', link(KEYS, 'Make one on their website')), values: () => ({ baseUrl: SERVICE, model: model ? model.value : settings?.model ?? '', key: key.value }) };
    } },
    { icon: 'server', title: 'Self-hosted', text: 'Free, with Ollama on your own server. Needs about 16 GB of memory.', open: () => {
      const mine = used === 1;
      const model = field({ label: 'Model', value: mine ? now.model : '', hint: 'The name of a model you have downloaded with Ollama.', enterkeyhint: 'go', onenter: () => save(), ...plain });
      const address = field({ label: 'Address of Ollama', type: 'url', value: mine ? now.baseUrl : LOCAL, hint: `Leave it like this when Ollama runs on the same server as ${app.name}.`, ...plain });
      return { fields: [model, address], model, address, more: el('p.soft', {}, 'No Ollama yet? ', link(OLLAMA, 'Install it'), ...(/\.html$/.test(guide) ? ['. ', link(`${guide}#strong`, 'Hardware for Ollama')] : [])), values: () => ({ baseUrl: address.value.trim(), model: model.value }) };
    } },
    { icon: 'link', title: 'Another service', text: 'If you have its address and a key.', open: () => {
      const other = used === 2 ? now : null;
      const address = field({ label: 'AI service address', type: 'url', value: other?.baseUrl ?? '', placeholder: 'https://', ...plain }), model = field({ label: 'Model', value: other?.model ?? '', ...plain }), key = keyFor(other?.baseUrl);
      return { fields: [address, model, key], address, model, key, values: () => ({ baseUrl: address.value.trim(), model: model.value, key: key.value }) };
    } },
  ];

  let chosen = null, form = null, busy = false;
  const go = button('Check and save', () => save());
  const others = button('Choose another', () => close(), 'plain'), problem = el('p.form-problem', { role: 'alert' }); // The problem stands above the button when no field is to blame.
  const rows = ways.map((way, i) => {
    const more = el('div.form');
    const tick = i === used && el('small.used', {}, 'In use');
    const face = el('button.way', { type: 'button', 'aria-expanded': 'false', onclick: () => (chosen === i ? close() : open(i)) },
      el('i.tile', { 'aria-hidden': 'true' }, icon(way.icon, 24)), el('span.words', {}, el('b', {}, way.title), el('small', {}, way.text)), tick, el('i.go', { 'aria-hidden': 'true' }, icon('next', 20)));
    return { face, more, whole: el('div.choice', {}, el('div.hold', {}, el('div', {}, face)), el('div.fold', {}, more)) };
  });

  function open(i) {
    if (busy) return;
    chosen = i;
    form = ways[i].open();
    problem.textContent = '';
    rows[i].more.replaceChildren(...form.fields.filter(Boolean), problem, go, form.more ?? '', others);
    show();
    form.fields.find(Boolean).input.focus({ preventScroll: true }); // In the same moment as the tap, or a phone keeps its keyboard down.
  }
  function close() {
    if (busy || chosen === null) return false;
    const { more, face } = rows[chosen];
    chosen = null; form = null;
    show();
    face.focus({ preventScroll: true });
    after(420, () => { if (chosen === null) more.replaceChildren(); });
    return true;
  }
  function show() {
    screen.classList.toggle('chosen', chosen !== null);
    rows.forEach(({ whole, face, more }, i) => {
      const mine = chosen === i;
      whole.classList.toggle('open', mine); whole.classList.toggle('aside', chosen !== null && !mine);
      face.setAttribute('aria-expanded', mine); face.inert = chosen !== null && !mine; more.inert = !mine;
    });
  }
  /** Shows what is wrong under the field it is about, or above the button. */
  function point(where, text) {
    app.device.buzz('light');
    if (where) { where.error(text); where.input.focus({ preventScroll: true }); } else problem.textContent = text;
    (where ?? problem).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  async function save() {
    if (busy || !form) return;
    const mine = form;
    problem.textContent = '';
    for (const { input } of mine.fields.filter(Boolean)) if (input.type === 'url') input.value = fullAddress(input.value); // So the person sees what is really used.
    const values = mine.values(), gap = gapIn(values);
    if (gap && mine[gap[0]]) return point(mine[gap[0]], gap[1]);
    busy = true; others.disabled = true;
    go.wait(loader('bee', { label: 'Checking', size: 44 }));
    const { ok, error } = await app.hub.setModel(values);
    busy = false; others.disabled = false;
    if (gone) return;
    if (!ok) { go.wait(null); return point(mine[fieldFor(error)], error); }
    document.activeElement?.blur?.();
    app.device.buzz('done');
    if (app.places.list.length < 2) { screen.classList.add('over'); await app.go('home', {}, { under: 'all', kind: 'fade' }); } else { chosen = null; app.back(); app.toast('Saved. I think with that from now on.'); }
    after(380, () => app.orb.happy(2200));
  }

  let gone = false;
  const title = headline('Which AI should I think with?', { delay: 260 });
  const screen = el('section.screen.ai', { 'aria-label': 'Choose your AI' }, el('div.scroll', {},
    el('header.top', {}, el('div.bar', {}, round('back', 'Back', () => close() || app.back())), el('div.orb'), title),
    el('div.choices-of-ai', {}, rows.map(({ whole }) => whole))));
  show();
  return { el: screen, focus: title, back: () => close(), remove() { gone = true; } };
}
