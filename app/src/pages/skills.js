// What Beeko knows how to do well.
import { skillsIn } from '../called.js';
import { el } from '../dom.js';
import { button, empty, group, pending, row } from '../parts.js';
import { isGoing, onGoing } from './later.js';
import { changing, examples, goTo, leaf, under, unreachable } from './leaf.js';
import { list, living } from './living.js';
import { goingAs, skill as one } from './skill.js';
import { lacksFor, skillName } from './words.js';

const TRY = [['book', 'Keep how you did this as a skill'], ['again', 'I come from OpenClaw. Take over my memory and my skills']];

export function skills(app) {
  const { hub } = app, area = changing();
  const own = el('code'), all = group({ note: el('span', {}, `A skill is a short text that tells ${app.name} how to do a job well. Your own ones are on ${app.called()}, in the folder `, own, '.') });
  const rows = list({ box: all.querySelector('.rows'), make: (skill) => skillRow(app, skill), key: (skill) => skill.name }), whole = el('div.stack', {}, all, examples(app, TRY));
  const none = () => empty(`There are no skills yet. A skill is a short text that tells ${app.name} how to do a job well.`, examples(app, TRY), app.free && button('See how to write one', () => goTo(app.brand.repo), 'small'));
  const place = leaf(app, 'Skills', { load: () => hub.loadSkills() }, area.el);
  function show({ skills: known, link, folder, last }) {
    own.textContent = skillsIn(app.brand, folder);
    if (!known) return link === 'offline' ? area.show('away', () => unreachable(app, 'the skills')) : area.show('pending', () => pending(4));
    const here = known.filter((skill) => !isGoing(goingAs(skill.name))).map((skill) => ({ ...skill, lacks: skill.off ? '' : lacksFor(skill, last) }))
      .sort((a, b) => Boolean(b.mine) - Boolean(a.mine) || Boolean(a.off || a.lacks) - Boolean(b.off || b.lacks)); // What the person has made is what they look for, and then what works now.
    rows.show(here);
    area.show(here.length ? 'list' : 'none', here.length ? whole : none);
  }
  const has = hub.state.abilities;
  place.keep(hub.follow(({ link }) => link, (link) => { if (link !== 'online') return; if (has.includes('connect')) hub.tell({ type: 'getConnections' }); if (has.includes('browser')) hub.tell({ type: 'getBrowser' }); }), hub.watch(show), onGoing(() => show(hub.state)), rows.end);
  return place;
}

function skillRow(app, first) {
  const line = row({ icon: 'book', title: skillName(first.name), text: first.description, onclick: () => app.open('skill', one(app, first)), more: true, end: first.mine && el('small.tag', {}, first.foreign ? 'Taken over' : 'Yours') });
  const why = under(line), mine = living(line);
  mine.update = (skill) => {
    line.querySelector('small').textContent = skill.description;
    why.textContent = skill.off ? `Off. ${skill.off}` : skill.lacks; why.hidden = !why.textContent;
    mine.el.classList.toggle('off', Boolean(skill.off || skill.lacks));
  };
  mine.update(first);
  return mine;
}
