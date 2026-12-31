// What the model sees of the web.
import { list, text, tool, whole } from '../tools/define.js';

export const definitions = [
  tool('hand_over', 'Ask the person to do something on the open page themselves: sign in, type a password, a code or card details, prove that they are human, or press the button that buys. Never ask for these in the chat. Waits until they are done.', {
    why: text('What they have to do there, in one short sentence without an address.'),
  }, ['why']),
  tool('open_page', 'Open a web page in the browser on the server, to sign in, click or fill in forms. Shows the page as text, with a number before everything that can be used. To only read a page, use read_page.', {
    url: text('Full address. Leave out to look at the open page again.'),
    words: text('Show only lines that hold these words.'),
    from: whole('Line to go on from when the page was cut.'),
    seconds: whole('Wait this long first, when the page is still loading.'),
  }),
  tool('search_web', 'Search the web. Gives titles, addresses and short summaries. Then read the best ones with read_page: summaries are often old. In the answer, write the full address of the page beside each price, date or other fact that you took from it.', {
    words: text('What to search for.'),
    days: whole('Only pages from this many days.'),
  }, ['words']),
  tool('use_page', 'Do steps on the open page, in order. Put all fields of a form and its button in one call. Shows what changed.', {
    steps: list('Each one is: "click N", "type N: the words", "choose N: Passports", "file N: ~/Documents/passport.pdf", "key Enter", "scroll down" or "back". N is the number in [ ] on the page. Dates as 2027-01-15.'),
    why: text('What this does, in plain words for the person.'),
  }, ['steps', 'why']),
];
