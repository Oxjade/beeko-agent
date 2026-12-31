// The menu of every page: a bar on a laptop, a full screen on a phone. The build writes menuHtml() into the page where it
// says {{menu}}, and the page's script calls mountMenu().
import { calm, clamp, now, onDraw, onMove, Spring } from '../../look/motion.js';
import { buddy } from '../../look/voice.js';
import { mountEntries } from './menu-pictures.js';
import { mountPanel } from './menu-panel.js';
import { mountSheet } from './menu-sheet.js';

// Every word and where it goes. '#talk' is a section of the front page, 'guide.html' another page.
// A word is bright while its section is in view. `lit` names more sections that belong to it.
const words = [
  { name: 'Features', lit: ['story', 'talk', 'thinks', 'app', 'abilities'], entries: [
    { picture: 'computer', name: 'Your server', line: 'Status, services, files and disk', to: '#your-server' },
    { picture: 'internet', name: 'Your network', line: 'Gateway, DNS and speed diagnostics', to: '#your-network' },
    { picture: 'home', name: 'Your home', line: 'Coming later: lights and heating', to: '#your-home' },
    { picture: 'voice', name: 'Talk to it', line: 'Planned: speak instead of typing', to: '#talk' },
    { picture: 'plans', name: 'It thinks first', line: 'Makes a plan and remembers', to: '#thinks' },
  ] },
  { name: 'How it works', to: '#how', lit: ['hands', 'runs'] },
  { name: 'Security', to: '#security' },
  { name: 'Pricing', to: '#pricing', lit: ['compared'] },
  { name: 'Get it', to: '#get' },
  { name: 'Guide', to: 'guide.html' },
];
const today = 'guide.html#today';
// The brightest button does the next useful thing. In the guide that is the first line to copy.
const begin = (page, name) => (page === 'guide.html' ? { to: 'guide.html#install', text: ['Install', name] } : { to: 'guide.html', text: ['Get started', 'free'] });

const github = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

// `open` says that the code is public. Until then a link to it would only show an error, so other links stand in its place.
export function menuHtml({ name, repo, demo, open, page = 'index.html' }) {
  const address = (to) => {
    const [file, id] = to.split('#');
    return (file || 'index.html') === page ? `#${id ?? 'top'}` : (file || 'index.html') + (id ? `#${id}` : '');
  };
  const { to: start, text } = begin(page, name);
  const quiet = (to, text) => `<a class="nav-github" href="${to}">${text}</a>`, works = quiet(address(today), 'What works today');
  const code = open && `<a class="nav-github" href="${repo}" aria-label="${name} on GitHub">${github}GitHub</a>`;
  const here = (to) => (to === page ? ' aria-current="page"' : '');
  const entry = ({ picture, name, line, to }) => `<li><a class="nav-entry" href="${address(to)}"><i data-picture="${picture}" aria-hidden="true"></i><b>${name}</b> <span>${line}</span></a></li>`;
  const word = ({ name, lit = [], to, entries }) => (entries
    ? `<li class="nav-more" data-lit="${lit.join(' ')}"><button type="button" class="nav-word" aria-expanded="false" aria-controls="nav-more"><span>${name}</span><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5L6 6.5L11 1.5"/></svg></button><div class="nav-panel" id="nav-more"><ul>${entries.map(entry).join('')}<li class="nav-last"><a href="${address(today)}">What works today</a></li></ul></div></li>`
    : `<li data-lit="${[to.split('#')[1], ...lit].filter(Boolean).join(' ')}"><a class="nav-word" href="${address(to)}"${here(to)}><span>${name}</span></a></li>`);
  return `<header class="nav${page === 'index.html' ? ' quiet' : ''}">
  <div class="nav-ground" aria-hidden="true"></div>
  <a class="nav-brand" href="${address('#top')}" aria-label="${name}, to the start"><span class="nav-face" aria-hidden="true"></span><span class="wordmark">${name}</span></a>
  <nav id="menu" aria-label="Main menu"><ul class="nav-words">${words.map(word).join('')}</ul>
    <div class="nav-foot"><a class="button" href="${address(start)}">${text.join(' ')}</a><div class="nav-quiet">${works}${code || quiet(demo, 'Try the demo')}</div></div></nav>
  <div class="nav-side">${code || works.replace('nav-github', 'nav-github nav-works')}<a class="button small" href="${address(start)}">${text[0]}<span>&nbsp;${text[1]}</span></a><button type="button" class="nav-burger" aria-label="Open menu" aria-expanded="false" aria-controls="menu"><i></i><i></i></button></div>
</header>`;
}

// twin is a larger Beeko on the page. While it is in view, only the name stands in the bar.
export function mountMenu({ twin } = {}) {
  const root = document.querySelector('.nav'), $ = (query) => root.querySelector(query), $$ = (query) => [...root.querySelectorAll(query)];
  const menu = $('#menu'), more = $('.nav-more'), moreWord = more.querySelector('.nav-word'), brand = $('.nav-brand'), burger = $('.nav-burger'), side = $('.nav-side'), sign = side.querySelector('.nav-github');
  const face = buddy({ size: 34, glow: false, seed: 5 }), faceSlot = $('.nav-face');
  faceSlot.append(face.el);
  const entries = mountEntries($$('.nav-entry'));
  const panel = mountPanel(more, entries), sheet = mountSheet({ root, menu, more, burger, entries });

  // Laptop or phone. menu.css decides by the width; text that is made larger can still need the phone's menu.
  let wide = null;
  function fit() {
    root.classList.remove('tight');
    let next = getComputedStyle(burger).display === 'none';
    if (next && root.scrollWidth > root.clientWidth + 1) { root.classList.add('tight'); next = false; }
    if (next !== wide) { panel.rest(); sheet.rest(); wide = next; panel.use(wide); sheet.use(!wide); }
    (wide ? panel : sheet).fit();
    // Without its button, the sign beside it stands at the edge.
    if (wide) root.style.setProperty('--aside', `${side.offsetWidth - sign.offsetWidth}px`);
  }

  // The one word or button that is pointed at, touched or reached with the keyboard. Beeko looks at it.
  let hot = null, way = null;
  function point(node) {
    if (node === hot) return;
    hot?.classList.remove('hot');
    hot = node;
    hot?.classList.add('hot');
    root.classList.toggle('pointing', Boolean(hot && menu.contains(hot)));
    entries.point(hot);
    panel.point(hot);
    way = null;
    if (!hot) return;
    const from = faceSlot.getBoundingClientRect(), to = (hot.querySelector('span') ?? hot).getBoundingClientRect();
    const dx = to.left + Math.min(to.width, 260) / 2 - from.left - from.width / 2, dy = to.top + to.height / 2 - from.top - from.height / 2, far = Math.hypot(dx, dy) || 1;
    const turn = hot === brand ? 0 : 0.34 + 0.24 * clamp(far / 700);
    way = [(dx / far) * turn * 1.15, (dy / far) * turn];
  }
  const target = (node) => { const found = node?.closest?.('a, button'); return found && root.contains(found) ? found : null; };
  const focused = () => { const at = document.activeElement; return at && root.contains(at) && at.matches(':focus-visible') ? at : null; };
  let over = false;
  root.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; over = true; point(target(e.target)); });
  root.addEventListener('pointerout', (e) => { if (e.pointerType === 'touch' || root.contains(e.relatedTarget)) return; over = false; point(focused()); });
  // A finger brings the light along until it is lifted.
  const touch = (e) => { if (e.pointerType === 'touch') point(target(document.elementFromPoint(e.clientX, e.clientY))); };
  root.addEventListener('pointerdown', touch);
  root.addEventListener('pointermove', touch, { passive: true });
  for (const kind of ['pointerup', 'pointercancel']) root.addEventListener(kind, (e) => { if (e.pointerType === 'touch') point(null); });
  root.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) point(target(e.target)); });
  root.addEventListener('focusout', (e) => { if (!root.contains(e.relatedTarget)) point(null); });
  brand.addEventListener('pointerenter', () => face.mood('happy'));
  brand.addEventListener('pointerleave', () => face.mood('idle'));

  moreWord.addEventListener('click', () => { if (wide) panel.press(); else sheet.unfold(); });
  burger.addEventListener('click', () => { sheet.toggle(); face.blink(); if (sheet.open) face.look(0.2, 0.5); });
  root.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (!link) return;
    if (link.hash) led = now();
    panel.close();
    sheet.leave(link);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (wide) panel.escape(); else sheet.escape(); }
    if (e.key === 'Tab') sheet.tab(e);
  });

  // Which part of the page is being read: the last section that crosses a line a little above the middle.
  const marks = $$('[data-lit]').map((item) => ({ word: item.querySelector('.nav-word'), parts: item.dataset.lit.split(' ').map((id) => id && document.getElementById(id)).filter(Boolean) }));
  const crossing = new Set(), parts = marks.flatMap((mark) => mark.parts.map((part) => ({ part, mark })));
  const line = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) crossing[isIntersecting ? 'add' : 'delete'](target);
    const [current] = parts.filter(({ part }) => crossing.has(part)).sort((a, b) => (a.part.compareDocumentPosition(b.part) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1));
    for (const mark of marks) {
      if (mark.word.getAttribute('aria-current') === 'page') continue;
      if (mark === current?.mark) mark.word.setAttribute('aria-current', 'true'); else mark.word.removeAttribute('aria-current');
    }
    sheet.current(root.querySelector('.nav-word[aria-current]') ?? moreWord);
  }, { rootMargin: '-42% 0px -57% 0px' });
  parts.forEach(({ part }) => line.observe(part));
  sheet.current(root.querySelector('.nav-word[aria-current]') ?? moreWord);

  // The bar slides away on the way down and comes back on the way up, but never from under someone who is using it.
  const slide = new Spring(0, { time: 0.45 }), size = new Spring(0, { time: 0.5, bounce: 0.35 }), meet = new Spring(0, { time: 0.45, bounce: 0.2 });
  const ground = $('.nav-ground'), mark = $('.wordmark'), sliding = [ground, brand, side];
  // A jump to a section, `led` by a link in the menu, is not scrolling. It lasts until the page rests or a hand moves it.
  let y = scrollY, travel = 0, led = -9, placed = null, sized = null, based = null;
  for (const kind of ['wheel', 'touchmove']) addEventListener(kind, () => { led = -9; }, { passive: true });
  function follow() {
    const at = clamp(scrollY, 0, Math.max(0, document.documentElement.scrollHeight - innerHeight)), by = at - y;
    y = at;
    if (twin) { meet.to = !sheet.open && twin.getBoundingClientRect().bottom > 76 ? 1 : 0; if (now() < 0.1) meet.jump(meet.to); }
    if (now() < 0.6) return;
    if (now() - led < 0.4) { travel = 0; if (by) led = now(); }
    else if (by) travel = by > 0 === travel > 0 ? travel + by : by;
    if (at < 90 || travel < -20) slide.to = 0; else if (travel > 36) slide.to = 1;
    if (slide.to && (over || panel.open || sheet.open || focused())) { slide.to = 0; travel = 0; }
  }
  let checked = -1;
  onMove((dt, t) => {
    if (t - checked > 0.012) { checked = t; follow(); }
    if (way) face.look(...way);
    size.to = sheet.open ? 1 : 0;
    slide.move(dt); size.move(dt); meet.move(dt);
    if (calm) { slide.jump(slide.to); meet.jump(meet.to); }
  });
  onDraw(() => {
    if (!placed && placed !== slide.value || Math.abs(placed - slide.value) > 1e-4) {
      placed = slide.still ? slide.to : slide.value;
      const up = placed ? `0 ${(-placed * 110).toFixed(2)}px` : '';
      for (const node of wide ? [...sliding, menu] : sliding) node.style.translate = up;
      root.classList.toggle('away', placed > 0.98);
    }
    const grown = Math.max(0, size.value), black = document.documentElement.classList.contains('menu-full'), alone = Math.max(0, meet.value);
    if (grown + alone * 9 !== sized) {
      sized = grown + alone * 9;
      faceSlot.style.scale = ((1 + grown * 0.24) * Math.max(0, 1 - alone)).toFixed(3);
      if (twin) mark.style.transform = `translateX(${(-alone * mark.offsetLeft).toFixed(1)}px)`;
    }
    // The ground comes with the first few pixels, so nothing is ever read through the words of the bar. The menu gets it
    // only once its black covers the window: before that, a dark strip would cut through the rim of light.
    const base = black ? 1 : clamp((y - 4) / 30);
    if (base !== based) { based = base; ground.style.opacity = base.toFixed(3); }
  });

  fit();
  // The words slide with the bar on a wide window only, so after a turn of the tablet every part is placed again.
  addEventListener('resize', () => { fit(); menu.style.translate = ''; placed = null; });
  document.fonts?.ready.then(fit);
  addEventListener('pageshow', (e) => { if (e.persisted) { sheet.rest(); panel.rest(); } });
}
