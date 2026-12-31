// What Beeko remembers, one line for each thing. Tapping a line turns it into a field. On top every line is a light in the brain.
import { after } from '../../../look/motion.js';
import { MAX } from '../../../shared/protocol.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { mind } from '../mind.js';
import { button, field, group, pending, row } from '../parts.js';
import { ride } from '../ride.js';
import { actions, changing, leaf, unreachable } from './leaf.js';
import { undoable } from './later.js';
import { list, living, oneOpen } from './living.js';
import { reveal } from './room.js';
import { fits, reminds, renamed, saidOn } from './words.js';

const MANY = 12; // From here on there is a search field.
const PLACES = 60; // So many lights fit in the brain.
const GROUPS = [
  { file: 'you', title: 'About you', add: 'Add something about you', hint: 'I am on call on weekdays' },
  { file: 'memory', title: 'Things to remember', add: 'Add something to remember', hint: 'Backups run at 02:10 to /srv/backup' },
];

/** What stands under the brain. lights: this phone can draw them. */
export function remembers(count, lights, name = 'Beeko') {
  if (!count) return `${name} remembers nothing yet. Tell it something in the chat, or add it here.`;
  const all = `${name} remembers ${count === 1 ? '1 thing' : `${count} things`}.`;
  if (!lights) return all;
  if (count > PLACES) return `${all} Tap a light to see which one it is. Some lights stand for more than one.`;
  return `${all} ${count === 1 ? 'It is the light up here, tap it.' : 'Each light is one of them, tap it.'}`;
}

/** fact: the id of a line to go to at once, for whoever comes from a reply that used it. */
export function memory(app, { fact: wanted } = {}) {
  const { hub } = app, among = oneOpen(), area = changing(), brain = mind(app), known = el('p.known', {});
  let search = '', facts = [];

  const seek = field({ label: 'Search', type: 'search', autocapitalize: 'off', autocomplete: 'off', enterkeyhint: 'search' }), seekBox = reveal(seek, { below: 24 });
  const full = reveal(el('p.warning', {}, 'The memory is full. Forget something you no longer need, then there is room again.'), { below: 24 });
  const nothing = el('p.soft', {}), nothingBox = reveal(nothing, { below: 24 });

  const groups = GROUPS.map((about) => {
    const add = adding(app, among, about), whole = group({ title: about.title }, add.el);
    return { ...about, el: whole, add, rows: list({ box: whole.querySelector('.rows'), make: (fact) => factRow(app, among, fact, brain), same: renamed }) };
  });
  const place = leaf(app, 'Memory', { load: () => hub.loadMemory(), onback: () => { const open = among.now; open?.shut(); return Boolean(open); } }, el('div.remembers', {}, brain.el, known, full.el, seekBox.el, nothingBox.el, area.el));
  const all = el('div.stack', {}, groups.map((item) => item.el));

  // ---- The brain, and the way from a light to its line ----
  const way = ride(place.scroll);
  function goTo(id, light = 0) {
    const line = groups.map(({ rows }) => rows.get(id)).find(Boolean);
    if (!line) return false;
    if (search) { seek.input.value = search = ''; filter(); }
    const { top, bottom } = line.el.getBoundingClientRect(), page = place.scroll.getBoundingClientRect(), by = (top + bottom) / 2 - (page.top + 0.56 * page.height);
    if (top < page.top + 80 || bottom > page.bottom - 30) way.by(by);
    after(light, () => line.light());
    return true;
  }
  brain.onpick = (id) => goTo(id, 260);
  place.cover = (at, kind) => (at > 0.999 && kind !== 'sheet' ? brain.hide() : brain.show());

  function filter() {
    let found = 0;
    const matches = search ? facts.filter((fact) => fits(fact, search)) : null;
    brain.facts(facts, { matches });
    for (const { file, rows, add, el: whole } of groups) {
      let here = 0;
      for (const fact of facts) if (fact.file === file) { const yes = !search || fits(fact, search); rows.get(fact.id)?.show(yes); here += Number(yes); }
      add.show(!search);
      whole.classList.toggle('quiet', Boolean(search) && !here);
      found += here;
    }
    if (search && !found) nothing.textContent = `Nothing with “${search}”.`;
    nothingBox.show(search && !found);
  }
  seek.input.addEventListener('input', () => { search = seek.value.trim(); among.now?.shut(); filter(); });

  function show(state, before) {
    if (!state.memory) return state.link === 'offline' ? area.show('away', () => unreachable(app, `what ${app.name} remembers`)) : area.show('pending', () => pending(4));
    ({ facts } = state.memory);
    const open = among.now, lost = open?.fact && !facts.some((fact) => fact.id === open.fact.id) && !renamed(before?.memory?.facts ?? [], facts) && open.words();
    const fresh = groups.flatMap(({ file, rows }) => rows.show(facts.filter((fact) => fact.file === file)).map((id) => rows.get(id)));
    if (before?.memory && state.changes !== before.changes) for (const line of fresh) line.light();
    // Somebody forgot the line that is being changed here. The new words are not lost.
    if (lost) app.toast('That line was forgotten on another phone.', { action: 'Keep mine', onaction: () => hub.addFact(open.fact.file, lost) });
    area.show('list', all);
    seekBox.show(facts.length > MANY || search); full.show(state.memory.full);
    known.textContent = remembers(facts.length, Boolean(app.stage), app.name);
    filter();
    if (wanted) {
      const id = wanted;
      wanted = null;
      if (goTo(id, 520)) brain.choose(id); else app.toast('That line was changed or forgotten in the meantime.');
    }
  }
  place.keep(hub.watch((state, before) => { if (state === before || state.memory !== before.memory || state.link !== before.link) show(state, state === before ? null : before); }), ...groups.map(({ rows }) => rows.end), way.end, () => brain.remove(), seekBox.end, full.end, nothingBox.end);
  return place;
}

/** A field in place of a line. done(text) saves it and gives a Result. */
function editor({ label, value = '', placeholder, note, save, done, more, close }) {
  const input = field({ label, value, placeholder, lines: 1, maxlength: String(MAX.fact), enterkeyhint: 'done' });
  const left = el('small.left', { 'aria-live': 'polite' }), keep = button(save, submit, 'small white');
  input.querySelector('label').append(left);
  function fit() {
    const { input: box } = input, room = MAX.fact - box.value.length;
    box.style.height = '0'; box.style.height = `${box.scrollHeight}px`;
    left.textContent = room > 40 ? '' : `${room} left`;
    keep.disabled = !box.value.trim();
  }
  async function submit() {
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) return input.error('Write something first.');
    if (text === value) return close();
    keep.disabled = true;
    const result = await done(text);
    keep.disabled = false;
    if (result.ok) close(); else input.error(result.error);
  }
  input.input.addEventListener('input', fit);
  input.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submit(); }
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  const whole = el('div.inside', {}, input, note && el('p.soft.small-text', {}, note), actions(keep, more, button('Cancel', close, 'small quiet')));
  queueMicrotask(fit);
  return { el: whole, focus: input.input, input, get changed() { const text = input.value.trim(); return text && text !== value ? text : ''; }, set(text) { value = text; input.value = text; fit(); } };
}

function factRow(app, among, first, brain) {
  const { hub } = app;
  let fact = first;
  const line = row({ title: fact.text, text: saidOn(fact), onclick: () => {} });
  line.querySelector('.go').replaceChildren(icon('pencil', 19));
  const [title, date] = line.querySelectorAll('b, small');
  async function forget() {
    const result = await hub.forgetFact(fact.id);
    if (!result.ok) { app.toast(result.error, { bad: true }); return false; }
    undoable(app, 'Forgotten.');
    return true;
  }
  const mine = living(line, {
    among, swap: true, swipe: { icon: 'trash', text: 'Forget', run: forget, buzz: app.device.buzz },
    // The light of the opened line shows where it is kept.
    inside: (row_) => (brain.choose(fact.id), Object.assign(editor({
      label: 'Edit', value: fact.text, note: reminds(fact), save: 'Save', more: button('Forget', forget, 'small'), close: () => row_.shut(),
      async done(text) { const result = await hub.editFact(fact.id, text); if (result.ok) undoable(app, 'Changed.'); return result; },
    }), { shut: () => brain.choose(null) })),
  });
  Object.defineProperty(mine, 'fact', { get: () => fact });
  mine.words = () => mine.content?.changed;
  mine.update = (now) => {
    fact = now;
    title.textContent = fact.text; date.textContent = saidOn(fact);
    if (mine.content && !mine.content.changed) mine.content.set(fact.text);
  };
  return mine;
}

function adding(app, among, { file, add, hint }) {
  const line = row({ title: add, onclick: () => {} });
  line.classList.add('add');
  line.querySelector('.go').replaceChildren(icon('plus', 20));
  return living(line, {
    among, swap: true,
    inside: (row_) => editor({ label: add, placeholder: hint, save: 'Add', close: () => row_.shut(), async done(text) { const result = await app.hub.addFact(file, text); if (result.ok) undoable(app, `${app.name} remembers that now.`); return result; } }),
  });
}
