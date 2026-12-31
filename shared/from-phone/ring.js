// How Beeko reaches a phone that is closed.
import { flag, some } from '../checks.js';

export const messages = {
  /** What the browser or the phone gave, for this phone alone. Sent again with every change. words: the locked screen may say what it is about. app: the phone app, which rings for reminders by itself. try: ring once in five seconds. */
  pushOn: { endpoint: some(1000), p256dh: some(200), auth: some(60), 'words?': flag, 'app?': flag, 'try?': flag }, pushOff: {},
  looking: { on: flag },                                       // the app is open and in front
};
