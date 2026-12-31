// The way in. This file has the first screen, the others are next to it: connecting, the scanner, the handshake, choosing an AI.
import { after } from '../../look/motion.js';
import { el } from './dom.js';
import { headline } from './headline.js';
import { button } from './parts.js';

export { connect } from './welcome-connect.js';
export { scan } from './welcome-scan.js';
export { ai } from './welcome-ai.js';
/** The hands are large, so they are loaded when they are needed. */
export const handshake = async (...all) => (await import('./welcome-hands.js')).handshake(...all);

export function welcome(app, { note } = {}) {
  const seen = Boolean(app.orb.box), wait = seen ? 120 : 760; // The words come once Beeko has opened its eyes.
  const start = button('Connect my server', () => app.go('connect'), 'wide white'), offs = [];
  const later = (node, ms) => { node.classList.add('later'); node.style.animationDelay = `${wait + ms}ms`; return node; };
  return {
    el: el('section.screen.welcome', { 'aria-label': 'Welcome' }, el('div.orb'),
      el('div.greet', {}, headline(`Hi, I'm ${app.brand.name}.`, { delay: wait }), later(el('p', { role: note ? 'status' : undefined }, note ?? "I'm your own agent. I run on your server. You talk to me from here."), 260)),
      el('div.foot', {}, later(start, 400), later(button('Try the demo', () => app.startDemo(), 'plain'), 480))),
    // Beeko looks at the button once, to say where to go on.
    show() { offs.push(after(wait + 1500, () => { app.orb.look(0, -0.95); offs.push(after(1100, () => app.orb.look())); })); },
    hide() { offs.splice(0).forEach((off) => off()); },
    remove() { offs.forEach((off) => off()); },
  };
}
