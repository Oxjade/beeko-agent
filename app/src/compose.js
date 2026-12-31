// The message field with its button, as home and the chat use it.
import { after, calm, now } from '../../look/motion.js';
import { reach, reasonOf } from './away.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { composer } from './screens.js';
import * as device from './device.js';

const SCREEN = 'What is on my screen?';
const TWICE = 0.7; // Seconds in which a second tap on Send does nothing. The button is Stop or Talk by then.
let sentAt = -TWICE; // One for all fields: the second tap may land on the one of the next screen.

/** onsend(id) is called after a message left. talk: 'full' or 'panel', the size a spoken conversation starts in. */
export function compose(app, { onsend, talk = 'panel' } = {}) {
  const { hub, away } = app;
  let stopListening = null, choices = null;
  const form = composer({
    placeholder: 'Message', onplus: () => (choices ? hide() : offer()),
    onsend(text) {
      const { words, thing } = app.about ?? {}, sent = hub.say(text, words && text.trimStart().startsWith(words) ? thing : {});
      if (!sent.ok) { fill(text); app.toast(sent.error, { bad: true }); return; }
      app.draft = ''; app.about = null;
      sentAt = now();
      device.buzz('light');
      onsend?.(sent.id);
    },
    onvoice(what) {
      if (now() - sentAt < TWICE) return;
      if (what !== 'stop') app.talk.start(talk); else if (!hub.stop()) app.toast(reasonOf(hub.state), { bad: true });
    },
  });
  /** Stands above the field while the server is away. */
  const said = el('span'), note = form.note = el('div.unreached', {}, el('p', {}, said));
  const write = () => { said.textContent = `${reasonOf(hub.state)} ${reach.later}`; };
  let turning = null;
  /** Another reason comes when the old one has gone, so that nothing above it jumps. */
  function tellWhy() {
    if (!turning && !note.classList.contains('on')) return write();
    turning?.(); note.classList.remove('on');
    turning = after(calm ? 0 : 460, () => { turning = null; write(); note.classList.toggle('on', away.now); });
  }
  const busy = () => form.busy(hub.state.busy && !away.now); // Nobody is there to hear Stop.
  const input = form.querySelector('textarea'), plus = form.querySelector('.field .round');
  /** Puts text in the field without opening the keyboard. */
  function fill(text) { input.value = text; input.dispatchEvent(new Event('input')); }
  form.put = fill;
  const typeOn = form.fill;
  form.fill = (text) => { typeOn(text); app.draft = text; input.setSelectionRange(text.length, text.length); };

  // Only what works on this phone is offered.
  async function offer() {
    const can = await device.canListen();
    if (choices || !form.isConnected) return;
    const item = (name, text, onclick) => el('button', { type: 'button', role: 'menuitem', onclick: () => { hide(); onclick(); } }, el('i', { 'aria-hidden': 'true' }, icon(name, 20)), text);
    choices = el('div.choices', { role: 'menu', 'aria-label': 'Add something' },
      can.ok && item('mic', 'Dictate', dictate),
      device.canPaste && item('paste', 'Paste', async () => { const text = await device.paste(); if (text) form.fill(input.value + text); else if (text === null) app.toast('I may not read the clipboard. Hold the field to paste.', { bad: true }); }),
      hub.state.screen && item('laptop', 'Ask about my screen', () => { const sent = hub.say(SCREEN); if (sent.ok) onsend?.(sent.id); }));
    form.append(choices);
    plus.setAttribute('aria-expanded', 'true');
    choices.querySelector('button').focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
  }
  function hide(refocus = false) {
    const old = choices;
    if (!old) return;
    choices = null; old.inert = true; old.classList.add('gone');
    if (calm) old.remove(); else old.addEventListener('transitionend', () => old.remove(), { once: true });
    plus.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape, true);
    if (refocus) plus.focus({ preventScroll: true });
  }
  const outside = (event) => { if (!choices?.contains(event.target) && !plus.contains(event.target)) hide(); };
  const escape = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hide(true); } };

  function dictate() {
    const before = input.value ? `${input.value.trimEnd()} ` : '';
    form.classList.add('hearing');
    input.placeholder = 'Listening';
    const end = () => { stopListening = null; form.classList.remove('hearing'); input.placeholder = 'Message'; };
    stopListening = device.listen({ onwords: (text) => fill(before + text), onend: (text) => { end(); if (text) form.fill(before + text); }, onerror: ({ text }) => { end(); app.toast(text, { bad: true }); } });
  }
  input.addEventListener('pointerdown', () => stopListening?.());

  input.addEventListener('input', () => { app.draft = input.value; });
  const offs = [
    hub.follow((state) => state.busy, busy),
    hub.follow((state) => state.why, tellWhy),
    away.follow((yes) => { busy(); if (!turning) note.classList.toggle('on', yes); note.inert = !yes; }),
    // A message that was turned down comes back into the field, so no words are lost.
    hub.follow((state) => state.refused, (refused) => { if (!refused?.text || !form.isConnected || form.closest('[inert]')) return; if (!input.value) fill(refused.text); app.toast(refused.error, { bad: true, seconds: 7 }); }),
  ];
  form.show = () => { if (input.value !== (app.draft ?? '')) fill(app.draft ?? ''); };
  form.end = () => { offs.forEach((off) => off()); turning?.(); stopListening?.(); hide(); };
  return form;
}
