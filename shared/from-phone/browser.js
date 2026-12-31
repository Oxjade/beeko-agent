// The browser on the server: taking it over, and how Beeko searches.
import { flag, isId, number, oneOf, whole, words } from '../checks.js';

export const messages = {
  getBrowser: {},                                              // state, search and the sites where Beeko is signed in
  setBrowser: { 'id?': isId, 'install?': flag, 'stop?': flag, 'remove?': flag, 'signOut?': words(253) },   // signOut: a site, or '*' for all of them
  setSearch: { 'id?': isId, use: oneOf('', 'deepseek', 'searxng', 'brave', 'tavily', 'duckduckgo'), 'address?': words(2000), 'key?': words(2000) },
  browserTake: { width: whole, height: whole },                // the size of the picture on this phone, in its own points
  browserDo: { do: oneOf('tap', 'scroll', 'text', 'key', 'reload', 'pick'), 'x?': number, 'y?': number, 'dy?': number, 'text?': words(2000), 'key?': words(20) },   // reload: once more, with everything on. pick: the answer to browserLive.asks
  browserWatch: { on: flag, 'take?': flag },                    // looks on while Beeko works in the browser. take: and wants to have it, as soon as the step that goes on is done
  browserSeen: { n: whole },                                   // this picture is on the screen, so the next one may come
  browserBack: { 'stay?': flag },                              // false: signed in only until the browser closes
};
