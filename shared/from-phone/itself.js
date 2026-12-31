// What Beeko does by itself.
import { flag, isId, list, oneOf, time, words } from '../checks.js';

export const messages = {
  setItself: { 'id?': isId, 'every?': oneOf(0, 1, 2, 4), 'brief?': (value) => value === null || time(value), 'sources?': list(12, words(20)), 'quietNews?': flag, 'wake?': flag },   // every: hours between two looks with AI, 0 is never. wake: alarms of the server come in the quiet hours too
  getItself: {}, briefNow: {},
  setOrders: { 'id?': isId, on: flag, 'ids?': list(40, isId) }, // all standing orders at once, or these. on: true starts them again. Answered with jobs
  mute: { id: isId, 'off?': flag },                            // nothing more about this
};
