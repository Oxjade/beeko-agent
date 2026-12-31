// Talking with Beeko: one conversation in two sizes, the panel from the top and the full screen. The rules are in turns.js, the sound
// and the computer in talk-run.js, the two sizes in talk-panel.js and talk-full.js. Here they are put together.
import { clamp, now, onDraw } from '../../look/motion.js';
import { el } from './dom.js';
import { stayAwake } from './awake.js';
import { ring } from './chimes.js';
import { soundOf } from './sound.js';
import { createSpeaking, speakingOf } from './speaking.js';
import { untilReady } from './pages/voice-words.js';
import { askNote, cannotNote } from './talk-note.js';
import { fullView } from './talk-full.js';
import { panelView } from './talk-panel.js';
import { pressRing } from './talk-press.js';
import { run } from './talk-run.js';

const MOODS = { listening: 'listening', thinking: 'thinking', speaking: 'speaking', asking: 'idle', resting: 'idle', lost: 'asleep' };
const SOUNDS = { thinking: 'heard', asking: 'asks' }, TAUGHT = 3, LONG = 8; // TAUGHT: conversations that say how to interrupt. LONG: seconds of work after which the answer begins with a small sound.

export function talk(app) {
  const { device, prefs } = app;
  let going = null, can = null, note = null, waiting = false, demo = null;
  if (!app.demo) speakingOf(app); // Made now: the page "Voice" tries a voice with it.
  const look = () => device.canListen().then((answer) => { can = answer; });
  const looked = look();
  device.onwake(() => { look(); going?.tell('wake'); });
  device.onsleep(() => going?.tell('sleep'));
  pressRing(app);

  /** Called in the moment of the tap, because browsers only open the microphone then. */
  function start(size = 'panel', how = {}) {
    if (going) return size === 'full' ? going.grow() : stop();
    if (waiting) return;
    const real = app.demo ? null : speakingOf(app); if (app.demo) soundOf(app).wake(); else real.open(); // Asked each time, because the demo ends without a new start of the app.
    note?.close(); note = null;
    if (app.demo) return demo ? begin(demo, size, how) : wait(import('./talk-demo.js').then(({ demoVoice }) => { const { listen, speak } = demoVoice(app); demo = { listen, speaking: createSpeaking(app, { speak }) }; }), size, how);
    if (!can) return wait(looked, size, how);
    if (!can.ok) { note = cannotNote(app, can); return; }
    if (can.sends && !prefs.get('mic')) { note = askNote(app, can.sends, () => start(size, how)); return; }
    begin({ listen: device.listen, speaking: real }, size, how);
  }
  function wait(what, size, how) { waiting = true; return what.finally(() => { waiting = false; }).then(() => start(size, how)); }
  function begin({ listen, speaking }, size, how) {
    device.buzz('light');
    speaking.begin(); // Whatever is being read aloud stops here.
    going = conversation(app, { listen, speaking, size, ...how, onover: () => { going = null; app.meet?.(); } });
  }
  function stop() { note?.close(); note = null; going?.stop(); }
  return { start, stop, get active() { return Boolean(going); }, get view() { return going?.view ?? null; } };
}

/** The place "call" of the table. The first thing it does is to put the real full screen in its place. */
export function call(app) {
  let at = 0, done = false;
  return {
    el: el('section.screen', { 'aria-label': 'Talking' }), orb: null, move: (v) => { at = v; },
    show() { if (done) return; done = true; Promise.resolve(app.talk.load()).then((mine) => mine.start('full', { instead: true, instant: at === 1 })); },
  };
}

function conversation(app, { listen, speaking, size, instead = false, instant = false, onover }) {
  const { places, prefs, root, orb, hub, device } = app, since = now();
  let asked = 0, full = null, layer = null, over = false, travel = 600, aside = false, was = null, late = false, fresh = true; // fresh: nobody has said anything yet.
  let teach = null; // Whether this conversation says how to interrupt, once Beeko has spoken in it.
  const how = () => ({ captions: prefs.get('captions'), speed: prefs.get('speed'), lit: () => speaking.lit, teach });
  /** What a finger does. The sound card opens only in the tap itself, also after a phone call had closed it. */
  const press = (type, more) => { if (app.demo) soundOf(app).wake(); else speaking.open(); if (type === 'tap' && talking.view.is === 'speaking') { teach = false; if (!app.demo) prefs.set('taught', TAUGHT); } talking.tell(type, more); };

  const mute = (on = !talking.view.muted) => press('mute', { on });
  const pull = {
    down: { start() { grow(true); }, move(dy) { follow(clamp(dy / travel)); }, end(dy, vy) { release(dy / travel + (vy / travel) * 0.18 > 0.36, vy); } },
    up: { start() { if (!shrink(true)) return; }, move(dy) { follow(clamp(1 + dy / travel)); }, end(dy, vy) { release(1 + dy / travel + (vy / travel) * 0.18 > 0.7, vy); } },
  };
  const panel = panelView(app, {
    pull: pull.down, large: () => grow(),
    on: {
      tap: () => press('tap'), close: stop, captions: (on) => prefs.set('captions', on), speed: (v) => prefs.set('speed', v),
      // The microphone interrupts while Beeko speaks and wakes a conversation that rests. Otherwise it is a switch.
      mute(on) { const { is, muted, rest } = talking.view; if (is === 'speaking' || (rest && !muted)) { panel.mute(muted); press('tap'); } else mute(on); },
    },
  });
  const talking = run(app, { listen, speaking, wait: chime('listen'), onchange: show, onvoiceless: () => app.toast('This phone has no voice, so I write what I say.') });

  /** The small sounds say what happens to somebody who does not look at the phone. The one for listening comes only here, when the conversation begins, and the
   *  microphone opens after it. Between two turns the ear would hear it. @returns {number} seconds until it is over */
  function chime(name) { try { return prefs.get('sounds') && !globalThis.beekoManual ? ring(soundOf(app), name) : 0; } catch { return 0; /* A conversation goes on without them. */ } }
  function sign(is) {
    if (is === 'thinking' && was !== 'listening') return; // It goes on thinking after a word in between.
    if (is === 'thinking') asked = now();
    const name = is === 'speaking' && was === 'thinking' && asked && now() - asked > LONG ? 'done' : SOUNDS[is];
    if (name === 'done') asked = 0;
    if (name) chime(name);
  }
  /** Beeko's own voice is chosen and still on its way. It is said once, where the first hint would stand. */
  function soon() { return untilReady(hub.state.settings?.voice, { has: device.canSpeak }); }
  function show(view) {
    if (view.is !== 'listening') fresh = false;
    if (view.is === 'speaking' && teach === null) { const times = prefs.get('taught'); teach = times < TAUGHT; if (teach && !app.demo) prefs.set('taught', times + 1); }
    if (fresh && view.hint === 'first') { const text = soon(); if (text) Object.assign(view, { text, hint: 'soon' }); } // The small size leaves out only the first hint.
    panel.set(view, how()); full?.view.set(view, how());
    if (!over) orb.tell(MOODS[view.is]);
    if (view.is !== was && !over) sign(view.is);
    if (view.is !== was && (view.is === 'resting' || view.is === 'lost')) app.announce(view.text);
    if (view.hint === 'late' && !late) app.announce(view.text);
    late = view.hint === 'late';
    was = view.is;
  }
  show(talking.view);

  // ---- From one size to the other ----
  /** Opens the full screen out of the panel, or over the home screen. held: a finger is pulling it. */
  function grow(held = false) {
    if (full) { if (full.view.way === 'panel' && !held) { layer.held = false; layer.at.to = 1; places.touch(layer); } return; }
    const from = root.querySelector('.place:not([inert]) .composer .speak'), way = panel.opened ? 'panel' : 'home', { box } = panel;
    travel = Math.max(200, box.foot - box.y - box.h);
    const view = fullView(app, {
      panel, since, from, pull: pull.up,
      on: { tap: () => press(talking.view.muted && talking.view.is !== 'speaking' ? 'mute' : 'tap', { on: false }), mute: () => mute(), captions: () => prefs.set('captions', !prefs.get('captions')), end: stop, small: () => shrink() },
      moved(by, p) { if (by === 'panel') panel.pulled(p, view.ribbon, layer?.leaving); },
      gone(by) { full = layer = null; if (by === 'panel' && !over) { panel.landed(); look(); } else if (!over) stop(); },
    });
    view.way = way;
    full = { view };
    layer = places.lay('call', view.place, { kind: 'rise', instant: instant && way === 'home', ...(instead && { under: 'replace' }) });
    instead = instant = false;
    full.view.set(talking.view, how());
    if (held) { layer.held = true; layer.at.jump(0); places.touch(layer); }
  }
  /** Makes the full screen the panel again. Under it is the chat, because the words of the conversation are there. */
  function shrink(held = false) {
    if (!full || full.view.way === 'end') return false;
    if (full.view.way === 'home') {
      if (layer.at.value < 0.999) { layer.at.jump(1); places.touch(layer); }
      if (places.list.at(-2) !== 'chat') {
        const giveBack = places.claim(full.view.ribbon), old = layer;
        full.view.keep();
        places.go('chat', {}, { instant: true });
        places.take(old);
        layer = places.lay('call', full.view.place, { kind: 'rise', instant: true });
        giveBack();
      }
      full.view.way = 'panel';
      panel.ready();
      const { box } = panel;
      travel = Math.max(200, box.foot - box.y - box.h);
    }
    if (held) { layer.held = true; places.touch(layer); } else places.take(layer);
    return true;
  }
  function follow(p) { if (!layer?.held) return; layer.at.value = layer.at.to = p; places.touch(layer); places.fit(); }
  function release(stay, speed) {
    if (!layer?.held) return;
    layer.held = false; layer.at.speed = speed / travel;
    if (stay) { layer.at.to = 1; places.touch(layer); } else places.take(layer);
  }

  // ---- What else happens on the screen ----
  /** A sheet needs the room and Beeko, so the panel waits in the pill. Another page ends the conversation: a microphone that is open must be seen. */
  function look() {
    const { top } = places;
    if (over) return;
    if (top && !['sheet', 'chat', 'home', 'call'].includes(top)) { stop(true); return; }
    if (full || !top || top === 'call') return;
    if (top === 'sheet') { if (!aside) { aside = true; panel.close(); } return; }
    if (aside || !panel.opened) { aside = false; panel.open(); } else panel.settle();
  }
  const seen = new MutationObserver(look), key = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || full || !panel.opened) return;
    event.preventDefault(); stop();
  };
  seen.observe(root, { attributes: true, attributeFilter: ['data-place'] });
  addEventListener('keydown', key, true);
  const offs = [
    onDraw(() => { const { level, view: { who } } = talking; panel.level(level); full?.view.level(level, who); orb.level(level); }),
    prefs.follow('captions', () => show(talking.view)),
    hub.follow(soon, () => show(talking.view)),
    hub.hear('done', ({ message }) => { if (!message.status && (message.steps?.length || message.plan?.length)) panel.smile(); }),
    hub.follow((state) => state.link, (link) => { if (link === 'none' || link === 'denied') stop(); }),
  ];

  function stop(away) {
    if (over) return;
    over = true; stayAwake(false);
    talking.end(); speaking.end(); seen.disconnect(); removeEventListener('keydown', key, true); offs.forEach((off) => off());
    orb.tell(); orb.level(0); app.device.buzz('light');
    if (full) { panel.hold(undefined); if (!layer.leaving) { layer.held = false; full.view.way = 'end'; places.take(layer); } }
    panel.leave(Boolean(full), away === true);
    onover();
  }

  if (size === 'full') grow(); else look();
  stayAwake(true);
  return { stop, grow: () => grow(), tell: talking.tell, get view() { return talking.view; } };
}
