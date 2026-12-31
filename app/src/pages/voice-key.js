// The form for a voice service: which one, what it costs, who gets the text, and the key.
import { offered } from '../../../shared/voices.js';
import { MAX } from '../../../shared/protocol.js';
import { loader } from '../../../look/signs.js';
import { el } from '../dom.js';
import { button, field } from '../parts.js';
import { segments } from './choose.js';
import { costOf, gapIn, toldOf } from './voice-words.js';

/** Returns the parts of the form. ok() is called when the service has answered and the key is saved. */
export function keyForm(app, ok) {
  const services = offered();
  let service = services[0];
  const cost = el('p.soft'), told = el('p.soft'), site = el('a.out', { target: '_blank', rel: 'noopener noreferrer' }), needs = el('span');
  const key = field({ label: 'Key', type: 'password', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'go', maxlength: String(MAX.key), onenter: () => save() });
  const go = button('Check and save', () => save());
  function show() {
    cost.textContent = costOf(service); told.textContent = toldOf(service); needs.textContent = service.needs ? ` ${service.needs}` : '';
    site.href = service.keys; site.textContent = `Make one at ${service.name}`;
  }
  async function save() {
    if (go.classList.contains('waiting')) return;
    const gap = gapIn(key.value);
    key.error(gap);
    if (gap) return key.input.focus({ preventScroll: true });
    go.wait(loader('bee', { label: 'Checking', size: 44 }));
    const { ok: works, error } = await app.hub.setVoice({ by: 'service', service: service.id, key: key.value.trim() });
    go.wait(null);
    if (!works) return key.error(error);
    key.value = '';
    app.orb.happy(); app.device.buzz('done'); app.toast(`Saved. ${service.name} is the voice now.`);
    ok();
  }
  show();
  return [...(services.length > 1 ? [segments({ label: 'Service', options: services.map((one) => [one, one.name]), value: service, onchange: (one) => { service = one; key.error(); show(); } })] : []),
    cost, key, el('p.soft', {}, 'No key yet? ', site, '.', needs), told, go];
}
