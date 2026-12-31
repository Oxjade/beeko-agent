// On the page Connections: whether this phone rings.
import { el } from '../../dom.js';
import { group, row, toggle } from '../../parts.js';
import { ASKS, homeScreen, httpsWay, ringing, SAYS, thing } from '../../push.js';
import { tellError } from '../leaf.js';
import { list, living } from '../living.js';
import { reveal } from '../room.js';

/** What the person can do about it, for under the rows. */
function help(app, { why, asks }) {
  if (asks) return app.device.kind === 'web' ? [ASKS.help] : [];
  if (why === 'blocked') return [matchMedia('(display-mode: standalone)').matches ? `Allow notifications for ${app.brand.name} in the settings of your phone.` : 'Tap the sign next to the address at the top of your browser and allow notifications.'];
  if (why === 'service') return ['On most phones Google wakes the apps. On yours, install ntfy, open it once, and come back.'];
  return [];
}
/** The rows of the group. leads: the row can be tapped, because the way goes on somewhere else. Pure. */
export function linesOf({ why, on, words, asks }, mayOpen = false) {
  const can = why === 'none', leads = why === 'home' || why === 'https' || (why === 'shut' && mayOpen);
  return [{ id: leads ? 'way' : 'ring', text: can ? (asks ? ASKS.text : on ? 'On' : 'Off') : SAYS[why], can, on: on || Boolean(asks) }, ...(can && on ? [{ id: 'about', on: words }, { id: 'try' }] : [])];
}

/** @returns {Node[]} the groups with their rows. An empty list hides it. place.keep(off) ends what watches. */
export function rows(app, place) {
  const ring = ringing(app), name = thing(app.device), title = `Ring on this ${name}`, whole = group({ title: `This ${name}` }), note = el('p.note'), hint = reveal(note, { above: 9 });
  const flip = (label, run) => toggle({ label, onchange: async (on) => { const result = await run(on); if (result.error) tellError(app, result); return result; } });
  const make = {
    ring() {
      const switch_ = flip(title, (on) => (on ? ring.turnOn() : ring.turnOff())), line = row({ icon: 'bell', title, text: ' ', end: switch_ }), [small, end] = ['small', '.end'].map((name) => line.querySelector(name));
      return Object.assign(living(line), { update({ text, can, on }) { small.textContent = text; switch_.on = on; end.hidden = !can; } });
    },
    way() {
      const line = row({ icon: 'bell', title, text: ' ', onclick: () => ({ home: homeScreen, https: httpsWay }[ring.view.why] ?? app.device.openSettings)?.(app), more: true }), small = line.querySelector('small');
      return Object.assign(living(line), { update({ text }) { small.textContent = text; } });
    },
    about() {
      const switch_ = flip('Show what it is about', ring.say);
      return Object.assign(living(row({ icon: 'eye', title: 'Show what it is about', text: 'Whoever sees the locked screen can read it.', end: switch_ })), { update({ on }) { switch_.on = on; } });
    },
    try: () => living(row({ icon: 'play', title: 'Test ringing', text: 'It rings after 5 seconds.', onclick: async () => { if (tellError(app, await ring.test()) && !app.demo) app.toast(`It rings in 5 seconds. Lock your ${name} now to see it there.`, { seconds: 5 }); }, more: false })),
  };
  const lines = list({ box: whole.querySelector('.rows'), make: (item) => { const line = make[item.id](); line.update?.(item); return line; } });
  place.keep(ring.follow((view) => {
    lines.show(linesOf(view, Boolean(app.device.openSettings)));
    const more = help(app, view).filter(Boolean);
    if (more.length) note.replaceChildren(...more);
    hint.show(more.length);
  }), app.hub.hear('settingsError', ({ about, error }) => { if (about === 'push' && ring.view.on) app.toast(error, { bad: true }); }), lines.end, hint.end);
  return [el('div', {}, whole, hint.el)]; // Next to the group and not in it: there a shut note would still take the space between two lines.
}
