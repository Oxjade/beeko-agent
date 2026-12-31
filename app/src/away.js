// Is the server out of reach? It is said only when it lasts, because a phone that wakes up is without its server for a moment.
import { after, now } from '../../look/motion.js';
import { called } from './called.js';

const PATIENCE = 2; // Seconds without the server before it is said.
const SLOW = 7;     // The same while the first try to connect is still running.

const Server = ({ hubName }) => called(hubName, { start: true }), server = ({ hubName }) => called(hubName);
/** The same words on every screen. Each takes the state of the hub, for the name of the server. */
export const reach = {
  why: (state) => `${Server(state)} is offline. Check that it is running and that this phone ${state.https ? 'has internet' : 'is on its network or VPN'}.`,
  later: 'What you write is sent later.',
  during: (state) => `${Server(state)} went offline. The rest appears here when it is back.`,
  back: (state) => `${Server(state)} is back online.`,
};

/** Somebody answers there, and it still does not work. why comes from the connection. */
const whys = {
  unknown: (state) => `Another server answers at this address. The app keeps trying and nothing is lost. If you removed this phone on ${server(state)}, scan a new code.`,
  'old computer': (state) => `Beeko on ${server(state)} is too old for this app. Update it there.`,
  'old app': (state) => `This app is too old for Beeko on ${server(state)}. Update the app.`,
};
export const reasonOf = (state) => (whys[state.why] ?? reach.why)(state);

/** now is true while the server is away. follow(fn) calls fn(now) at once and after every change, and returns a function that ends it. */
export function createAway(hub) {
  const ears = new Set();
  let away = false, since = null, timer = null;
  function tell(next) { if (next === away) return; away = next; for (const fn of [...ears]) fn(away); }
  function look() {
    timer?.(); timer = null;
    if (away || since === null) return;
    const left = (hub.state.link === 'offline' ? PATIENCE : SLOW) - (now() - since);
    if (left < 0.01) tell(true); else timer = after(left * 1000, look);
  }
  hub.follow((state) => state.link, (link) => {
    if (link === 'offline' || link === 'connecting') { since ??= now(); look(); return; }
    since = null; look(); tell(false);
  });
  return { get now() { return away; }, follow(fn) { ears.add(fn); fn(away); return () => ears.delete(fn); } };
}
