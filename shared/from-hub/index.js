// What the server sends for its abilities. The app reads it mildly (from-hub.js), its tests strictly (app/test/shapes.js), and kit holds the checks of the reader.
// Nothing here needs a new VERSION: both sides pass over what they do not know.
import * as base from './base.js';
import * as browser from './browser.js';
import * as connect from './connect.js';
import * as helpers from './helpers.js';
import * as itself from './itself.js';
import * as machines from './machines.js';
import * as people from './people.js';
import * as ring from './ring.js';
import * as watch from './watch.js';

const all = [base, browser, connect, helpers, itself, machines, people, ring, watch];
export const messages = (kit) => Object.assign({}, ...all.map((one) => one.messages(kit)));
/** The names alone. The app keeps the last one of each in state.last. */
export const names = Object.keys(messages(new Proxy({}, { get: () => () => true })));
/** What the settings, a chat message, a card and a schedule hold beyond the base. */
export const more = (kit) => Object.fromEntries(['settings', 'chat', 'card', 'job'].map((part) => [part, Object.assign({}, ...all.map((one) => one[part]?.(kit)))]));
