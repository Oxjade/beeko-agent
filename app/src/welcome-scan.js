// The scanner: the camera fills the screen, four corners breathe round a window and close in on the code when they see it.
import { parsePairLink } from '../../shared/protocol.js';
import { dotSign } from '../../look/signs.js';
import { after, calm, clamp, mix, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';
import { glow } from '../../look/theme.js';
import { el } from './dom.js';
import { mountCubes } from './cubes.js';
import { headline } from './headline.js';
import { button } from './parts.js';
import { round } from './screens.js';
import { pasteLink } from './welcome-connect.js';

const svg = (tag, props = {}, ...children) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, value] of Object.entries(props)) node.setAttribute(key, value); node.append(...children); return node; };
const POINT = 'Point the camera at the QR code.';
const AROUND = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; // Top left, then clockwise, like the corners of a code.

/** From points of the picture, 0 to 1, to the room it covers. What does not fit is cut off on both sides. */
export function onScreen(points, picture, room) {
  const scale = Math.max(room.width / picture.width, room.height / picture.height);
  return points.map(({ x, y }) => ({ x: room.width / 2 + (x - 0.5) * picture.width * scale, y: room.height / 2 + (y - 0.5) * picture.height * scale }));
}
/** The middle, the size and the angle of a code with these corners: top left, then clockwise. */
export function shapeOf(corners) {
  const [a, b, , d] = corners, sum = (key) => corners.reduce((all, p) => all + p[key], 0) / 4;
  return { x: sum('x'), y: sum('y'), size: (Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(d.x - a.x, d.y - a.y)) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) };
}

/** The four corners as lines, and the hole they leave in the veil. Each corner is a point that can go anywhere. */
function frame() {
  const stops = [glow[1], glow[2], glow[3]].map((color, i) => svg('stop', { offset: i / 2, 'stop-color': color }));
  const fill = svg('linearGradient', { id: 'scan-light', gradientUnits: 'userSpaceOnUse' }, ...stops);
  const veil = svg('path', { class: 'veil-of-scan', 'fill-rule': 'evenodd' }), soft = svg('path', { class: 'soft-line' }), line = svg('path', { class: 'sharp-line' });
  const node = svg('svg', { class: 'frame', 'aria-hidden': 'true' }, svg('defs', {}, fill), veil, soft, line);
  const n = (v) => v.toFixed(1), at = (p, d, far) => `${n(p.x + d.x * far)} ${n(p.y + d.y * far)}`;
  const toward = (a, b) => { const x = b.x - a.x, y = b.y - a.y, far = Math.hypot(x, y) || 1; return { x: x / far, y: y / far, far }; };
  return {
    node,
    draw(corners, { width, height, bend, long, shown, dark }) {
      let hole = '', lines = '';
      corners.forEach((p, i) => {
        const before = toward(p, corners[(i + 3) % 4]), next = toward(p, corners[(i + 1) % 4]), r = Math.min(bend, before.far / 2, next.far / 2);
        hole += `${i ? 'L' : 'M'}${at(p, before, r)}Q${n(p.x)} ${n(p.y)} ${at(p, next, r)}`;
        const a = Math.min(r + long, before.far / 2), b = Math.min(r + long, next.far / 2);
        lines += `M${at(p, before, a)}L${at(p, before, r)}Q${n(p.x)} ${n(p.y)} ${at(p, next, r)}L${at(p, next, b)}`;
      });
      const whole = `M0 0H${n(width)}V${n(height)}H0Z${hole}Z`;
      if (veil.getAttribute('d') !== whole) veil.setAttribute('d', whole);
      soft.setAttribute('d', lines); line.setAttribute('d', lines);
      fill.setAttribute('x1', n(corners[0].x)); fill.setAttribute('y1', n(corners[0].y)); fill.setAttribute('x2', n(corners[2].x)); fill.setAttribute('y2', n(corners[2].y));
      soft.style.opacity = shown; line.style.opacity = shown; veil.style.opacity = dark;
    },
  };
}

export function scan(app) {
  const { device } = app, video = el('video', { 'aria-hidden': 'true', playsinline: '', muted: '' }), edges = frame();
  const sign = dotSign('searching', { word: 'Scanning' }), say = el('p', { role: 'status' }, POINT);
  const under = el('div.under', {}, sign, say), top = el('header.bar', {}, round('back', 'Back', () => app.back()), el('span'));
  const foot = el('div.foot', {}), screen = el('section.screen.scan', { 'aria-label': 'Scan the code' }, video, edges.node, top, under, foot);
  const paste = (kind = 'plain') => button('Paste the link instead', () => pasteLink(app, (link) => meet(link)), kind);

  // ---- The frame ----
  const corners = AROUND.map(([x, y]) => ({ side: [x, y], x: new Spring(0), y: new Spring(0) }));
  const seeing = new Spring(0, { time: 0.8 }), dark = new Spring(1, { time: 0.5 }), shown = new Spring(0, { time: 0.4 }), soft = new Spring(1, { time: 0.4 }), shake = new Spring(0, { time: 0.3, bounce: 0.65 });
  let here = 0, eye = null, gone = false, found = null, state = 'asking', clock = 0, wrong = '', calmDown = null, cubes = null, size = { width: 0, height: 0, words: 0 }, placed = false;
  /** Where the corners rest: a little above the middle, and higher when the words below need the room. */
  function home() {
    const { width, height, words } = size, half = Math.min(width * 0.36, height * 0.21, 170), gap = height < 520 ? 18 : 34;
    const y = Math.max(half + 20, Math.min(height * 0.42, height - words - gap - half));
    return { half, middle: { x: width / 2, y }, below: y + half + gap };
  }
  function measure() {
    const width = screen.clientWidth, height = screen.clientHeight, words = state === 'trouble' ? size.words : under.offsetHeight + foot.offsetHeight + 40;
    if (width === size.width && height === size.height && words === size.words) return;
    if (width !== size.width || height !== size.height) placed = false;
    size = { width, height, words };
    screen.style.setProperty('--below', `${Math.round(home().below)}px`);
  }
  const offs = [
    onMove((dt, t) => {
      clock = t;
      const { half, middle } = home(), breath = calm ? 0 : Math.sin(t * 1.7) * 5, open = 0.55 + 0.45 * smooth(clamp(here));
      corners.forEach((corner, i) => {
        const [sx, sy] = corner.side, to = found ? found.corners[i] : { x: middle.x + sx * (half * open + breath), y: middle.y + sy * (half * open + breath) };
        corner.x.to = to.x; corner.y.to = to.y;
        if (!placed) { corner.x.jump(to.x); corner.y.jump(to.y); } else { corner.x.move(dt); corner.y.move(dt); }
      });
      placed = size.width > 0;
      for (const spring of [seeing, dark, shown, soft, shake]) spring.move(dt);
    }),
    onDraw(() => {
      measure();
      video.style.opacity = clamp(seeing.value).toFixed(3);
      const off = shake.value * 13, { half } = home();
      edges.draw(corners.map(({ x, y }) => ({ x: x.value + off, y: y.value })), { width: size.width, height: size.height, bend: mix(12, half * 0.3, clamp(soft.value)), long: mix(10, half * 0.24, clamp(soft.value)), shown: clamp(shown.value).toFixed(3), dark: clamp(dark.value).toFixed(3) });
    }),
  ];
  corners.forEach((corner) => { corner.x.tune(0.34, 0.18); corner.y.tune(0.34, 0.18); });

  // ---- What the camera sees ----
  function look(text, points) {
    if (gone || found) return;
    if (parsePairLink(text)) return caught(text, points);
    calmDown?.();
    calmDown = after(2600, () => { wrong = ''; say.textContent = POINT; screen.classList.remove('wrong'); });
    if (wrong === text) return;
    wrong = text;
    say.textContent = `That code is not from ${app.brand.name}. Scan the one that your server shows.`;
    screen.classList.add('wrong');
    if (!calm) shake.speed = 22;
    device.buzz('light');
  }
  function caught(link, points) {
    measure();
    const spots = onScreen(points, { width: video.videoWidth, height: video.videoHeight }, size), code = shapeOf(spots);
    found = { corners: spots.map((p) => ({ x: code.x + (p.x - code.x) * 1.14, y: code.y + (p.y - code.y) * 1.14 })) };
    soft.to = 0; calmDown?.();
    screen.classList.remove('wrong'); screen.classList.add('found');
    say.textContent = 'Got it.';
    device.buzz('medium');
    const canvas = app.stage?.renderer.domElement.getBoundingClientRect(), own = screen.getBoundingClientRect();
    const spot = canvas && { ...code, x: code.x + own.left - canvas.left, y: code.y + own.top - canvas.top };
    // The code on the screen turns into blocks of light, and those become the star between the hands.
    offs.push(after(calm ? 0 : 420, () => { if (!spot || calm) return; screen.classList.add('over'); cubes = mountCubes(app.stage, () => spot); cubes.place(spot); seeing.to = 0; shown.to = 0; dark.to = 1; }), after(calm ? 500 : 780, () => { if (!gone) meet(link); }));
  }
  function meet(link) {
    const given = cubes; cubes = null;
    stop();
    return app.go('handshake', { link, cubes: given }, { under: 'all' });
  }

  // ---- The camera ----
  function stop() { eye?.stop(); eye = null; }
  /** Without a camera Beeko comes to say so, with its eyes closed. Beside the column there is always room for it. */
  const seat = el('div.orb');
  function blind(yes) { state = yes ? 'trouble' : 'asking'; app.orb.tell(yes ? 'asleep' : null); app.places.aim(); }
  async function start() {
    if (state === 'trouble') blind(false);
    screen.classList.remove('trouble');
    foot.replaceChildren(paste());
    under.replaceChildren(sign, say);
    try {
      const made = await device.scan(video, look);
      if (gone || state !== 'asking') return made.stop();
      eye = made; state = 'looking';
      seeing.to = 1; dark.to = 0.68; shown.to = 1;
    } catch (problem) { if (!gone) trouble(problem); }
  }
  function trouble({ why, text }) {
    seeing.to = 0; shown.to = 0; dark.to = 1;
    screen.classList.add('trouble');
    const again = (kind) => button('Try again', () => start(), kind), settings = device.openSettings;
    const [title, ...buttons] = {
      denied: ['I cannot see the code yet', settings ? button('Open settings', () => settings(), 'wide white') : again('wide white'), paste()],
      open: ['The camera does not work here', paste('wide white')],
      none: ['I could not find a camera', paste('wide white'), again('plain')],
    }[why] ?? ['I could not open the camera', paste('wide white'), again('plain')];
    const words = headline(title, { tag: 'h2' });
    under.replaceChildren(seat, words, el('p', { role: 'alert' }, text));
    blind(true);
    foot.replaceChildren(...buttons);
    if (app.places.top === 'scan') words.focus({ preventScroll: true });
  }
  // Someone who comes back from the settings has allowed the camera there.
  offs.push(device.onwake(() => { if (app.places.top !== 'scan') return; if (state === 'trouble') start(); else if (video.srcObject) video.play().catch(() => {}); }));
  shown.to = 0.35;
  start();

  return {
    el: screen, get orb() { return state === 'trouble' || app.places.wide ? seat : null; },
    move(at) { here = at; },
    remove() { gone = true; if (state === 'trouble') app.orb.tell(); stop(); calmDown?.(); offs.forEach((off) => off()); cubes?.remove(); },
  };
}
