// Several parts of a job at the same time, and skills that Beeko learns.
import { definitions } from './definitions.js';
import { Learn } from './learn.js';
import { helpers, keepSkill } from './tools.js';

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'helpers', definitions, bodies: [helpers, keepSkill], parts: { learn: Learn },
  drawers: [
    { name: 'helpers', says: 'several parts of a big job at the same time, each with a lot to read', tools: ['helpers'],
      when: ['helpers', 'compare', 'research', 'several', 'in parallel', 'vergleiche', 'recherchiere', 'helfer', 'compara', 'compare', 'recherche', 'pesquisa'] },
    { name: 'learning', says: 'keep a job as a skill, forget one, take over memory and skills from another agent', tools: ['keep_skill'],
      when: ['skill', 'skills', 'openclaw', 'keep this as', 'learn this', 'remember how', 'fähigkeit', 'merk dir wie', 'habilidad', 'compétence'] },
  ],
  actions: {
    stopHelper: ({ runs }, phone, { id }) => runs.stopHelper(id),
    getSkill({ send, skills }, phone, { name }) {
      const skill = skills.whole(name);
      send(phone, { type: 'skill', name, ...(skill ? { description: skill.description, text: skill.text, mine: skill.mine, ...(skill.foreign && { foreign: true }), ...(skill.off && { off: skill.off }) } : { gone: true }) });
    },
    forgetSkill({ skills }, phone, { name }) { if (!skills.whole(name)?.mine) return 'This skill is not one of yours, so it stays.'; skills.forget(name); },
  },
  errors: { stopHelper: 'refused helper', getSkill: 'settingsError skill', forgetSkill: 'settingsError skill' },
  sent: ({ learn }, message) => learn?.sent(message),
};
