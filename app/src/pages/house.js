// Lights, heating and doors through Home Assistant.
import { fullAddress } from '../../../shared/address.js';
import { MAX } from '../../../shared/protocol.js';
import { loader } from '../../../look/signs.js';
import { el } from '../dom.js';
import { button, field, group, pending, row } from '../parts.js';
import { actions, changing, leaf, tellError, tries, unreachable } from './leaf.js';
import { living, oneOpen } from './living.js';
import { host } from './words.js';

const TOKEN = 'Home Assistant makes the token: open your profile there, then Security, and create a long-lived access token.';

export function house(app) {
  const { hub } = app, among = oneOpen(), area = changing();
  const place = leaf(app, 'Lights and home', { note: 'Lights, heating and locks, through Home Assistant.' }, area.el);
  const home = () => hub.state.settings?.home;

  /** Address and token. ok() is called when Home Assistant has answered. */
  function form(ok) {
    const address = field({ label: 'Address', type: 'url', value: home()?.url ?? '', placeholder: 'http://homeassistant.local:8123', autocapitalize: 'off', autocomplete: 'off', maxlength: String(MAX.address), onenter: () => token.input.focus() });
    const token = field({ label: 'Home Assistant token', type: 'password', autocomplete: 'off', maxlength: String(MAX.key), hint: home() ? 'Leave it empty to keep the one you have.' : TOKEN, onenter: () => save() });
    const main = button('Check and save', () => save());
    // One that Home Assistant made itself. The token goes there only after somebody has compared it.
    const why = el('p.warning', {}), print = el('p.exact', {}), agree = button('It is the same', () => save(print.dataset.whole, agree));
    const paper = el('div.stack.fields', { hidden: true }, why, print, el('p.soft', {}, 'Open Home Assistant in the browser of a computer and look at its certificate, beside the address. The SHA-256 there has to be this one.'), agree);
    const compare = (wanted, words = '') => { paper.hidden = !wanted; main.hidden = Boolean(wanted); why.textContent = words; print.dataset.whole = wanted ?? ''; print.replaceChildren(...(wanted ?? '').split(/(?<=:)/).flatMap((pair) => [pair, el('wbr')])); };
    for (const one of [address, token]) one.input.addEventListener('input', () => compare());
    async function save(agreed, go = main) {
      if (go.classList.contains('waiting')) return;
      address.error(); token.error();
      if (!address.value.trim()) return address.error('Enter the address of your Home Assistant.');
      address.value = fullAddress(address.value); // So the person sees what is really used.
      go.wait(loader('bee', { label: 'Checking', size: 44 }));
      const { ok: works, error, print: shown } = await hub.want({ type: 'setHome', id: undefined, url: address.value, ...(token.value.trim() && { token: token.value.trim() }), ...(agreed && { print: agreed }) }, ['settings', 'settingsError'],
        (answer) => (answer.type === 'settings' ? answer.settings.home?.ready && { ok: true } : (!answer.about || answer.about === 'home') && { ok: false, error: answer.error, print: answer.print }));
      go.wait(null);
      if (shown) { compare(shown, error); return app.announce(error); }
      if (!works) { compare(); (/token/i.test(error) ? token : address).error(error); return; }
      compare();
      app.orb.happy(); app.device.buzz('done');
      ok?.();
    }
    return { address, token, go: el('div.stack.fields', {}, main, paper) };
  }

  function connected() {
    const line = row({ icon: 'home', title: host(home().url), text: 'Connected', onclick: () => {}, more: true });
    const mine = living(line, { among, inside(row_) {
      const { address, token, go } = form(() => { row_.shut(); app.toast('Saved. Home Assistant answers.'); });
      return { el: el('div.inside', {}, address, token, go, actions(button('Disconnect', remove, 'small'))) };
    } });
    const whole = el('div.stack', {}, group({}, mine.el), el('section.group', {}, el('h2', {}, 'Things to ask'), tries(app, [['bulb', 'Which lights are on?'], ['bulb', 'Turn off all the lights'], ['home', 'Which devices do not answer?']])));
    whole.show = () => { line.querySelector('b').textContent = host(home().url); };
    return whole;
  }
  function open() { const { address, token, go } = form(() => app.toast('Your home is connected.')); return el('div.stack.fields', {}, el('p.soft', {}, 'Home Assistant is a free program for smart homes. Connect it to control lights, heating, plugs and locks from here.'), address, token, go); }
  async function remove() {
    if (await app.sure({ title: 'Disconnect your home?', text: `I can no longer see or change anything there. The token is deleted from ${app.called({ whole: true })}.`, yes: 'Disconnect' })) tellError(app, await hub.removeHome());
  }

  let whole = null;
  place.keep(hub.watch(({ settings, link }) => {
    if (!settings) return link === 'offline' ? area.show('away', () => unreachable(app, 'your home')) : area.show('pending', () => pending(1));
    if (!settings.home?.ready) { whole = null; return area.show('form', open); }
    area.show('home', () => (whole = connected()));
    whole?.show();
  }));
  return place;
}
