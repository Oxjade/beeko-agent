// One skill: its whole text, where it comes from, and what can be done with it.
import { el } from '../dom.js';
import { exactBox, remarks } from '../exact.js';
import { button, empty, pending } from '../parts.js';
import { actions, changing, leaf, unreachable, write } from './leaf.js';
import { later } from './later.js';
import { skillName } from './words.js';

/** A skill that waits for the end of its Undo has this name in later.js. */
export const goingAs = (name) => `skill ${name}`;
export const fromWhere = ({ mine, foreign }) => (foreign ? 'You took this over from another agent.' : mine ? 'This one is yours.' : 'This one came with Beeko.');

export function skill(app, { name }) {
  const { hub } = app, area = changing(), title = skillName(name);
  let drawn = null, lost = '';
  const load = async () => { const answer = await hub.change({ type: 'getSkill', name }, 'skill', 'skill'); lost = answer.ok ? '' : answer.error; show(hub.state); };
  const place = leaf(app, title, { load }, area.el);
  const quoted = `“${title}”`;

  function whole(one) {
    const { box, notes } = exactBox(one.text, { about: 'skill', label: 'What it says' }), odd = remarks(notes);
    const forget = () => { later(app, goingAs(name), `${quoted} is forgotten.`, () => hub.change({ type: 'forgetSkill', name }, 'skills', 'skill')); app.back(); };
    return el('div.stack.skill', {},
      el('p.stands', {}, fromWhere(one)),
      one.off && el('p.warning', {}, `${app.name} cannot use it here. ${one.off}`),
      one.foreign && el('p.warning', {}, `Somebody else wrote this. It may help ${app.name}, but it cannot allow anything: you are asked as always.`),
      odd && el('p.warning', {}, odd),
      el('p', { dir: 'auto' }, one.description), box,
      actions(!one.off && button('Use skill', () => write(app, `Use the skill ${quoted}: `), 'small white'), one.mine && button('Edit', () => write(app, `Change my skill ${quoted}: `), 'small'), one.mine && button('Delete skill', forget, 'small')));
  }
  function show({ last, link }) {
    const one = last.skill?.name === name ? last.skill : null;
    if (one?.gone) return area.show('gone', () => empty('This skill is no longer there.', button('Back', () => app.back(), 'small')));
    if (one) { const key = JSON.stringify(one); if (key !== drawn) { drawn = key; area.show(key, () => whole(one)); } return; }
    if (link === 'offline') return area.show('away', () => unreachable(app, 'this skill'));
    if (lost) return area.show('lost', () => empty(lost, button('Try again', () => { lost = ''; area.show('pending', () => pending(3)); load(); }, 'small')));
    area.show('pending', () => pending(3));
  }
  place.keep(hub.watch((now, before) => { if (now === before || now.last !== before.last || now.link !== before.link) show(now); }));
  return place;
}
