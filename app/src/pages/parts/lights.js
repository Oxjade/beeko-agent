// On the page Connections: the way to the lights, which have a page of their own in the menu. Whoever looks for Home Assistant here finds it too.
import { group, row } from '../../parts.js';
import { living } from '../living.js';
import { host } from '../words.js';

/** @returns {Node[]} the groups with their rows. An empty list hides it. place.keep(off) ends what watches. */
export function rows(app, place) {
  const line = row({ icon: 'home', title: 'Home Assistant', text: ' ', onclick: () => app.go('house') }), small = line.querySelector('small');
  place.keep(app.hub.follow(({ settings }) => (settings?.home?.ready ? settings.home.url : ''), (url) => { small.textContent = url ? host(url) : 'Lights, heating and locks'; }));
  return [group({ title: 'Lights and home' }, living(line).el)];
}
