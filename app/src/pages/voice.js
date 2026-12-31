// How Beeko sounds: its own voices and the voice of the phone, to choose by ear, and how it speaks on this phone.
import { offered, serviceOf, VOICES } from '../../../shared/voices.js';
import { ring } from '../chimes.js';
import { soundOf } from '../sound.js';
import { el } from '../dom.js';
import { button, group, pending, row, toggle } from '../parts.js';
import { listener, newGroup, ownClip, phoneClip, serviceClip, voiceLine } from '../voice-pick.js';
import { waitForVoice } from '../voice-first.js';
import { picks, segments } from './choose.js';
import { actions, changing, goTo, leaf, tellError, unreachable } from './leaf.js';
import { living, oneOpen } from './living.js';
import { reveal } from './room.js';
import { keyForm } from './voice-key.js';
import { panelOf, speedName } from './voice-words.js';
import { speedOf, speeds } from './words.js';

const FEW = 6;

export function voice(app) {
  const { hub } = app, among = oneOpen(), area = changing(), below = el('div'), ears = listener(app), offs = [];
  const keep = (...more) => offs.push(...more);
  const licence = el('a.out', { href: 'voices/license.txt', target: '_blank', rel: 'noopener noreferrer', onclick(event) { event.preventDefault(); goTo('voices/license.txt'); } }, 'Licence of the voices');
  const foot = el('p.soft.voice-foot', {}, 'Good in English, German, Spanish and French. Other languages may sound worse. These voices are made by a program. ', licence);
  const place = leaf(app, 'Voice', { note: `Listen, and choose how ${app.name} sounds.` }, area.el, el('div.stack', {}, el('div.stack.tight', {}, speakingPart(app, among, keep), below), foot));
  let who = null;
  place.keep(hub.watch(({ settings, link }) => {
    foot.hidden = !settings?.voice;
    if (!settings) return link === 'offline' ? area.show('away', () => unreachable(app, 'the voices')) : area.show('pending', () => pending(4));
    if (!settings.voice) return area.show('old', () => el('p.soft', {}, `Voices of its own come with the next update of ${app.called()}. Until then the voice of your phone speaks.`));
    if (!who) { who = whoPart(app, among, ears, keep); below.append(who.disk); }
    who.show(settings.voice);
    area.show('all', who.el);
  }), () => ears.stop(), () => offs.forEach((off) => off?.()));
  return place;
}

/** Who speaks. The server keeps it, so Beeko sounds the same on every phone. */
function whoPart(app, among, ears, keep) {
  const { hub, prefs, device } = app, one = newGroup(), now = () => hub.state.settings.voice;
  async function choose(choice) { prefs.set('met', true); const result = await hub.setVoice(choice); if (!tellError(app, result)) show(now()); }

  // ---- Beeko's own voices, and the file they need ----
  const own = VOICES.map(({ id, name, text }) => ({ id, line: voiceLine(ears, { group: one, name, text, start: ownClip(app, id), onpick: () => choose({ by: 'own', voice: id }) }) }));
  const title = el('b'), text = el('p.soft', { role: 'status' }), bar = el('div.how-far', { role: 'progressbar', 'aria-label': 'Download', 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('i'));
  let what = 'load';
  const act = button(' ', async () => { act.disabled = true; if (tellError(app, await hub.voiceFile(what)) && ['load', 'again'].includes(what)) waitForVoice(app); act.disabled = false; }, 'small');
  const panel = el('div.voice-file', {}, title, text, bar, act), file = reveal(panel, { above: 10 });
  keep(file.end);

  // ---- The voice of the phone ----
  const phone = voiceLine(ears, { group: one, name: 'The voice of your phone', text: device.canSpeak ? 'Needs no download. How it sounds depends on the phone.' : 'This browser has no voice of its own.', start: phoneClip(app), onpick: () => choose({ by: 'phone' }) });
  const list = el('div.voices'), which = reveal(list, { below: 6 });
  let known = [];
  function fill(all = false) {
    const options = [['', 'The usual one'], ...known.map((voice) => [voice.id, voice.name])], at = options.findIndex(([id]) => id === prefs.get('voice'));
    const few = all || options.length <= FEW + 1 ? options : options.slice(0, Math.max(FEW, at + 1));
    list.replaceChildren(picks({ label: 'Voice of the phone', options: few, value: prefs.get('voice'), onchange: (id) => { prefs.set('voice', id); ears.play(phone, phoneClip(app)); } }),
      ...(few.length < options.length ? [button(`Show all ${options.length}`, () => fill(true), 'small')] : []));
  }
  device.voices().then((voices) => { known = voices; fill(); show(now()); }).catch(() => {});
  keep(which.end);

  // ---- The file on the server, once it is there ----
  const space = group({ title: 'On your server' }, living(row({ icon: 'save', title: 'The voice file', text: 'All voices are in it.', end: button('Remove', drop, 'small') })).el), room = reveal(space, { above: 24 });
  keep(room.end);
  async function drop() { if (await app.sure({ title: 'Remove the voice file?', text: `It frees the space on ${app.called({ whole: true })}. Then the voice of your phone speaks, until you download the file again.`, yes: 'Remove' })) { ears.stop(); tellError(app, await hub.voiceFile('remove')); } }

  const paid = offered().length ? paidPart(app, { among, ears, keep, choose, one }) : null;
  function show(voice) {
    const { by, file: { state } } = voice, is = panelOf(voice, { has: device.canSpeak });
    for (const { id, line } of own) line.choose(by === 'own' && voice.voice === id);
    phone.choose(by === 'phone' || (by === 'service' && !paid)); paid?.show(voice);
    if (is) {
      title.textContent = is.title; text.textContent = is.text; panel.dataset.tone = is.tone ?? ''; panel.classList.toggle('works', ['checking', 'trying'].includes(state));
      bar.hidden = is.bar === undefined; bar.style.setProperty('--at', (is.bar ?? 0).toFixed(4)); bar.setAttribute('aria-valuenow', Math.round((is.bar ?? 0) * 100));
      act.hidden = !is.act;
      if (is.act) { act.say(is.act[0]); what = is.act[1]; act.classList.toggle('white', ['load', 'again'].includes(is.act[1])); }
    }
    file.show(is);
    which.show(by === 'phone' && known.length > 1);
    room.show(state === 'ready');
  }
  return {
    el: el('div.stack', {}, el('div.stack.tight', {},
      group({ title: 'Voices', note: 'The same voice on every phone, as long as your server can make it.' }, ...own.map(({ line }) => living(line.el).el), living(phone.el).el, which.el), file.el), paid?.el),
    disk: room.el, show,
  };
}

/** A service with the person's own key. Shown only for services that somebody has tried, see offered(). */
function paidPart(app, { among, ears, keep, choose, one }) {
  const { hub, prefs } = app, now = () => hub.state.settings.voice;
  const line = voiceLine(ears, { group: one, name: ' ', text: ' ', start: serviceClip(app, () => now().service.voice), onpick: () => choose({ by: 'service', service: now().service.id }) }), slot = living(line.el);
  const theirs = el('div.voices'), more = reveal(theirs, { below: 6 });
  let loaded = null;
  async function fill() {
    const { service } = now();
    if (loaded === service.id) return;
    loaded = service.id;
    theirs.replaceChildren(el('p.soft', {}, 'Looking for voices.'));
    const { ok, voices = [], error } = await hub.loadVoices(), gone = actions(button('Remove the key', remove, 'small'));
    if (loaded !== service.id) return;
    if (!ok) loaded = null;
    theirs.replaceChildren(ok ? picks({ label: `Voice of ${serviceOf(service.id).name}`, options: voices.map(({ id, name, about }) => [id, about ? `${name}, ${about}` : name]), value: now().service.voice, onchange: async (voice) => { await choose({ by: 'service', service: service.id, voice }); ears.play(line, serviceClip(app, () => voice)); } }) : el('p.soft', {}, error), gone);
  }
  async function remove() {
    const { name } = serviceOf(now().service.id);
    if (await app.sure({ title: `Remove the key for ${name}?`, text: 'It is deleted from your server, and nothing more is sent there. Then one of the other voices speaks.', yes: 'Remove' })) { ears.stop(); tellError(app, await hub.setVoice({ by: 'service', service: now().service.id, remove: true })); }
  }
  keep(more.end);
  const keyRow = living(row({ icon: 'key', title: 'Own key', text: `A paid voice from ${offered().map(({ name }) => name).join(' or ')}`, onclick: () => {}, more: true }), { among, inside: (row_) => ({ el: el('div.inside', {}, ...keyForm(app, () => { row_.shut(); prefs.set('met', true); })) }) });
  slot.show(false);
  return {
    el: group({ title: 'Other voices' }, slot.el, more.el, keyRow.el),
    show({ by, service }) {
      const there = Boolean(service?.ready);
      line.choose(by === 'service'); slot.show(there); keyRow.show(!there);
      if (there) { line.show(serviceOf(service.id).name, service.error || service.name || 'Choose a voice below'); if (by === 'service') fill(); } else loaded = null;
      more.show(by === 'service' && there);
    },
  };
}

/** How it speaks on this phone. Nothing here goes to the server. */
function speakingPart(app, among, keep) {
  const { prefs } = app;
  const flip = (icon, title, text, name, then) => {
    const turn = toggle({ label: title, on: prefs.get(name), onchange: (on) => { prefs.set(name, on); if (on) then?.(); } });
    keep(prefs.follow(name, (on) => { turn.on = on; }));
    return living(row({ icon, title, text, end: turn })).el;
  };
  const line = row({ icon: 'clock', title: 'Speed', text: ' ', onclick: () => {}, more: true }), small = line.querySelector('small');
  keep(prefs.follow('speed', (speed) => { small.textContent = speedName(speed); }));
  return group({ title: `How ${app.name} speaks`, note: 'These belong to this phone.' },
    flip('sound', 'Read answers aloud', 'Every new answer in the chat', 'aloud'),
    living(line, { among, inside: () => ({ el: el('div.inside', {}, segments({ label: 'Speed', options: speeds, value: speedOf(prefs.get('speed')), onchange: (speed) => prefs.set('speed', speed) })) }) }).el,
    flip('captions', 'Captions', 'Show the words while we talk', 'captions'),
    flip('bell', 'Small sounds', 'When it listens, has heard you, is done, or needs your yes', 'sounds', () => ring(soundOf(app), 'done')));
}
