// The phones that may use Beeko.
import { after } from '../../../look/motion.js';
import { loader } from '../../../look/signs.js';
import { MAX } from '../../../shared/protocol.js';
import { pairing } from '../called.js';
import { el } from '../dom.js';
import { button, field, group, pending, row, when } from '../parts.js';
import { actions, changing, leaf, tellError, unreachable } from './leaf.js';
import { list, living, oneOpen } from './living.js';
import { phoneLine, phoneSince } from './words.js';

const AGAIN = 15_000; // The server does not tell when another phone comes or goes, so the open page asks.

export function phones(app) {
  const { hub } = app, among = oneOpen(), area = changing();
  const command = el('code'), all = group({ note: el('span', {}, 'To connect another phone, type ', command, ` on ${app.called({ whole: true })} and scan the QR code with that phone.`) });
  const rows = list({ box: all.querySelector('.rows'), make: (phone) => phoneRow(app, among, phone) });
  const lately = group({ title: 'Changed lately', note: `What your phones changed about what ${app.name} may do.` }), lines = list({ box: lately.querySelector('.rows'), key: ({ at, text }) => `${at} ${text}`, make: ({ at, text }) => living(row({ title: text, text: when(at) })) });
  const place = leaf(app, 'Phones', { load: () => hub.loadPhones() }, area.el), both = el('div.stack', {}, all, lately);
  let stop = null;
  const look = () => { stop = after(AGAIN, () => { if (hub.state.link === 'online') hub.loadPhones(); look(); }); };
  place.show = () => { stop?.(); look(); };
  place.hide = () => stop?.();
  place.keep(hub.watch(({ phones: known, told, link, pair }) => {
    command.textContent = pairing(app.brand, pair);
    if (!known) return link === 'offline' ? area.show('away', () => unreachable(app, 'your phones')) : area.show('pending', () => pending(2));
    rows.show(known);
    lines.show(told ?? []); lately.hidden = !told?.length;
    area.show('list', both);
  }), rows.end, lines.end, () => stop?.());
  return place;
}

/** Also used in Settings. */
export async function disconnect(app) {
  const yes = await app.sure(app.demo
    ? { title: 'End the demo?', text: 'You can start it again at any time.', yes: 'End demo', danger: false }
    : { title: 'Disconnect this phone?', text: `It can no longer reach ${app.called({ whole: true })}. To connect it again, you need a new pairing code.`, yes: 'Disconnect' });
  if (yes) app.leave({ tell: true });
}

function phoneRow(app, among, first) {
  let phone = first;
  const out = !phone.thisOne && button('Remove', remove, 'small', { 'aria-label': `Remove ${phone.name}` }); // In sight, because whoever has lost a phone is in a hurry.
  const line = row({ icon: 'phone', title: phone.name, text: phoneLine(phone), onclick: () => {}, end: out, more: true }), [title, state] = line.querySelectorAll('.words b, .words small');
  async function remove() {
    if (!(await app.sure({ title: `Remove ${phone.name}?`, text: 'It is cut off at once: its browser, its calls and its open cards too.', yes: 'Remove', no: 'Cancel' }))) return;
    out.wait(loader('run', { label: 'Removing it', size: 36 }));
    const result = await app.hub.removePhone(phone.id);
    out.wait(null);
    if (tellError(app, result)) app.toast(`${phone.name} is removed.`);
  }
  /** Two phones of the same kind can only be told apart by their names. */
  function inside(row_) {
    const name = app.hub.renamePhone && field({ label: 'Name', value: phone.name, autocomplete: 'off', maxlength: String(MAX.name), enterkeyhint: 'done', onenter: () => save() });
    async function save() {
      const wanted = name.value.trim();
      if (!wanted) return name.error('Give it a name.');
      if (wanted === phone.name) return row_.shut();
      const { ok, error } = await app.hub.renamePhone(phone.id, wanted);
      if (ok) row_.shut(); else name.error(error);
    }
    return { el: el('div.inside', {}, el('p', {}, phoneSince(phone)), name, actions(name && button('Save', save, 'small white'), phone.thisOne && button('Disconnect this phone', () => disconnect(app), 'small'))), name };
  }
  const mine = living(line, { among, inside });
  mine.update = (now) => {
    const { name } = mine.content ?? {};
    if (name && name.value === phone.name) name.value = now.name; // Another phone gave it a new one.
    phone = now; title.textContent = phone.name; state.textContent = phoneLine(phone); if (out) out.setAttribute('aria-label', `Remove ${phone.name}`);
  };
  return mine;
}
