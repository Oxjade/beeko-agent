// A service of others on its page: the ones that Beeko knows by name, what its tools do, and what happens when it is down.
import { loader } from '../../../look/signs.js';
import { el } from '../dom.js';
import { button, group, row, toggle } from '../parts.js';
import { picks } from './choose.js';
import { tellError, tries, under } from './leaf.js';
import { list, living, oneOpen } from './living.js';
import { isProgram, LOOK, named, sortOf, waits } from './parts/connect.js';

/** One thing that a tool asks for, as the server writes it: "- repo (text, needed): Repository name". A text of a stranger could look like that too, and then it is only shown in another form. */
const ASKED = /^- ([^\s(]+) \((text|whole number|number|true or false|list of [\w ]+|one of [^()]*|as this schema: .*?)(, needed)?\)(?:: (.+))?$/;
/** What a tool says about itself: its words, and what it asks for. Every letter that the AI reads is in one of them. Pure.
 *  @param {string} [text] @returns {{ words: string[], asks: { name: string, kind: string, needed: boolean, about: string }[] }} */
export function saidBy(text = '') {
  const lines = text.split('\n'), asks = [];
  for (let found; lines.length > 1 && (found = ASKED.exec(lines.at(-1))); lines.pop()) asks.unshift({ name: found[1], kind: found[2], needed: Boolean(found[3]), about: found[4] ?? '' });
  return { words: lines, asks };
}

/** The tools of a service in the order of what they can do: [sort, heading, note, the note while Beeko may only look]. */
const SORTS = [
  ['reads', 'Look things up', 'The service says that these change nothing. Beeko asks you before the first time. Then you can allow it for always.'],
  ['changes', 'Change things', 'Beeko asks you each time.', 'Beeko does not use these while it may only look.'],
  ['deletes', 'Delete or end things', 'Beeko asks you each time, and you hold the button for it.', 'Beeko does not use these while it may only look.'],
  ['odd', 'Left out', 'The words of this service give Beeko orders here, and do not only say what the tool does. That can be a trick, so Beeko leaves it out. You can switch it on yourself.'],
];

/** @param {{ app: any, now: () => string|null, find: () => any, all: () => any[], change: Function, mine: Function, connect: Function, secret: Function, offs: Function[], icon: string }} page   what connection.js has */
export function known(page) {
  const { app, all, connect, secret, offs, icon } = page, among = oneOpen(), last = app.hub.state.last.connections;
  const isNew = (one) => !all().some(({ name }) => name === one.name);
  const line = (one, inside) => { const made = living(row({ icon, title: one.name, text: one.text, onclick: () => {}, more: true }), { among, inside }); offs.push(made.end); return made.el; };
  const names = (last?.known ?? []).filter(isNew).map((one) => line(one, () => {
    const add = button('Check and connect', () => save()), key = one.way === 'key' && secret('Key', { hint: `It stays on ${app.called()}. The AI service never gets it.`, onenter: () => save() });
    function save() {
      if (key) { key.error(); if (!key.value.trim()) { key.error('Enter the key.'); return void key.input.focus(); } }
      connect(add, { kind: 'tools', tested: one.id, ...(key && { password: key.value.trim() }) }, { checks: `Checking ${one.name}`, ...(key && { at: () => key }) });
    }
    const at = one.page && el('a', { href: `https://${one.page}`, target: '_blank', rel: 'noopener noreferrer' }, one.page);
    return { el: el('div.inside', {}, el('p.soft', {}, ...(key ? ['Make a key at ', at, '. Give it only what Beeko may see and do, then paste it here.'] : [`You sign in at ${one.name}. ${app.name} never sees your password there.`])), key, add), focus: key?.input };
  }));
  const tried = (last?.tested ?? []).filter(isNew).map((one) => line(one, () => {
    const add = button('Check and connect', () => connect(add, { kind: 'tools', tested: one.id }, { checks: `Getting ${one.name}` }));
    return { el: el('div.inside', {}, el('p', {}, `It runs on ${app.called()}, apart from the files of ${app.name}. You are asked before it is used.`), add) };
  }));
  return [
    names.length > 0 && group({ title: 'Known services', note: 'Nobody has tried these with Beeko and a real account yet. Their addresses come from their own pages.' }, ...names),
    tried.length > 0 && group({ title: 'Tried with Beeko' }, ...tried),
  ];
}

/** Rows of tools, below one heading for each sort. make(tool) gives a living row. */
function sorted(app, make, key) {
  const all = SORTS.map(([sort, title, note, held]) => { const box = group({ title, note: named(app, note) }); box.classList.add('tools'); return { sort, note, held, box, small: box.querySelector('.note'), rows: list({ box: box.querySelector('.rows'), make, key }) }; });
  return {
    el: el('div.stack', {}, all.map(({ box }) => box)),
    show(tools, may) { for (const { sort, note, held, box, small, rows } of all) { const mine = tools.filter((tool) => sortOf(tool) === sort); box.hidden = !mine.length; small.textContent = named(app, may === 'read' && held || note); rows.show(mine); } },
    end() { for (const { rows } of all) rows.end(); },
  };
}

/** The page of a service that is there: what waits for a yes, what Beeko may do, what the person could say, and all tools. */
export function tools({ app, now, find, change, mine, offs, icon }) {
  const among = oneOpen(), { hub } = app;
  const part = (title, text) => el('div', {}, el('small', {}, title), el('p', {}, text));
  /** All that a tool says about itself. The AI reads the same words. */
  function about({ text, title, was, state, name, always }) {
    if (state === 'changed' && was) return [part('Now', text), part('Before', was)];
    const { words, asks } = saidBy(text), more = words.slice(1).join('\n');
    const again = always && button('Ask again', async () => { again.disabled = true; if (tellError(app, await hub.removeAllowed(always))) { app.toast(`${app.name} asks you again before it does that.`); hub.tell({ type: 'getConnections' }); } else again.disabled = false; }, 'small');
    return [
      more && el('p', {}, more),
      asks.length > 0 && el('div.asked', {}, el('small', {}, 'It asks for'), asks.map(({ name: asked, kind, needed, about: means }) => el('p', {}, means || asked, el('small', {}, `${means ? `${asked}, ` : ''}${kind}${needed ? '' : ', can be left out'}`)))),
      !more && !asks.length && el('p', {}, 'It says nothing more.'), title.toLowerCase().replace(/[^a-z0-9]+/g, '') !== name.toLowerCase().replace(/[^a-z0-9]+/g, '') && el('small', {}, `There it is called ${name}.`),
      always && el('div.actions', {}, el('small', {}, 'You allowed this for always, with words that you wrote yourself.'), again),
    ].filter(Boolean);
  }
  const said = (line, make) => living(line, { among, inside() { const box = el('div.inside.about-tool'), fill = () => box.replaceChildren(...make()); fill(); return { el: box, fill }; } });
  let many = false, begun = false, right = null;

  // What waits for the person.
  const warn = el('p.warning', {}), agree = button('Agree to this tool', async () => {
    const waiting = waits(find()), out = waiting.every(({ odd }) => odd), words = out ? `${app.name} leaves ${many ? 'them' : 'it'} out.` : `${app.name} can use ${many ? 'them' : 'it'} now.`;
    agree.wait(loader('bee', { label: 'Saving', size: 44 }));
    const done = tellError(app, await change({ id: now(), accept: true }, mine((one) => !waits(one).length)));
    agree.wait(null);
    if (done) { app.device.buzz('done'); app.toast(words); }
  });
  const fresh = sorted(app, (tool) => {
    let is = tool;
    const line = row({ title: tool.title, text: ' ', onclick: () => {}, more: true }), small = line.querySelector('small'), before = under(line), it = said(line, () => about(is));
    it.update = (next) => {
      is = next;
      const [text] = saidBy(next.text).words, [was] = saidBy(next.was).words, changed = next.state === 'changed', same = was === text;
      small.textContent = changed && !same ? `Now: ${text}` : text;
      before.textContent = !changed ? 'New since you connected it.' : same ? 'It now asks for other things than before.' : was ? `Before: ${was}` : 'It said something else before.';
      before.hidden = !changed && !begun;
      it.content?.fill();
    };
    it.update(tool);
    return it;
  }, (tool) => tool.name), news = el('div.stack.fields', {}, warn, fresh.el, agree);

  // What it may do, and what it has.
  const rights = el('div'), could = el('section.group', {}), used = sorted(app, (tool) => {
    let is = tool;
    const waiting = tool.state !== 'ok', flip = tool.state !== 'taken' && toggle({ label: tool.title, on: tool.on, async onchange(on) {
      const wanted = waiting && on ? { accept: true } : { on }, result = await change({ id: now(), tool: tool.name, ...wanted }, mine((one) => one.tools?.some((other) => other.name === tool.name && other.on === on)));
      tellError(app, result); return result;
    } });
    const line = row({ title: tool.title, text: ' ', ...(flip && { onclick: () => {}, end: flip, more: true }) }), always = under(line, 'Always allowed'), it = flip ? said(line, () => about(is)) : living(line);
    it.update = (next) => { is = next; if (flip) flip.on = next.on; it.el.classList.toggle('off', !next.on); line.querySelector('small').textContent = saidBy(next.text).words[0]; always.hidden = !next.always; it.content?.fill(); };
    it.update(tool);
    return it;
  }, (tool) => `${tool.name} ${tool.state}`);
  offs.push(fresh.end, used.end);

  return { el: el('div.stack', {}, news, rights, could, used.el), fit(one) {
    const waiting = waits(one), changed = waiting.some(({ state }) => state === 'changed'), rest = (one.tools ?? []).filter((tool) => !waiting.includes(tool)), out = waiting.length > 0 && waiting.every(({ odd }) => odd);
    many = waiting.length > 1; begun = changed || rest.some(({ state }) => state === 'ok');
    news.hidden = !waiting.length; warn.className = begun ? 'warning' : 'soft';
    if (waiting.length) {
      warn.textContent = !begun ? `Look at what ${many ? 'its tools do' : 'its tool does'}, in the words of ${one.name}. ${app.name} does not use ${many ? 'them' : 'it'} until you agree. When ${many ? 'one of them' : 'it'} changes later, you are asked again.` : `${one.name} ${changed ? 'changed' : 'has'} ${many ? `${waiting.length} ${changed ? '' : 'new '}tools` : changed ? 'a tool' : 'a new tool'}. ${app.name} does not use ${many ? 'them' : 'it'} until you agree.`;
      agree.say(out ? `Leave ${many ? 'them' : 'it'} out` : many ? 'Agree to these tools' : 'Agree to this tool');
      fresh.show(waiting);
    }
    const does = new Set((one.tools ?? []).map(sortOf)), both = begun && does.has('reads') && (does.has('changes') || does.has('deletes'));
    if (both && !right) { const title = `What ${app.name} may do`; right = picks({ label: title, options: LOOK.map(([may, name, text]) => [may, name, named(app, text)]), value: one.may, async onchange(may) { tellError(app, await change({ id: now(), may }, mine((other) => other.may === may))); right.set(find()?.may); } }); rights.append(group({ title }, right)); }
    rights.hidden = !both; right?.set(one.may);
    could.hidden = !begun || Boolean(one.problem || one.away); if (!could.childElementCount) could.append(el('h2', {}, 'Things to ask'), tries(app, (one.asks?.length ? one.asks : [`What can you do with ${one.name}?`]).map((text) => [icon, text])));
    used.show(rest, one.may);
  } };
}

/** It did not answer the last time. Nothing is lost by that, and the person can have it asked again. */
export function away({ app, now, change, mine }) {
  const words = el('p.warning', {}), go = button('Try again', async () => {
    go.wait(loader('bee', { label: 'Asking again', size: 44 }));
    const { ok, error, said } = await change({ id: now(), look: true }, mine((one) => !one.away));
    go.wait(null);
    if (ok) app.toast('It answers again.'); else app.toast(said ? 'It still does not answer.' : error, { bad: true });
  });
  return { el: el('div.stack.fields', {}, words, go), fit(one) { words.textContent = `${one.away} ${app.name} cannot use its tools until it is back. ${isProgram(one) ? '' : 'What you decided about them stays.'}`.trim(); } };
}
