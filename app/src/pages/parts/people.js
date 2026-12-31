// On the page Connections: texts and calls. The own apps of this phone, a number of Beeko's own, and whom Beeko leaves alone.
import { button, field, group, inClockOf, pending, row, when } from '../../parts.js';
import { el } from '../../dom.js';
import { thing } from '../../push.js';
import { actions, tellError, under } from '../leaf.js';
import { living, oneOpen } from '../living.js';

/** The country codes that have one or two figures. All others have three. */
const CODE = /^\+(1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\d{3})(\d+)$/;
/** "+12125550199" as people write it. The server sends the numbers with a plus and figures only. Pure. */
export function shown(number = '') {
  const [, code, rest] = CODE.exec(number) ?? [];
  if (!code) return number;
  return `+${code} ${code === '1' && rest.length === 10 ? rest.replace(/^(...)(...)/, '$1 $2 ') : rest.replace(/(\d{3})(?=\d{2})/g, '$1 ')}`;
}
/** "Today: 1 of 5 calls, 3 of 20 texts". Pure. */
export const todaySays = ({ calls, texts, mostCalls, mostTexts }) => `Today: ${calls} of ${mostCalls} calls, ${texts} of ${mostTexts} texts`;
/** What the row of the own number says: its line, the second line, and what is not as it should be. Pure. line: what the server sent. */
export function numberSays(line) {
  if (!line.account) return { text: 'Not set up. With one, Beeko sends texts and makes calls by itself, each after your yes.', today: '', needs: '' };
  if (!line.number) return { text: 'Connected to Twilio', today: '', needs: 'Choose which number Beeko uses.' };
  return { text: shown(line.number), today: todaySays(line.today), needs: inClockOf(line.trouble ?? '') || voiceSays(line) };
}
/** Why calls are not what they could be, or ''. Pure. */
export const voiceSays = ({ calls, voice }) => (!calls || !voice || voice === 'ready' ? '' : voice === 'slow' ? 'Beeko answers slowly on this server.' : 'Beeko has no voice for calls yet, so it only sends texts.');
export const neverSays = ({ length }) => (length ? `${length} ${length === 1 ? 'number' : 'numbers'}` : 'Nobody is on this list');

/** @returns {Node[]} the group with its rows. place.keep(off) ends what watches. */
export function rows(app, place) {
  const { hub } = app, whole = group({ title: 'Calls and texts' }), box = whole.querySelector('.rows'), wait = pending(3), among = oneOpen();

  const opens = app.device.can().includes('open');
  const phone = living(row({ icon: 'phone', title: `From this ${thing(app.device)}`, text: opens ? 'Ready. Your own app opens with the text or the number, and the last step is yours.' : 'Only on a phone. There your own app opens with the text or the number.' }));

  const own = row({ icon: 'chat', title: "Beeko's own number", text: ' ', onclick: () => open(app), more: true }), small = own.querySelector('small'), today = under(own), problem = under(own), number = living(own);
  problem.classList.add('needs');

  // ---- Whom Beeko leaves alone ----
  const stops = row({ icon: 'mute', title: 'Never call or write to', text: ' ', onclick: () => {}, more: true }), many = stops.querySelector('small');
  let list = null, all = [];
  const never = living(stops, { among, inside() {
    const names = el('div.stack.tight.nevers'), typed = field({ label: 'Add a number', type: 'tel', autocomplete: 'off', placeholder: '+1 212 555 0143', maxlength: '32', enterkeyhint: 'done', onenter: () => add() }), go = button('Add', () => add(), 'small white');
    async function add() {
      typed.error();
      const wanted = typed.value.trim();
      if (!wanted) return typed.error('Write the number, with its country code.');
      const { ok, error } = await hub.change({ type: 'addNever', id: undefined, number: wanted }, 'line', 'line');
      if (!ok) return typed.error(error);
      typed.value = ''; app.device.buzz('light');
      return undefined;
    }
    list = names; fill();
    return { el: el('div.inside', {}, names, el('p.soft', {}, 'Whoever answers "stop" to a text, or does not want to be called again, stands here by itself.'), typed, actions(go)), shut: () => { list = null; } };
  } });
  function fill() {
    list?.replaceChildren(...all.map(({ number: one, why, at }) => el('div.site', {}, el('span', {}, el('b', {}, shown(one)), el('small', {}, `${when(at, { time: false })}: ${why}`)), button('Remove', () => remove(one, why), 'small', { 'aria-label': `Remove ${shown(one)}` }))));
    if (list) list.hidden = !all.length;
  }
  async function remove(one, why) {
    if (!(await app.sure({ title: `Allow calls and texts to ${shown(one)} again?`, text: `${why} Beeko still asks you before each one.`, yes: 'Allow', no: 'Cancel' }))) return;
    if (tellError(app, await hub.change({ type: 'removeNever', id: undefined, number: one }, 'line', 'line'))) app.toast(`${shown(one)} is off the list.`);
  }

  box.replaceWith(wait);
  box.append(phone.el, number.el, never.el);
  place.keep(
    hub.follow(({ link }) => link, (link) => { if (link === 'online') hub.tell({ type: 'getLine' }); }),
    hub.follow(({ last }) => last.line?.line, (line) => {
      if (!line) return;
      const says = numberSays(line);
      small.textContent = says.text;
      today.textContent = says.today; today.hidden = !says.today;
      problem.textContent = says.needs; problem.hidden = !says.needs;
      all = line.never; many.textContent = neverSays(all); fill();
      wait.replaceWith(box);
    }),
    phone.end, number.end, never.end,
  );
  return [whole];
}

/** Opens the page of the own number. */
export async function open(app) {
  const { number } = await import('../number.js');
  if (app.places.has('number')) return; // A second tap, while the page was on its way.
  app.open('number', number(app), { kind: 'push' });
}
