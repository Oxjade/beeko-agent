// Settings: this phone, the AI service, permissions, names and voice.
import version from '../../package.json' with { type: 'json' };
import { MAX } from '../../../shared/protocol.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { certain, setUpSheet } from '../lock.js';
import { button, field, group, pending, row, toggle } from '../parts.js';
import { round } from '../screens.js';
import { able, learn } from '../sign.js';
import { actions, changing, goTo, leaf, tellError, under, unreachable } from './leaf.js';
import { list, living, oneOpen } from './living.js';
import { disconnect } from './phones.js';
import { reveal } from './room.js';
import { voiceLine } from './voice-words.js';
import { allowedIcon, allowedLine, namesLines, service } from './words.js';

const FEW = 4; // So many permissions are shown before "Show all".

export function settings(app) {
  const { hub } = app, among = oneOpen(), area = changing(), offs = [];
  const keep = (...more) => offs.push(...more);
  // This phone comes first, above everything that holds words of the server: another machine sends people here for the code, and the first row with that title has to be the true one.
  const place = leaf(app, 'Settings', { load: () => hub.loadAllowed() }, phonePart(app, keep), area.el, el('div.stack', {}, morePart(app), voicePart(app, keep), chatPart(app), aboutPart(app)));
  let computer = null;
  place.keep(hub.watch((state, before) => {
    if (!state.settings) return state.link === 'offline' ? area.show('away', () => unreachable(app, 'the rest')) : area.show('pending', () => pending(4));
    if (!computer) { computer = computerPart(app, among); offs.push(computer.end); }
    if (state === before || state.settings !== before.settings || state.allowed !== before.allowed || state.jobs !== before.jobs) computer.show(state);
    area.show('all', computer.el);
  }), () => offs.forEach((off) => off?.()));
  return place;
}

/** Everything the server keeps, so it is the same on every phone. */
function computerPart(app, among) {
  const { hub } = app, now = () => hub.state.settings, shows = [], ends = [];
  const set = async (options) => { const result = await hub.setOptions(options); tellError(app, result); return result; };
  /** A row that opens, with a second line that follows the settings. */
  const opens = ({ icon: name, title, text, end, inside }) => {
    const line = row({ icon: name, title, text: ' ', onclick: () => {}, end, more: true }), small = line.querySelector('small');
    const mine = living(line, { among, inside });
    shows.push(() => { small.textContent = text(now()); mine.content?.fill?.(); });
    return mine;
  };

  // ---- The AI service. It is chosen on the same page as at the very beginning ----
  const aiLine = row({ icon: 'spark', title: ' ', text: ' ', onclick: () => app.go('ai') }), ai = living(aiLine), [aiName, aiPlace] = aiLine.querySelectorAll('b, small');
  shows.push(({ settings: all }) => { aiName.textContent = all.model || 'Choose an AI service'; aiPlace.textContent = service(all, app.demo); });
  const think = toggle({ label: 'Think longer', onchange: (on) => set({ thinking: on }) });
  const noteText = el('p.warning'), note = reveal(noteText, { above: 10 });
  shows.push(({ settings: all }) => { think.on = all.thinking; if (all.note) noteText.textContent = all.note; note.show(all.note); });
  ends.push(note.end);

  // ---- Permissions ----
  const mayTitle = () => `What ${app.name} may do without asking`, may = group({ title: mayTitle() }), mayBox = may.querySelector('.rows');
  const nothing = living(row({ icon: 'lock', title: 'Nothing yet', text: ' ' }));
  const rest = living(row({ icon: 'next', title: 'Show all', onclick: () => { whole = true; showAllowed(hub.state.allowed); } }));
  let whole = false;
  mayBox.append(nothing.el, rest.el);
  const allowed = list({ box: mayBox, make(entry) {
    const stop = round('close', `Ask again before: ${entry.label}`, async () => { stop.disabled = true; if (tellError(app, await hub.removeAllowed(entry.id))) app.toast(`${app.name} asks you again before it does that.`); stop.disabled = false; });
    return living(row({ icon: allowedIcon(entry.kind), title: entry.label, text: allowedLine(entry), end: stop }));
  } });
  function showAllowed(entries) {
    const few = !entries ? [] : whole || entries.length <= FEW + 1 ? entries : entries.slice(0, FEW);
    allowed.show(few);
    nothing.show(entries?.length === 0);
    rest.show(Boolean(entries) && few.length < entries.length);
    rest.line.querySelector('b').textContent = `Show all ${entries?.length ?? ''}`;
  }
  shows.push((state) => { may.querySelector('h2').textContent = mayTitle(); nothing.line.querySelector('small').textContent = `When ${app.name} asks you for something, you can choose to always allow it.`; first.querySelector('h2').textContent = `When ${app.name} writes first`; showAllowed(state.allowed); });

  // When Beeko writes first has its own page. People look for the quiet hours here.
  const first = group({ title: `When ${app.name} writes first` }, living(row({ icon: 'sleep', title: 'Quiet hours', text: 'Also the morning brief and check-ins', onclick: () => app.go('schedules', { at: 'quiet' }) })).el);

  // ---- Names ----
  const names = opens({ icon: 'person', title: ' ', text: (all) => namesLines(all.names).text, inside(row_) {
    const person = field({ label: 'Your name', value: now().names.person, autocomplete: 'given-name', maxlength: String(MAX.name), onenter: () => beeko.input.focus() });
    const beeko = field({ label: 'The name of your agent', value: now().names.beeko, autocomplete: 'off', maxlength: String(MAX.name), onenter: () => save() });
    async function save() {
      if (!beeko.value.trim()) return beeko.error('Enter a name.');
      if ((await set({ names: { person: person.value.trim(), beeko: beeko.value.trim() } })).ok) { app.orb.happy(); row_.shut(); }
    }
    return { el: el('div.inside', {}, person, beeko, actions(button('Save', save, 'small white'))) };
  } }), agent = names.line.querySelector('b');
  shows.push(({ settings: all }) => { agent.textContent = namesLines(all.names).title; });

  return {
    el: el('div.stack', {},
      el('div.stack.tight', {}, group({ title: 'AI service' }, ai.el, living(row({ icon: 'brain', title: 'Think longer', text: 'Slower, and better at hard questions', end: think })).el), note.el),
      may, first, group({ title: 'Names' }, names.el)),
    show(state) { for (const one of shows) one(state); },
    end() { ends.forEach((off) => off()); allowed.end(); },
  };
}

/** Beeko can do much more than watch. Whoever wants that turns it on here, on this phone. */
function morePart(app) {
  const all = toggle({ label: 'Show everything', on: app.prefs.get('all'), onchange: (on) => { app.prefs.set('all', on); app.toast(on ? 'Mail, calendar, websites, memory and more are in the menu now.' : 'The menu is short again.'); } });
  return group({ title: `What ${app.brand.name} shows` }, living(row({ icon: 'spark', title: 'Show everything', text: 'Mail, calendar, memory, skills and other machines', end: all })).el);
}

/** Everything about the voice has its own page. */
function voicePart(app, keep) {
  const line = row({ icon: 'sound', title: 'Voice', text: ' ', onclick: () => app.go('voice') }), small = line.querySelector('small');
  const show = () => { small.textContent = voiceLine(app.hub.state.settings?.voice, app.prefs.get('speed')); };
  keep(app.hub.follow((state) => state.settings?.voice, show), app.prefs.follow('speed', show));
  return group({ title: 'Voice' }, living(line).el);
}

/** The chat is the same on every phone, so it does not belong to this one. */
function chatPart(app) {
  async function clear() {
    if (!(await app.sure({ title: 'Clear the whole chat?', text: `It is deleted on ${app.called({ whole: true })} and on every phone. This cannot be undone. What ${app.name} remembers stays.`, yes: 'Clear chat' }))) return;
    if (tellError(app, await app.hub.clear())) app.toast('The chat is empty.');
  }
  return group({ title: 'Chat' }, living(row({ icon: 'trash', title: 'Clear the chat', text: `On ${app.called()} and on every phone`, onclick: clear, more: false })).el);
}

function phonePart(app, keep) {
  const { prefs, device } = app;
  const lock = toggle({ label: 'Ask for your fingerprint, face or PIN', on: prefs.get('lock'), async onchange(on) {
    // Someone else who holds the phone must not be able to switch it off.
    const wrong = on ? '' : await certain(app, 'Stop asking');
    if (wrong) app.toast(wrong, { bad: true }); else prefs.set('lock', on);
    return !wrong;
  } });
  const line = row({ icon: 'finger', title: ' ', text: ' ', end: lock }), guard = living(line), [name, text] = line.querySelectorAll('.words b, .words small');
  const start = living(row({ icon: 'finger', title: 'Use your fingerprint', text: 'For important things, and to open the app', onclick: () => setUpSheet(app).then(look), more: false }));
  const code = !app.demo && living(row({ icon: 'key', title: 'This phone\'s code', text: 'For another machine that asks for it', onclick: () => app.go('code') }));
  const end = living(row({ icon: 'phone', title: app.demo ? 'End the demo' : 'Disconnect this phone', onclick: () => disconnect(app), more: false }));
  const none = el('p.note', { hidden: true });
  /** The server wants the finger key for serious things as soon as it knows one, whatever the switch says. It only decides about the door. */
  const words = () => { text.textContent = prefs.get('lock') ? 'After 5 minutes away, and before serious things' : able.finger ? 'Only before serious things' : 'Off'; };
  async function look() {
    const by = await device.lock();
    await learn();
    name.textContent = able.finger && !by ? 'Ask for your fingerprint, face or PIN' : { finger: 'Ask for your fingerprint', face: 'Ask for your face', code: 'Ask for your phone code' }[by] ?? '';
    words();
    guard.show(Boolean(by) || able.finger);
    start.show(!app.demo && !able.finger && !able.cannot && app.hub.state.abilities.length > 0);
    none.textContent = app.demo || by || able.finger || !able.cannot ? '' : able.cannot === 'page'
      ? `On this page ${app.brand.name} cannot ask for your finger. Serious things need a long press. Use the phone app, or set up a domain. This page does not close itself when you are away either.`
      : `This device has nothing that ${app.brand.name} can ask for, such as a fingerprint or a PIN. Serious things need a long press, and the app does not close itself when you are away.`;
    none.hidden = !none.textContent;
  }
  guard.show(false); start.show(false); look();
  keep(prefs.follow('lock', (on) => { lock.on = on; words(); }), prefs.follow('finger', () => look()));
  const all = group({ title: 'This phone' }, code && code.el, guard.el, start.el, end.el);
  all.append(none);
  return all;
}

function aboutPart(app) {
  const link = (name, title, text, address) => { const line = row({ icon: name, title, text, onclick: () => goTo(address), more: true }); line.querySelector('.go').replaceChildren(icon('open', 18)); line.querySelector('.hit').setAttribute('role', 'link'); return living(line).el; };
  const about = row({ icon: 'info', title: app.brand.name, text: `Version ${version.version}` }), update = under(about);
  update.textContent = app.hub.state.update; update.hidden = !update.textContent;
  return group({ title: 'About' }, living(about).el,
    app.free && link('link', 'The code', 'Free and open for everyone', app.brand.repo),
    link('book', 'Parts by other people', 'What this app is built with, and its licences', 'licenses.txt'));
}
