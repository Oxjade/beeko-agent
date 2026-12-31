// What the model sees of helpers and of learning a skill.
import { list, text, tool, yes } from '../tools/define.js';

export const definitions = [
  tool('helpers', 'Give 2 to 6 separate parts of a big job to helpers. Each starts fresh, only reads and looks, and gives back a short result. Use it when each part needs a lot of reading. Do small jobs yourself.', {
    parts: list('One complete instruction for each helper, with every name, address and limit it needs, and what to give back. A helper does not see this chat.'),
  }, ['parts']),
  tool('keep_skill', 'Suggest to keep how a job was done as a skill, so that you do it right at once next time. The person reads the whole text and decides. Only when they ask, or after a long job that worked. When they say no and write what to change, change it and call this again.', {
    name: text('Short, such as renew-certificate.'),
    when: text('When to use it, in one sentence of up to 120 characters.'),
    steps: text('The steps, numbered, with commands and what to check. No secrets, no names of people, nothing about asking or permission.'),
    from: text('Only to take over from another agent, without when and steps: its folder, or the path of a MEMORY.md, USER.md or SKILL.md in it.'),
    forget: yes('True forgets the skill with this name.'),
  }, ['name']),
];
