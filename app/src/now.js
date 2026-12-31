// The first screen: is everything all right, what is not, and one button for it. The server finds all of it with plain code, so nobody has to choose an AI first.
import { after } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { called } from './called.js';
import { compose } from './compose.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { bar, button, field, group, row } from './parts.js';
import { round } from './screens.js';

const AGAIN_MS = 60_000, MB = 1_000_000, GB = 1_000_000_000, DAY = 86_400_000;

const plural = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
export const sizeText = (bytes) => (bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / MB))} MB`);
/** "just now", "5 minutes" or "3 hours". Pure. */
export function sinceText(ms) {
  const minutes = Math.floor(ms / 60_000);
  return minutes < 1 ? 'just now' : minutes < 90 ? plural(minutes, 'minute') : minutes < 48 * 60 ? plural(Math.round(minutes / 60), 'hour') : plural(Math.floor(minutes / 1440), 'day');
}
/** The large words. Pure. @param {{ problems: { bad: boolean }[] }|null} now */
export const titleOf = (now) => {
  if (!now) return 'Looking around';
  const bad = now.problems.filter((one) => one.bad).length;
  return !bad ? 'Everything works.' : bad === 1 ? 'One thing needs you.' : `${bad} things need you.`;
};
/** What stands under the name of a website. Pure. */
export function siteLine({ up, since, ms, why, ends }, at) {
  if (up === null) return 'I am looking';
  if (!up) return `Down${since && at - since >= 60_000 ? ` for ${sinceText(at - since)}` : ''}. ${why ?? ''}.`.replace(/\. \.$/, '.');
  return ends && ends - at < 14 * DAY ? `Works. Its certificate ends in ${sinceText(Math.max(DAY, ends - at))}` : `Works${ms !== undefined ? `, answers ${ms < 100 ? 'at once' : `in ${(ms / 1000).toFixed(1)} s`}` : ''}`;
}

export function now(app) {
  const { hub } = app, chat = () => app.go('chat'), server = () => app.called();
  const top = bar(app, { seat: 0, ends: [round('menu', 'Menu', () => app.go('menu')), round('chat', 'Messages', chat)] });
  const words = el('h1', { tabindex: '-1' }, titleOf(null)), facts = el('p', { role: 'status' }, ' ');
  const wrong = el('div.wrong-now'), later = group({ title: 'Can wait' }), watched = group({ title: 'I watch' }), foot = el('div.foot-now');
  const screen = el('section.screen.home.now', { 'aria-label': 'Now' }, top,
    el('div.scroll', {}, el('div.orb'), el('div.greet', {}, words, facts), wrong, el('div.stuff', {}, watched, later)), foot);

  // A finger that held "Hold to restart" is still down when the card is gone, and lets go over whatever lies there now.
  let came = false;
  screen.addEventListener('pointerdown', () => { came = true; }, true);
  screen.addEventListener('click', (event) => { if (event.detail && !came) { event.preventDefault(); event.stopPropagation(); } came = false; }, true);

  let view = null, busy = new Set(), shown = '';
  const state = () => hub.state.last.now ?? null;

  // ---- What is wrong ----
  function card(problem) {
    const { id, title, note, fix, how, looks, site } = problem, waiting = busy.has(id);
    const act = fix ? button(fix, () => start(problem), 'small white') : how ? button('Show me how', () => explain(problem), 'small white') : looks ? button('Show what is big', () => big(problem), 'small white') : site ? button('Open it', () => open(site), 'small white') : null;
    if (act && waiting) act.wait(loader('run', { label: 'Working', size: 30 }));
    return el('article.problem', {}, el('i.tile.bad', { 'aria-hidden': 'true' }, icon('warn', 24)), el('div.words', {}, el('b', {}, title), note && el('small', {}, note)), act);
  }
  const open = (id) => { const one = view.sites.find((site) => site.id === id); if (one) globalThis.open(one.address, '_blank', 'noopener'); };
  function start({ id }) { busy.add(id); shown = ''; show(); if (!hub.tell({ type: 'fixNow', id })) { busy.delete(id); shown = ''; show(); app.toast(`${called(hub.state.hubName, { start: true })} cannot be reached.`, { bad: true }); } }
  function explain({ title, how, id }) {
    const copy = button('Copy', async () => { if (!(await app.device.copy(how))) return app.toast('Copying is not allowed here. Hold the text to select it.', { bad: true }); app.device.buzz('done'); copy.say('Copied'); after(1600, () => copy.say('Copy')); });
    const sheet = app.sheet({ title, kind: 'leaf', children: [
      el('p.soft', {}, `I may not change this on ${server()} myself. Type this there:`), el('code.typed', { tabindex: '0' }, how), copy,
      id.startsWith('service:') && el('p.note', {}, 'To let me do it with one tap next time, name the service when you install me. The guide shows how.'), button('Close', () => sheet.close(), 'plain')] });
  }
  function big({ id, title }) {
    const list = el('div.rows', {}, el('p.soft.big-wait', {}, 'I am adding it up. This can take a minute.'));
    const sheet = app.sheet({ title, kind: 'leaf', children: [el('p.soft', {}, 'These folders take the most room. I only looked, nothing was changed.'), list, button('Close', () => sheet.close(), 'plain')] });
    const off = hub.hear('big', (told) => { if (told.id !== id) return; list.replaceChildren(...(told.list.length ? told.list.map(({ path, size }) => row({ icon: 'folder', title: path, end: sizeText(size) })) : [el('p.soft.big-wait', {}, 'I could not read the folders there.')])); });
    sheet.closed.then(off);
    hub.tell({ type: 'whatIsBig', id });
  }

  // ---- What it watches ----
  function add() {
    const address = field({ label: 'Its address', placeholder: 'example.com', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', enterkeyhint: 'go', hint: 'A website, a shop, or a service at home such as http://192.168.1.20:8096', onenter: () => save() });
    const go = button('Watch it', () => save()), sheet = app.sheet({ title: 'What should I watch?', kind: 'leaf', children: [address, go, button('Not now', () => sheet.close(), 'plain')] });
    async function save() {
      if (!address.value.trim()) return address.error('Write the address.');
      go.wait(loader('bee', { label: 'Looking', size: 44 }));
      const { ok, error } = await hub.change({ type: 'addSite', address: address.value.trim() }, 'now', 'site');
      go.wait(null);
      if (!ok) return address.error(error);
      app.device.buzz('done'); sheet.close(); app.orb.happy();
    }
    sheet.arrived.then(() => address.input.focus({ preventScroll: true }));
  }
  function site(one) {
    const { id, name, up } = one, line = row({ icon: 'globe', title: name, text: siteLine(one, view.at), onclick: () => {
      const sheet = app.sheet({ title: name, kind: 'leaf', children: [el('p.soft', {}, `${siteLine(one, view.at).replace(/\.$/, '')}. I look every five minutes, and tell you when it stops working and when it works again.`),
        button('Open it', () => { sheet.close(); open(id); }), button('Stop watching it', async () => { const { ok, error } = await hub.change({ type: 'removeSite', id }, 'now', 'site'); sheet.close(); if (!ok) app.toast(error, { bad: true }); }, 'plain')] });
    }, more: false, end: el(`i.lamp${up === null ? '' : up ? '.good' : '.bad'}`, { 'aria-hidden': 'true' }) });
    return line;
  }

  // ---- Everything ----
  function show() {
    view = state();
    const print = JSON.stringify([view && { ...view, at: 0 }, [...busy], hub.state.hubName]);
    if (view) facts.textContent = `${view.facts.join(', ')}. Checked ${sinceText(Math.max(0, Date.now() + hub.state.ahead - view.at)).replace(/^(?!just)(.*)$/, '$1 ago')}.`;
    if (print === shown) return;
    const first = !shown || !view; shown = print;
    words.textContent = titleOf(view);
    screen.classList.toggle('trouble', Boolean(view?.problems.some(({ bad }) => bad)));
    if (!view) return;
    const [bad, soon] = [true, false].map((is) => view.problems.filter((one) => one.bad === is));
    wrong.replaceChildren(...bad.map(card)); wrong.hidden = !bad.length;
    later.hidden = !soon.length;
    later.querySelector('.rows').replaceChildren(...soon.map((one) => row({ icon: 'clock', title: one.title, text: one.note, onclick: one.how ? () => explain(one) : one.fix ? () => start(one) : one.looks ? () => big(one) : undefined })));
    watched.querySelector('.rows').replaceChildren(
      row({ icon: 'server', title: called(hub.state.hubName, { start: true }), text: 'Disk, memory, services, certificates, updates', end: el(`i.lamp${bad.some((one) => !one.site) ? '.bad' : '.good'}`, { 'aria-hidden': 'true' }) }),
      ...view.sites.map(site), row({ icon: 'plus', title: 'Watch a website', text: view.sites.length ? undefined : 'Yours, a shop, or a service at home', onclick: add, more: false }));
    if (first && !bad.length && !app.demo) app.orb.happy();
  }

  // ---- Below: telling this phone, and the chat once there is an AI ----
  let composer = null;
  const ring = el('div');
  function below() {
    const ready = hub.state.settings?.ready;
    if (ready && !composer) composer = compose(app, { onsend: chat, talk: 'full' });
    foot.replaceChildren(...[ring, ready ? composer.note : null, ready ? composer : null].filter(Boolean));
    if (ready) composer.show();
  }
  let gone = false, offRing = null;
  import('./push.js').then(({ ringing, homeScreen, httpsWay }) => {
    if (gone) return;
    const box = ringing(app);
    offRing = box.follow(({ on, why }) => {
      const way = { home: homeScreen, https: httpsWay }[why];
      ring.replaceChildren(...(on || !['none', 'home', 'https'].includes(why) ? [] : [button('Tell me when something breaks', async () => {
        if (way) return way(app);
        const { ok, error } = await box.turnOn();
        if (ok) app.toast('This phone rings when something breaks.'); else if (error) app.toast(error, { bad: true });
      }, hub.state.settings?.ready ? 'plain' : 'wide')]));
    });
  }).catch(() => {});

  const look = () => { if (hub.state.link === 'online') hub.tell({ type: 'getNow' }); };
  const offs = [
    hub.follow(({ link }) => link, look), hub.follow(({ last }) => last.now, show), hub.follow(({ settings }) => settings?.ready, below),
    hub.hear('fixed', ({ id, ok, text }) => { busy.delete(id); shown = ''; show(); app.toast(text, { bad: !ok, seconds: 6 }); if (ok) app.orb.happy(); }),
    hub.hear('settingsError', ({ about, error }) => { if (about !== 'fix') return; busy.clear(); shown = ''; show(); const [waiting] = hub.state.cards; if (waiting) app.cards.show(waiting.id); else app.toast(error, { bad: true }); }),
  ];
  const timer = setInterval(() => { if (!document.hidden) look(); }, AGAIN_MS);
  return {
    el: screen, orb: screen.querySelector('.orb'), focus: words,
    show() { composer?.show(); look(); }, hide() {},
    remove() { gone = true; clearInterval(timer); offs.forEach((off) => off()); offRing?.(); composer?.end(); top.end(); },
  };
}
