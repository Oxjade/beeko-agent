// The pages, words and signs that the abilities add to the app. Only this list is loaded with the app. Everything else comes when it is needed.
import { names } from '../../shared/from-hub/index.js';
import { el } from './dom.js';

/** Messages whose last one the app keeps as it came, in state.last. */
export const kept = new Set(names);

const page = (load, name, kind = 'push') => ({ kind, make: async (...all) => (await load())[name](...all) });
/** More places for the table in main.js. */
export const pages = {
  connections: page(() => import('./pages/connections.js'), 'connections'),
  live: page(() => import('./live.js'), 'live', 'rise'),
};
/** A seat for the line about the browser of the server, see at-browser.js. Nothing of it is loaded before there is something to say. */
export function browserSeat(app) {
  let line, gone;
  const seat = el('div.at-seat'), off = app.hub.follow(({ last }) => last.browserLive, (live) => { if (live && live.state !== 'closed') line ??= import('./at-browser.js').then(({ fill }) => gone || fill(app, seat)); });
  seat.end = () => { off(); gone = () => {}; line?.then((end) => end()); };
  return seat;
}
/** More words for the menu: [place, word, before which one]. */
export const entries = [['connections', 'Connections', 'house']];
/** The sign on a card, by what it is about. */
export const signs = { mail: 'mail', calendar: 'calendar', contacts: 'person', connection: 'link', browser: 'globe', message: 'chat', call: 'phone', order: 'clock', skill: 'book' };
/** The word on the button of a card, by the beginning of its title. A held one says "Hold to" before it. */
export const verbs = [
  [/^Let .+ do this by itself/, 'Start'], [/^Let .+ approve things on /, 'Allow'], [/^Take .+ off /, 'Remove'], [/^Let .+ use /, 'Allow'], [/^Take over the browser/, 'Open the browser'], [/^Fill in and press /, 'Submit'], [/^Press /, 'Allow'], [/^Type this into /, 'Allow'], [/^Give .+ to /, 'Allow'],
  [/^Pause (this order|these orders)\?$/, 'Pause'], [/^Look at (this|these) /, 'Allow'], [/^Send this to /, 'Allow'], [/^Open this address/, 'Open'], [/^Install /, 'Install'], [/^Send (this (mail|text|message)|a text to )/, 'Send'], [/^Save this draft/, 'Save draft'], [/^Put .+ in a draft/, 'Add to draft'], [/^Move ([2-9]|\d\d+) mails /, 'Move'], [/^Move /, 'Move'], [/^Add /, 'Add'],
  [/^Invite /, 'Send invite'], [/^Accept /, 'Accept'], [/^Decline /, 'Decline'], [/^Put .+ back into /, 'Restore'], [/^(Save .+|Add this to .+) in your contacts\?$/, 'Save'], [/^Remove "/, 'Remove'], [/^Search with your /, 'Allow'], [/^Search for /, 'Search'], [/^Use /, 'Allow'], [/^Call /, 'Call'], [/^Keep /, 'Keep'], [/^Restart /, 'Restart'], [/^Stop /, 'Stop'], [/^Shut down /, 'Shut down'], [/^Switch .+ off/, 'Turn off'], [/^Switch .+ on/, 'Turn on'], [/^Pause /, 'Pause'], [/^Go back to /, 'Go back'], [/^Take a snapshot /, 'Take snapshot'], [/^Back up /, 'Back up'], [/^Trust this /, 'Trust'], [/ asks: .* Answer yes\?$/, 'Answer yes'],
];
