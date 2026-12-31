// Three phones showing the app's real screens. They share one canvas laid over them, so Beeko moves in all of them.
import { createStage } from '../../look/stage.js';
import { mountOrb } from '../../look/orb.js';
import { after, calm, onMove, smooth, span, Spring, through } from '../../look/motion.js';
import { status } from '../../look/voice.js';
import { ask, call, home } from '../../app/src/screens.js';
import { el } from '../../app/src/dom.js';

function phone(kind, ...screens) {
  const inside = el('div.beeko', { style: '--u: 1px' }, ...screens);
  inside.insertAdjacentHTML('beforeend', status);
  return el(`div.phone.${kind}`, { inert: true }, inside);
}

export function mountPhones(root, name) {
  const sheet = ask({ kind: 'command', title: 'Run a command on atlas?', detail: 'systemctl restart postgresql@17-main.service', note: 'This starts the database again.', yes: 'Hold to allow' });
  const talk = call({ time: '2:48', caption: 'The database is running again. Anything else?' });
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const phones = [phone('left', home({ name })), phone('middle.asking', home({ name }), sheet), phone('right', talk)], [left, middle, right] = phones;
  root.append(...phones, canvas);
  // The sheet covers these. Drawn anyway, a speck of them shows at its edge.
  for (const node of middle.querySelectorAll('.greet, .chips, .composer')) node.style.visibility = 'hidden';
  // The woven lines are soft already, so this canvas needs no smoothing of edges, and nothing in it hides behind another.
  const stage = createStage(canvas, { ratio: matchMedia('(max-width: 900px)').matches ? 1.75 : 2, antialias: false, depth: false });
  // Without WebGL these do nothing, and the phones still move.
  const orbs = [mountOrb(stage, left.querySelector('.orb'), { quality: 0.5 }), mountOrb(stage, middle.querySelector('.orb'), { quality: 0.7 }), mountOrb(stage, right.querySelector('.ribbon'), { quality: 0.5 })];
  orbs[1].look(0, -0.9);
  orbs[2].ribbon(1);
  orbs[2].state('speaking');

  // Side by side, the outer phones rise into place a little later than the one that asks. One by one, they slide along
  // while the page stands still. The voice on the right keeps talking.
  const lifts = [new Spring(0, { time: 0.9 }), new Spring(0, { time: 0.7 }), new Spring(0, { time: 1 })];
  const along = new Spring(0, { time: 0.35 });
  const clock = talk.querySelector('time');
  let shown = 168, single = false;
  function place() {
    if (!single) { phones.forEach((phone, i) => { phone.style.translate = `0 ${lifts[i].value.toFixed(1)}px`; }); return; }
    // Where the next phone would be a cut-off strip, only the edge of its frame looks in.
    const wide = middle.offsetWidth, edge = (innerWidth + wide) / 2, apart = edge < wide + 100 ? edge : wide + 44;
    phones.forEach((phone, i) => { phone.style.translate = `${((i - 1 - along.value) * apart).toFixed(1)}px`; });
  }
  onMove((dt, t) => {
    const at = through(root);
    if (at <= 0 || at >= 1) { along.jump(along.to); return; }
    if (single) along.move(dt); else lifts.forEach((lift, i) => { lift.to = calm ? 0 : (0.5 - at) * [210, 60, 300][i]; lift.move(dt); });
    place();
    if (!calm) orbs[2].level(Math.max(0, Math.sin(t * 1.15)) ** 0.6 * (0.55 + 0.45 * Math.sin(t * 11 + 2 * Math.sin(t * 3.1))) * 0.85);
    const seconds = 168 + Math.floor(t % 600);
    if (seconds !== shown) { shown = seconds; clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
  });
  let mood = 0;
  const change = () => { orbs[0].state(['idle', 'listening', 'happy'][mood++ % 3]); after(mood % 3 === 0 ? 1600 : 4200, change); };
  if (calm) orbs[2].level(0.5); else change();
  return {
    // For small screens: shows one phone at a time. v runs from 0, the home screen, over 0.5, the question, to 1, the call.
    // go(null) puts them side by side again.
    go(v) {
      const turned = single !== (v !== null);
      single = v !== null;
      const to = -1 + smooth(span(v, 0.2, 0.42)) + smooth(span(v, 0.6, 0.82));
      if (single) { if (calm) along.jump(Math.round(to)); else if (turned) along.jump(to); else along.to = to; }
      if (turned) place();
    },
  };
}
