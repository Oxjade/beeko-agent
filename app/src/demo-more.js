// What the made-up server answers for the abilities. Each has a file of its own in demo/.
import * as connect from './demo/connect.js';
import * as helpers from './demo/helpers.js';
import * as itself from './demo/itself.js';
import * as machines from './demo/machines.js';
import * as people from './demo/people.js';
import * as ring from './demo/ring.js';
import * as watch from './demo/watch.js';
import * as web from './demo/web.js';

const all = { people, browser: web, connect, helpers, itself, machines, ring, watch }; // Whoever says "call" means a call, also when a table is booked with it.
export const more = Object.assign({}, ...Object.values(all).map((one) => one.hears));
/** More stories for demo-stories.js: [words that fit, the story]. They come first, because their words are the narrower ones. */
export const stories = Object.values(all).flatMap((one) => one.stories ?? []);
/** The abilities that the made-up server has: those whose file answers something. */
export const abilities = Object.keys(all).filter((name) => Object.keys(all[name].hears).length > 0);
