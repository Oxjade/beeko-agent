// How to get a code from the server, and the way in without a camera: pasting the link.
import { parsePairLink } from '../../shared/protocol.js';
import { guideAt, pairing } from './called.js';
import { el } from './dom.js';
import { mountCubes } from './cubes.js';
import { headline } from './headline.js';
import { button, field } from './parts.js';
import { round } from './screens.js';

/** What the three steps leave out: other ways to run Beeko, and whether it can be installed at all. */
function notes(app) {
  const guide = guideAt(app), see = guide ? el('a', { href: guide, target: '_blank', rel: 'noopener noreferrer' }, 'the guide') : 'the guide';
  return el('p.note', {}, 'With Docker or on a PC, see ', see, '. ', ...(app.free ? [`It also shows how to install ${app.brand.name}.`] : [`${app.brand.name} cannot be installed yet. `, el('button', { type: 'button', onclick: () => app.startDemo() }, 'Try the demo'), '.']));
}

/** A sheet with one field. onlink gets a link that looks right, and resolves when the next place is there. */
export function pasteLink(app, onlink) {
  const link = field({ label: 'Pairing link', type: 'url', autocapitalize: 'off', autocomplete: 'off', enterkeyhint: 'go', onenter: () => use() });
  const use = () => {
    if (!link.value.trim()) return link.error('Copy the link under the QR code and paste it here.');
    if (!parsePairLink(link.value)) return link.error('That is not a pairing link. Copy the whole link under the QR code.');
    onlink(link.value).then(() => sheet.close('used')); // In this order, or Beeko flies back to the page below first.
  };
  if (app.device.canPaste) link.input.after(el('button.eye', { type: 'button', onclick: async () => { const text = await app.device.paste(); if (!text) return link.input.focus(); link.value = text.trim(); link.error(); if (parsePairLink(text)) use(); } }, 'Paste'));
  const sheet = app.sheet({ title: 'Paste the link', children: [el('p.soft', {}, 'It stands under the QR code. Send it to this phone in a way that only you can read: until it is used, it is as good as a password.'), link, button('Connect', use)] });
}

export function connect(app) {
  import('./welcome-hands.js'); // So that the hands are there when the code is found.
  const slot = el('div.code-slot', { 'aria-hidden': 'true' }), canvas = app.stage?.renderer.domElement;
  let cubes = mountCubes(app.stage, () => {
    const box = slot.getBoundingClientRect(), from = canvas.getBoundingClientRect();
    return { x: box.left - from.left + box.width / 2, y: box.top - from.top + box.height / 2, size: Math.min(box.width * 0.62, box.height * 0.78) };
  });
  cubes.fade(0);
  cubes.build();
  const meet = (link) => { const given = cubes; cubes = null; screen.classList.add('over'); return app.go('handshake', { link, cubes: given }, { under: 'all' }); };
  let here = 0, below = 0;
  const show = () => cubes?.fade(here * (1 - below));
  const screen = el('section.screen.connect', { 'aria-label': 'Connect' },
    el('header.top', {}, el('div.bar', {}, round('back', 'Back', () => app.back()), el('i.spark', { 'aria-hidden': 'true' })), headline('Connect your server', { delay: 160 })),
    slot,
    el('ol.steps', {}, el('li', {}, el('span', {}, 'On the server, type: ', el('code', {}, pairing(app.brand)))), el('li', {}, 'A QR code appears in the terminal.'), el('li', {}, 'Scan it with this phone.')),
    notes(app),
    el('div.foot', {}, button('Scan the code', () => app.go('scan')), button('Paste the link instead', () => pasteLink(app, meet), 'plain')));
  return {
    el: screen,
    move(at) { here = at; show(); },
    cover(at) { below = at; show(); },
    remove() { cubes?.remove(); },
  };
}
