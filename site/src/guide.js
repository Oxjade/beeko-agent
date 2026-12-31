// The guide: the menu, the loaders, the buttons that copy, and the list of parts. No Three.js here.
import { after, now, onDraw, viewHeight } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { buddy } from '../../look/voice.js';
import { mountCopy } from './copy.js';
import { mountMenu } from './menu.js';
import { mountToc } from './toc.js';

const $$ = (query, root = document) => [...root.querySelectorAll(query)];

const slot = document.querySelector('.guide-face');
mountMenu({ twin: slot });
for (const spot of $$('[data-loader]')) spot.append(loader(spot.dataset.loader, { label: spot.dataset.label, size: 64 }));

mountCopy();

// A reader on the phone needs this page on the machine with the terminal: here is its address, and a way to send it there.
const [address, send] = $$('.on-phone > [hidden]'), link = location.origin + location.pathname;
address.textContent = location.host + location.pathname;
address.hidden = send.hidden = false;
const offer = navigator.share ? 'Send me the link' : 'Copy the link';
send.textContent = offer;
send.addEventListener('click', async () => {
  try {
    if (navigator.share) { await navigator.share({ title: document.title, url: link }); return; }
    await navigator.clipboard.writeText(link);
    send.textContent = 'Copied';
  } catch (error) {
    if (error.name === 'AbortError') return;
    getSelection().selectAllChildren(address);
    send.textContent = 'Selected';
  }
  after(1800, () => { send.textContent = offer; });
});

// Beeko says hello and then reads along: it looks at the line under the pointer, or down at the text.
const face = buddy({ size: slot.clientWidth, seed: 3 });
slot.append(face.el);
let near = -9;
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || now() - near < 0.12) return;
  near = now();
  const box = slot.getBoundingClientRect(), x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2, far = Math.hypot(x, y) || 1, turn = 0.3 + 0.3 * Math.min(1, far / 600);
  face.look((x / far) * turn, (y / far) * turn);
}, { passive: true });
after(500, () => { face.mood('happy'); after(1500, () => face.mood('idle')); });

// The part being read is the last one whose headline has crossed a line in the upper third of the window.
const toc = mountToc(document.querySelector('.toc')), parts = toc.links.map((link) => document.querySelector(link.hash));
function follow() {
  const tall = viewHeight(), end = innerHeight + scrollY > document.documentElement.scrollHeight - 4;
  toc.go(end && scrollY > 4 ? parts.length - 1 : Math.max(0, parts.findLastIndex((part) => part.getBoundingClientRect().top < Math.max(170, tall * 0.34))));
}
onDraw(follow);
follow();
// Smooth from now on, but not on the way back to the place the browser restores.
addEventListener('load', () => after(200, () => document.documentElement.classList.add('glides')));
