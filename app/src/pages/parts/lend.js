// On the page Connections: what this phone lends when Beeko asks for it, and the way back from "Always allow".
import { has } from '../../device.js';
import { always } from '../../lend.js';
import { group, row, toggle } from '../../parts.js';
import { thing } from '../../push.js';

const APP = 'This needs the phone app.', HTTPS = 'A browser can do this only over HTTPS.';

/** The lines. can: what this phone can lend. own: the phone app. me: the name of the agent. Pure. */
export function linesOf(can, own, on = false, me = 'Beeko') {
  return [
    { id: 'place', icon: 'pin', title: 'Where it is', text: can.includes('place') ? `To about 100 m. ${me} asks you each time.` : HTTPS },
    { id: 'photo', icon: 'photo', title: 'A photo', text: can.includes('photo') ? 'You take it, and see it before it goes.' : HTTPS },
    { id: 'contact', icon: 'person', title: 'One contact', text: can.includes('contact') ? `You choose it. ${me} never sees the others.` : APP },
    { id: 'calendar', icon: 'calendar', title: 'Its calendar', text: !own ? APP : on ? `${me} looks without asking, only while this app is open.` : `${me} asks you first and names the days.`, switch: own },
  ];
}

/** @returns {Node[]} */
export function rows(app) {
  const own = has('Lend'), can = app.device.can();
  const lines = linesOf(can, own, false, app.name).map((line) => {
    if (!line.switch) return row(line);
    const words = (on) => linesOf(can, own, on, app.name).find(({ id }) => id === line.id).text;
    const flip = toggle({ label: 'Always allow the calendar', onchange: async (on) => { await always.set(on); const now = await always.get(); small.textContent = words(now); return now === on; } });
    const node = row({ ...line, end: flip }), small = node.querySelector('small');
    always.get().then((on) => { flip.on = on; small.textContent = words(on); });
    return node;
  });
  return [group({ title: `This ${thing(app.device)} lends` }, ...lines)];
}
