import { text, tool, whole } from '../tools/define.js';

export const definitions = [
  tool('screen_do', 'Click, type or press keys in the program you looked at. Uses the numbers of the last screen_look. Asks the person first, who can follow it on the phone.', {
    action: text('What to do.', { enum: ['click', 'type', 'key', 'scroll'] }),
    on: whole('The number from the list.'),
    text: text('What to type, a key such as ctrl+s or Enter, or up to scroll up.'),
    goal: text('What it is for, in a few words. The person sees it.'),
  }, ['action', 'goal']),
  tool('screen_look', 'See a program on the screen as a numbered list of its buttons, fields and texts. Look before every screen_do.', {
    app: text('Its name. Leave out to get the open programs.'),
    words: text('Only what holds these words.'),
  }),
];
