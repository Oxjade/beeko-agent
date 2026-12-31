// Talking to Beeko: the small character, the voice line, the panel that drops from the camera island, the working
// line, and a whole phone that plays a conversation or can be pressed by hand.
import { after, calm, clamp, dice, mix, now, onDraw, onMove, smooth, span, Spring } from './motion.js';
import { colors, rgb } from './theme.js';

const make = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const u = (n) => `calc(var(--u)*${n.toFixed(2)})`;
let count = 0;

// Pieces that are off screen rest.
function watch(el) {
  const seen = { on: true };
  if (typeof IntersectionObserver === 'undefined') return { seen, end() {} };
  const eye = new IntersectionObserver((list) => { seen.on = list.at(-1).isIntersecting; }, { rootMargin: '80px' });
  eye.observe(el);
  return { seen, end: () => eye.disconnect() };
}

// ---------------------------------------------------------------------------------------------------- loudness
// Turns words into the loudness of someone saying them: a swell for every syllable, dips where the lips close,
// weight on the words that matter, a breath at commas, and a voice that sinks towards the end of the sentence.
const small = new Set('a an the is it to of for and on in i me my your you at be did do was'.split(' '));
export function speech(text, seconds) {
  const beats = [], words = [];
  let at = 0;
  for (const word of text.trim().split(/\s+/)) {
    const plain = word.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d/g, 'na').replace(/([^aeiouyl])e$/, '$1');
    const parts = plain.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]+$)?/g) ?? [plain];
    const light = small.has(plain);
    words.push({ text: word, at });
    parts.forEach((part, i) => {
      const vowel = part.match(/[aeiouy]+/)?.[0] ?? 'i', tail = part.split(vowel).at(-1).length;
      const long = 0.62 + (vowel.length > 1 ? 0.34 : 0) + tail * 0.1 + (light ? 0 : 0.2) + (i === parts.length - 1 && !light ? 0.12 : 0);
      const open = /[ao]/.test(vowel) ? 1 : /[eu]/.test(vowel) ? 0.86 : 0.74;
      const loud = open * (light ? 0.52 : i === 0 ? 1 : 0.7);
      const joint = i === 0 ? (/^[ptkbdgcq]/.test(part) ? 0.12 : /^[mnlrwy]|^[aeiou]/.test(part) ? 0.5 : 0.28) : /^[ptkbdg]/.test(part) ? 0.22 : 0.52;
      beats.push({ at, long, loud, joint });
      at += long;
    });
    words.at(-1).end = at;
    if (/[,:;]$/.test(word)) { at += 1.3; beats.at(-1).rest = true; }
    if (/[.!?]$/.test(word)) { at += 2; beats.at(-1).rest = true; }
  }
  const spoken = words.at(-1).end, scale = (seconds ?? spoken * 0.2) / spoken;
  for (const b of beats) { b.at *= scale; b.long *= scale; }
  for (const w of words) { w.at *= scale; w.end *= scale; }
  const asks = /\?\s*$/.test(text);
  return {
    words, seconds: spoken * scale,
    loud(t) {
      let v = 0;
      for (let i = 0; i < beats.length; i++) {
        const b = beats[i], x = (t - b.at) / b.long;
        if (x < -0.3 || x > 1.6) continue;
        const bell = smooth(span(x, -0.12, 0.26)) * (1 - smooth(span(x, 0.5, 1.12)));
        v = Math.max(v, b.loud * bell);
        const next = beats[i + 1];
        if (next && !b.rest && x > 0.3 && t < next.at + next.long * 0.3) v = Math.max(v, Math.min(b.loud, next.loud) * next.joint);
      }
      const far = t / (spoken * scale);
      return v * (1 - 0.2 * far + (asks ? 0.24 * smooth(span(far, 0.72, 1)) : 0));
    },
  };
}

// ----------------------------------------------------------------------------------------------- the character
// The eyes are drawn on a turning ball, so they get narrower near the edge and can go all the way round. The body is
// a drop of light: it leans into its own movement, stretches and wobbles back.
const TAU = Math.PI * 2;
const moods = {
  idle: { wide: 0.128, tall: 0.29, tilt: 0, bend: 0, looks: [[-0.5, 0.05], [0, 0], [0.45, -0.12], [0.15, 0.2], [-0.25, -0.28]], hold: [1.1, 2.4], sway: 1 },
  listen: { wide: 0.132, tall: 0.31, tilt: 0, bend: 0, looks: [[-0.62, 0.02], [-0.3, -0.12], [-0.5, 0.1], [-0.12, 0.02], [-0.66, -0.06]], hold: [0.8, 1.5], sway: 1, lean: -0.1 },
  talk: { wide: 0.128, tall: 0.28, tilt: 0, bend: 0, looks: [[0.34, 0.12], [0.05, 0], [0.42, -0.08], [-0.1, 0.06], [0.2, 0.2]], hold: [0.55, 1.3], sway: 1.3, lean: 0.05 },
  happy: { wide: 0.238, tall: 0.08, tilt: 0.04, bend: 5.8, looks: [[0.27, -0.2], [-0.29, -0.16]], hold: [0.85, 1.15], sway: 1.8, tip: 0.58 },
  think: { wide: 0.128, tall: 0.21, tilt: 0.05, bend: 0, looks: [[0.5, -0.5], [0.62, -0.42], [-0.4, -0.5]], hold: [0.9, 1.7], sway: 0.8, lean: 0.12 },
  work: { wide: 0.225, tall: 0.09, tilt: 0.13, bend: 2.4, looks: [[0.42, -0.1], [0.2, -0.16], [-0.3, -0.08]], hold: [0.6, 1.1], sway: 1.6, lean: 0.1, spin: 3 },
  hush: { wide: 0.17, tall: 0.05, tilt: 0, bend: -0.45, looks: [[0, 0.3], [-0.15, 0.34]], hold: [2, 3.4], sway: 0.5 },
};
const RING = 14;
// A point on the edge of a pill, 0 to 1 all the way round from the middle of its first side: how far along the middle
// line, and the direction from there, as x and y. Even steps keep the drawn curve smooth whatever the shape.
const STEPS = 24;
function edgeOf(part, long, round) {
  const cap = Math.PI * round, whole = 4 * long + 2 * cap;
  let d = part * whole, turn = 0;
  if (d < long) return [d, 0, -1];
  if ((d -= long) < cap) turn = d / round;
  else if ((d -= cap) < 2 * long) return [long - d, 0, 1];
  else if ((d -= 2 * long) < cap) return [-long, -Math.sin(d / round), Math.cos(d / round)];
  else return [d - cap - long, 0, -1];
  return [long, Math.sin(turn), -Math.cos(turn)];
}

export function buddy({ size = 48, mood: first = 'idle', seed = ++count * 7, glow = true } = {}) {
  const id = `bk-b${++count}`;
  const el = make(`<span class="bk-buddy" aria-hidden="true" style="--size:${size}px">${glow ? '<i></i>' : ''}<svg viewBox="-50 -50 100 100"><defs>
    <radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="-13" cy="-17" r="72"><stop offset="0" stop-color="color-mix(in srgb,var(--violet),#fff 20%)"/><stop offset=".3" stop-color="var(--violet)"/><stop offset=".72" stop-color="color-mix(in srgb,var(--violet) 32%,var(--rose))"/><stop offset="1" stop-color="var(--rose)"/></radialGradient></defs>
    <path class="bk-buddy-body" fill="url(#${id})"/><path class="bk-buddy-eye"/><path class="bk-buddy-eye"/></svg></span>`);
  const [body, ...eyes] = el.querySelectorAll('path'), halo = el.querySelector('i');
  const roll = dice(seed), see = watch(el);
  const s = {
    x: new Spring(0, { time: 0.6, bounce: 0.35 }), y: new Spring(0, { time: 0.55, bounce: 0.4 }),
    yaw: new Spring(0, { time: 0.55, bounce: 0.16 }), pitch: new Spring(0, { time: 0.6, bounce: 0.16 }), lean: new Spring(0, { time: 0.75, bounce: 0.35 }),
    wide: new Spring(0.115, { time: 0.34, bounce: 0.2 }), tall: new Spring(0.265, { time: 0.34, bounce: 0.2 }), tilt: new Spring(0, { time: 0.4 }), bend: new Spring(0, { time: 0.4 }),
    jelly: new Spring(0, { time: 0.42, bounce: 0.5 }), loud: new Spring(0, { time: 0.16 }),
    pullX: new Spring(0, { time: 0.27, bounce: 0.35 }), pullY: new Spring(0, { time: 0.27, bounce: 0.35 }),
  };
  const shoves = [];
  let kind = moods[first] ?? moods.idle, name = first, asleep = false, turns = 0, look = 0, nextLook = 0.7 + roll() * 0.6, nextBlink = 1.4 + roll() * 2, blinkAt = -9, twice = false, nextSpin = 1.6;
  let time = roll() * 9, level = 0, slow = 0, faceDue = 0, smileEnds = 0, eyeWide = kind.wide;
  s.wide.jump(kind.wide); s.tall.jump(kind.tall); s.tilt.jump(kind.tilt); s.bend.jump(kind.bend); s.lean.jump(kind.lean ?? 0);

  function glance(at = (look + 1 + Math.floor(roll() * (kind.looks.length - 1))) % kind.looks.length) {
    look = at;
    const [x, y] = kind.looks[look];
    s.yaw.to = turns * TAU + x; s.pitch.to = y;
    s.lean.to = (kind.lean ?? 0) + x * (kind.tip ?? 0.16);
    s.x.to = x * 3.2; s.y.to = y * 2.6;
  }
  // No blink comes close to a change of eyes, and a smile stays long enough to be enjoyed.
  function face() {
    const smile = name === 'happy';
    faceDue = 0;
    smileEnds = !smile ? 0 : smiling() ? Math.max(smileEnds, time + 0.5) : time + 1.5;
    nextBlink = Math.max(nextBlink, (smileEnds || time) + 1.2);
    s.tall.tune(0.34, smile ? 0 : 0.2);
    s.wide.tune(kind.wide > s.wide.value ? 0.34 : 0.24, 0.12);
    s.tall.to = kind.tall; s.tilt.to = kind.tilt; s.bend.to = kind.bend; eyeWide = kind.wide;
  }
  const smiling = () => s.bend.value > 4;
  // A push is given over a short moment, the way a hand would, so the body never changes shape in one frame.
  const shove = (x, y, jelly, wait = 0) => shoves.push({ x, y, jelly, from: time + wait });
  const PUSH = 0.1;
  const offMove = onMove((dt) => {
    if (asleep || !see.seen.on) return;
    time += dt;
    if (!calm) {
      if (time > nextLook) { glance(); nextLook = time + mix(...kind.hold, roll()); }
      if (kind.spin && time > nextSpin) { turns += roll() > 0.4 ? 1 : -1; s.yaw.to = turns * TAU + 0.1; nextSpin = time + kind.spin * (0.8 + roll() * 0.5); s.jelly.speed += 3; }
    }
    if (time > nextBlink) { blinkAt = time; twice = !twice && roll() > 0.72; nextBlink = time + (twice ? 0.24 : 2.2 + roll() * 3); }
    if (faceDue && time >= faceDue) face();
    // A closing eye gets low first and wide after, like a lid coming down.
    s.wide.to = eyeWide > s.wide.to && s.tall.value > 0.165 ? s.wide.to : eyeWide;
    for (let i = shoves.length - 1; i >= 0; i--) {
      const p = shoves[i];
      if (time < p.from) continue;
      if (time > p.from + PUSH) { shoves.splice(i, 1); continue; }
      const part = dt / PUSH;
      s.x.speed += p.x * part; s.y.speed += p.y * part; s.jelly.speed += p.jelly * part;
    }
    const dirX = s.x.speed + s.yaw.speed * 2.4, dirY = s.y.speed, fast = Math.hypot(dirX, dirY) || 1e-6, pull = 0.13 * Math.tanh(fast * 0.024);
    s.pullX.to = (dirX / fast) * pull; s.pullY.to = (dirY / fast) * pull;
    s.loud.to = level;
    for (const k in s) s[k].move(dt);
    slow = mix(slow, s.loud.value, 1 - Math.exp(-dt * 2.4));
    const push = s.x.speed * 0.012 + s.yaw.speed * 0.035;
    s.jelly.to = clamp(Math.abs(push) * 0.3 + (s.loud.value - slow) * 0.16 * kind.sway, -0.12, 0.16);
  });

  const spot = (x, y, cy, sy, cp, sp, cr, sr) => {
    const X = Math.sin(x) * Math.cos(y), Y = Math.sin(y), Z = Math.cos(x) * Math.cos(y);
    const a = X * cr - Y * sr, b = X * sr + Y * cr;
    const c = b * cp + Z * sp, d = Z * cp - b * sp;
    return [a * cy + d * sy, c, d * cy - a * sy];
  };
  function curve(list) {
    const n = list.length, f = (v) => v.toFixed(2);
    let d = `M${f(list[0][0])} ${f(list[0][1])}`;
    for (let i = 0; i < n; i++) {
      const a = list[(i + n - 1) % n], b = list[i], c = list[(i + 1) % n], e = list[(i + 2) % n];
      d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
    }
    return d + 'Z';
  }
  const offDraw = onDraw(() => {
    if (asleep || !see.seen.on) return;
    const R = 41, live = calm ? 0 : 1, sway = kind.sway * live;
    const float = Math.sin(time * 1.7) * 0.9 * sway, jelly = s.jelly.value;
    const cx = s.x.value + Math.sin(time * 0.9) * 0.7 * sway, cy = s.y.value + float - s.loud.value * 2.6;
    const lean = s.lean.value + Math.sin(time * 1.25) * 0.035 * sway;
    const pull = Math.hypot(s.pullX.value, s.pullY.value), way = Math.atan2(s.pullY.value, s.pullX.value || 1e-6);
    const cw = Math.cos(way), sw = Math.sin(way), up = -Math.PI / 2 + lean * 1.5;
    const bodyAt = (x, y) => {
      let X = x * (1 - jelly * 0.42), Y = y * (1 + jelly * 0.5);
      const a = X * cw + Y * sw, b = Y * cw - X * sw, A = a * (1 + pull), B = b / (1 + pull);
      X = A * cw - B * sw; Y = A * sw + B * cw;
      return [cx + X * R, cy + Y * R];
    };
    const ring = [];
    for (let i = 0; i < RING; i++) {
      const a = (i / RING) * TAU, near = Math.cos(a - up);
      const r = 1 + 0.075 * Math.max(0, near) ** 3 - 0.018 * near * near + 0.02 * sway * Math.sin(2 * a + time * 1.9) + 0.012 * sway * Math.sin(3 * a - time * 2.6) + jelly * 0.12 * Math.sin(3 * a + time * 6);
      ring.push(bodyAt(Math.cos(a) * r, Math.sin(a) * r));
    }
    body.setAttribute('d', curve(ring));
    const since = time - blinkAt, shut = since < 0.24 ? smooth(span(since, 0, 0.07)) * (1 - smooth(span(since, 0.11, 0.24))) : 0;
    const wide = s.wide.value * (1 + shut * 0.12), tall = mix(s.tall.value, 0.045, shut) * (1 + s.loud.value * 0.06);
    const cyaw = Math.cos(s.yaw.value), syaw = Math.sin(s.yaw.value), cp = Math.cos(s.pitch.value), sp = Math.sin(s.pitch.value), cr = Math.cos(lean * 0.9), sr = Math.sin(lean * 0.9);
    eyes.forEach((eye, k) => {
      const side = k ? 1 : -1, gap = mix(0.27, 0.32, span(wide, 0.12, 0.24));
      const [, , front] = spot(side * gap, 0, cyaw, syaw, cp, sp, cr, sr);
      const show = smooth(span(front, -0.02, 0.3));
      eye.style.opacity = show.toFixed(3);
      if (!show) return;
      const flat = wide > tall, round = Math.min(wide, tall), long = Math.abs(wide - tall), ct = Math.cos(s.tilt.value * side), st = Math.sin(s.tilt.value * side), pts = [];
      // A closing eye becomes a flat pill first. Then its middle line bends into an even arc, never tighter than the
      // eye is thick, so no notch shows underneath.
      const bow = flat ? clamp(s.bend.value * smooth(span(long, 0.09, 0.15)), -0.55 / round, 0.55 / round) : 0, drop = bow * long * long * 0.29;
      for (let i = 0; i < STEPS; i++) {
        const [mid, c, n] = edgeOf(i / STEPS, long, round), turn = bow * mid, ca = Math.cos(turn), sa = Math.sin(turn), arc = Math.abs(bow) > 0.01;
        const x = flat ? (arc ? sa / bow : mid) + (c * ca - n * sa) * round : -n * round;
        const y = flat ? (arc ? (1 - ca) / bow : 0) - drop + (c * sa + n * ca) * round : mid + c * round;
        const X = x * ct - y * st, Y = x * st + y * ct;
        let [px, py, pz] = spot(side * gap + X, Y - 0.02, cyaw, syaw, cp, sp, cr, sr);
        if (pz < 0) { const l = Math.hypot(px, py) || 1; px /= l; py /= l; }
        pts.push(bodyAt(px * 0.985, py * 0.985));
      }
      eye.setAttribute('d', curve(pts));
    });
    if (halo) halo.style.opacity = (0.3 + s.loud.value * 0.5).toFixed(3);
  });

  const me = {
    el,
    mood(next) {
      if (!moods[next] || next === name) return me;
      name = next; kind = moods[next];
      const joy = next === 'happy' && !smiling() && !calm;
      faceDue = joy ? time + 0.09 : next !== 'happy' && next !== 'hush' && time < smileEnds ? smileEnds : 0;
      if (!faceDue) face();
      if (calm) { const [x, y] = kind.looks[0]; s.yaw.to = x; s.pitch.to = y; s.lean.to = kind.lean ?? 0; return me; }
      glance(0); nextLook = time + mix(...kind.hold, roll()); nextSpin = time + 1;
      // Happy: the head comes round first, then the eyes close into a smile, and a small crouch becomes a hop.
      if (joy) { shove(0, 22, -2.6); shove(0, -96, 3.6, 0.09); }
      return me;
    },
    look(x, y) { s.yaw.to = turns * TAU + x; s.pitch.to = y; nextLook = time + 1.4; return me; },
    blink() { blinkAt = time; return me; },
    level(v) { level = v; return me; },
    // While nobody can see it, it keeps still and costs nothing.
    rest(yes) { asleep = yes; return me; },
    poke(x = 0, y = 60) { if (!calm) shove(x, y, 2); return me; },
    remove() { offMove(); offDraw(); see.end(); el.remove(); },
  };
  return me;
}

// ------------------------------------------------------------------------------------------------ the voice line
const VIOLET = rgb(colors.violet).map((v) => mix(v, 1, 0.16)), GREEN = rgb(colors.ok), QUIET = rgb(colors.soft);
function shade(g, d) {
  const part = (k) => Math.round(255 * mix(mix(VIOLET[k], GREEN[k], g / 60), QUIET[k], (d / 60) * 0.45));
  return `rgb(${part(0)},${part(1)},${part(2)})`;
}
export function voiceLine({ bars = 45 } = {}) {
  const el = make('<canvas class="bk-line" aria-hidden="true"></canvas>'), pen = el.getContext('2d'), see = watch(el);
  const past = new Float32Array(128), tall = new Float32Array(bars), green = new Float32Array(bars), dim = new Float32Array(bars).fill(1);
  const drawnTall = new Float32Array(bars).fill(-1), drawnTint = new Int16Array(bars).fill(-1);
  let head = 0, spare = 0, level = 0, eased = 0, who = null, last = 0, turned = -9, width = 0, height = 0, sharp = 1;
  const slot = (seconds) => { const at = seconds * 60, i = Math.floor(at), f = at - i; return mix(past[(head - i + 256) % 128], past[(head - i + 255) % 128], f); };
  const fit = () => {
    width = el.clientWidth; height = el.clientHeight; sharp = Math.min(3, devicePixelRatio || 1);
    el.width = Math.round(width * sharp); el.height = Math.round(height * sharp);
    drawnTint.fill(-1);
  };
  const size = new ResizeObserver(fit);
  size.observe(el);
  const offMove = onMove((dt, t) => {
    if (!see.seen.on) return;
    eased += (level - eased) * (1 - Math.exp(-dt * (calm ? 4 : 34)));
    spare += dt;
    while (spare >= 1 / 60) { spare -= 1 / 60; head = (head + 1) % 128; past[head] = eased; }
    const quick = 1 - Math.exp(-dt * 26), slow = 1 - Math.exp(-dt * 11), tint = 1 - Math.exp(-dt * 13);
    for (let i = 0; i < bars; i++) {
      const x = (i / (bars - 1)) * 2 - 1, far = Math.abs(x), drift = calm ? 0 : t;
      // Neighbours remember nearly the same moment, so the line reads as swells with narrow waists between them.
      const late = Math.max(0, 0.16 + 0.12 * Math.sin(i * 0.31 + drift * 0.55) + 0.07 * Math.sin(i * 0.74 - drift * 0.8 + 1.1) + far * 0.05);
      const edge = smooth(span(1 - far, 0.015, 0.36)), tooth = 0.86 + 0.14 * Math.sin(i * 2.3 + drift * 1.1) * Math.sin(i * 0.53 + 1 - drift * 0.7);
      const waist = 1 - 0.46 * (0.5 + 0.5 * Math.sin(i * 0.47 + 0.6 * Math.sin(i * 0.19 + drift * 0.6) - drift * 1.15 + 2)) ** 4;
      const heard = calm ? eased * 0.8 : Math.max(slot(late), eased * 0.5), to = (1 - Math.exp(-2.3 * heard ** 1.5)) * edge * tooth * waist * 1.16;
      tall[i] += (to - tall[i]) * (to > tall[i] ? quick : slow);
      if (t - turned > far * 0.12 + 0.02 * Math.sin(i * 1.3)) green[i] += (last - green[i]) * tint;
      dim[i] += ((who ? 0 : 1) - dim[i]) * tint * 0.4;
    }
  });
  const offDraw = onDraw(() => {
    if (!see.seen.on || !width) return;
    let changed = false;
    for (let i = 0; i < bars; i++) {
      const tint = Math.round(green[i] * 60) * 64 + Math.round(dim[i] * 60);
      if (tint === drawnTint[i] && Math.abs(tall[i] - drawnTall[i]) < 0.002) continue;
      changed = true; drawnTint[i] = tint; drawnTall[i] = tall[i];
    }
    if (!changed) return;
    const W = el.width, H = el.height, fine = sharp >= 1.5, step = fine ? (W - 2) / bars : Math.max(2, Math.floor((W - 1) / bars)), thick = fine ? step * 0.5 : Math.max(1, Math.round(step * 0.5)), left = fine ? (W - step * (bars - 1)) / 2 : Math.floor((W - step * (bars - 1)) / 2) + (thick % 2) / 2;
    pen.globalAlpha = 1; pen.clearRect(0, 0, W, H);
    pen.lineCap = 'round'; pen.lineWidth = thick;
    let tint = -1;
    for (let i = 0; i < bars; i++) {
      const h = drawnTall[i], half = Math.max(0.01, (h * (H - thick)) / 2), x = left + i * step;
      if (drawnTint[i] !== tint) { tint = drawnTint[i]; pen.strokeStyle = shade(tint >> 6, tint & 63); }
      pen.globalAlpha = 0.66 + 0.34 * span(h, 0.02, 0.3);
      pen.beginPath(); pen.moveTo(x, H / 2 - half); pen.lineTo(x, H / 2 + half); pen.stroke();
    }
  });
  const me = {
    el,
    level(v) { level = clamp(v); return me; },
    who(next) { if (next !== who) { who = next; const to = next === 'you' ? 1 : next === 'beeko' ? 0 : last; if (to !== last) { last = to; turned = now(); } } return me; },
    remove() { offMove(); offDraw(); size.disconnect(); see.end(); el.remove(); },
  };
  return me;
}

// ----------------------------------------------------------------------------------------------------- the panel
const icon = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const icons = {
  settings: icon('<circle cx="12" cy="12" r="3.1"/><path d="M10.4 3.6a1.7 1.7 0 0 1 3.2 0l.35 1.05a1.7 1.7 0 0 0 2.35 1l1-.48a1.7 1.7 0 0 1 2.25 2.27l-.47 1a1.7 1.7 0 0 0 .97 2.34l1.05.36a1.7 1.7 0 0 1 0 3.2l-1.05.36a1.7 1.7 0 0 0-.97 2.34l.47 1a1.7 1.7 0 0 1-2.26 2.27l-1-.48a1.7 1.7 0 0 0-2.34 1l-.35 1.05a1.7 1.7 0 0 1-3.2 0l-.35-1.05a1.7 1.7 0 0 0-2.35-1l-1 .48a1.7 1.7 0 0 1-2.25-2.27l.47-1a1.7 1.7 0 0 0-.97-2.34L2.9 14.24a1.7 1.7 0 0 1 0-3.2l1.05-.36a1.7 1.7 0 0 0 .97-2.34l-.47-1a1.7 1.7 0 0 1 2.26-2.27l1 .48a1.7 1.7 0 0 0 2.34-1z" transform="translate(.95 .7) scale(.92)"/>'),
  captions: icon('<path d="M12 3.6a8.4 8.4 0 1 1 0 16.8H5a1.4 1.4 0 0 1-1.4-1.4v-7A8.4 8.4 0 0 1 12 3.6Z"/><path class="bk-dots" d="M8.4 12h.01M12 12h.01M15.6 12h.01" stroke-width="2.1"/><path class="bk-slash" d="M4.4 4.4l15.2 15.2"/>'),
  mic: icon('<rect x="9" y="3" width="6" height="11.4" rx="3"/><path d="M5.6 11.4a6.4 6.4 0 0 0 12.8 0M12 17.8V21"/><path class="bk-slash" d="M4.4 4.4l15.2 15.2"/>'),
  close: icon('<path d="M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2"/>'),
  wave: icon('<path d="M4.2 10.9v2.2M7.3 8.2v7.6M10.4 5.4v13.2M13.6 9v6M16.7 6.8v10.4M19.8 10.4v3.2" stroke-width="1.7"/>'),
};
const speeds = [['Slow', 0.8], ['Normal', 1], ['Fast', 1.3]];
const ISLAND = { w: 122, h: 35 }, OPEN = { w: 262, h: 142, drop: 46, row: 58 };

// The outline of the drop, in panel units with the island's middle at x 0. While it is close to the island both are
// one shape: a round fillet touches the island's end and the drop's shoulder, slides inwards as the drop falls away
// until only a thin neck is left, and lets go.
const FILLET = 10, LET_GO = 8;
function dropShape(w, h, y, bulge) {
  const r = mix(ISLAND.h / 2, 30, clamp((h - ISLAND.h) / 60)), half = w / 2, C = [half - r, y + r];
  const foot = [[half, y + r, r], [half, y + h - r], [half - r, y + h, r]];
  const ri = (ISLAND.h / 2) * (1 - bulge * 0.05), iy = ISLAND.h / 2, ix = (ISLAND.w / 2) * (1 + bulge * 0.07) - ri, gap = y - iy - ri;
  const near = (f) => ix + Math.sqrt(Math.max(0, (ri + f) ** 2 - (y - f - iy) ** 2));
  let top = [0, y], side = [[half - r, y], ...foot];
  if (y > 0.2 && gap < LET_GO) {
    const start = [[ix, iy - ri]];
    let f = FILLET, x = near(f);
    if (gap > 0) {
      x = Math.min(mix(x, gap / 2, (gap / LET_GO) ** 0.8), C[0]);
      const a = y - iy;
      f = x > ix ? ((x - ix) ** 2 + a * a - ri * ri) / (2 * (ri + a)) : gap / 2;
    }
    if (gap > 0 && x <= ix) {
      const waist = x - f, wide = f * (1 + 2.2 * span(ix - x, 0, 24));
      top = [0, iy - ri]; side = [...start, [ix, iy + ri, ri], [waist + wide, iy + ri], [waist + wide, y, wide, f, 0], [half - r, y], ...foot];
    } else if (x <= C[0]) {
      const F = [x, y - f], k = ri / (ri + f);
      top = [0, iy - ri]; side = [...start, [ix + (F[0] - ix) * k, iy + (F[1] - iy) * k, ri], [x, y, f, f, 0], [half - r, y], ...foot];
    } else {
      // The drop is still so narrow that the fillet rests on its round shoulder instead of its flat top.
      const dx = C[0] - ix, dy = C[1] - iy, d = Math.hypot(dx, dy), A = ri + f, B = r + f, along = (A * A - B * B + d * d) / (2 * d), out = A * A - along * along;
      if (d > 0.01 && out > 0) {
        const up = Math.sqrt(out), F = [ix + (dx * along + dy * up) / d, iy + (dy * along - dx * up) / d], k = ri / A, m = r / B;
        top = [0, iy - ri]; side = [...start, [ix + (F[0] - ix) * k, iy + (F[1] - iy) * k, ri], [C[0] + (F[0] - C[0]) * m, C[1] + (F[1] - C[1]) * m, f, f, 0], ...foot];
      }
    }
  }
  const n = (v) => v.toFixed(2), to = (px, py, [, , rx, ry = rx, turn = 1], flip) => (rx ? `A${n(rx)} ${n(ry)} 0 0 ${turn} ${n(px * flip)} ${n(py)}` : `L${n(px * flip)} ${n(py)}`);
  let d = `M${n(top[0])} ${n(top[1])}`;
  for (const p of side) d += to(p[0], p[1], p, 1);
  const last = side.at(-1);
  d += `L${n(-last[0])} ${n(last[1])}`;
  for (let i = side.length - 1; i > 0; i--) d += to(side[i - 1][0], side[i - 1][1], side[i], -1);
  return d + 'Z';
}

export function voicePanel({ name = 'Beeko', captions = true, on = {} } = {}) {
  const id = `bk-p${++count}`;
  const el = make(`<div class="bk-panel bk-shut" role="group" aria-label="Talking with ${name}">
    <div class="bk-panel-light" aria-hidden="true"></div>
    <div class="bk-panel-shade" aria-hidden="true"></div>
    <svg class="bk-panel-skin" viewBox="-150 0 300 280" aria-hidden="true"><defs>
      <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient>
      <linearGradient id="${id}e" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient></defs>
      <path fill="url(#${id})" stroke="url(#${id}e)" vector-effect="non-scaling-stroke"/></svg>
    <div class="bk-panel-body">
      <div class="bk-panel-pill"><b class="bk-panel-who">Quiet</b></div>
      <div class="bk-panel-keys">
        <button type="button" class="bk-key" data-key="settings" aria-expanded="false" aria-label="Settings">${icons.settings}</button>
        <button type="button" class="bk-key" data-key="captions" aria-pressed="${captions}" aria-label="Captions">${icons.captions}</button>
        <button type="button" class="bk-key" data-key="mute" aria-pressed="false" aria-label="Mute microphone">${icons.mic}</button>
        <button type="button" class="bk-key bk-key-end" data-key="close" aria-label="End">${icons.close}</button>
      </div>
      <fieldset class="bk-panel-speed"><legend>Talking speed</legend>${speeds.map(([label], i) => `<button type="button" aria-pressed="${i === 1}">${label}</button>`).join('')}</fieldset>
    </div>
    <div class="bk-island" aria-hidden="true"><i></i></div></div>`);
  const $ = (q) => el.querySelector(q);
  const skin = $('.bk-panel-skin'), shape = $('.bk-panel-skin > path'), dyes = [...el.querySelectorAll('linearGradient')], inks = dyes.flatMap((d) => [...d.children]), shadow = $('.bk-panel-shade'), inside = $('.bk-panel-body'), pill = $('.bk-panel-pill'), light = $('.bk-panel-light'), island = $('.bk-island'), said = $('.bk-panel-who'), row = $('.bk-panel-speed');
  const keys = [...el.querySelectorAll('.bk-key')], paces = [...row.querySelectorAll('button')];
  const pal = buddy({ size: 40, glow: false }), line = voiceLine();
  pill.append(pal.el, line.el);
  pal.rest(true);
  const s = {
    w: new Spring(ISLAND.w), h: new Spring(ISLAND.h), y: new Spring(0), open: new Spring(0), isle: new Spring(0, { time: 0.5, bounce: 0.45 }), more: new Spring(0, { time: 0.5, bounce: 0.18 }), lit: new Spring(0, { time: 0.14 }), loud: new Spring(0, { time: 0.55 }),
  };
  const shaped = [s.w, s.h, s.y, s.open, s.isle, s.more, s.lit];
  const bits = [pill, ...keys].map((part) => ({ part, v: new Spring(0, { time: 0.5, bounce: 0.28 }), due: 0, to: 0 }));
  let opened = false, muted = false, showing = captions, more = false, who = null, level = 0, resting = true, settled = false, pace = 1;
  let pixel = 1; // one screen pixel in panel units
  const fit = new ResizeObserver(() => { pixel = OPEN.w / (shadow.offsetWidth || OPEN.w); settled = false; });
  fit.observe(shadow);
  const tell = (word, value) => on[word]?.(value);
  inside.inert = true;

  const offMove = onMove((dt, t) => {
    if (resting) return;
    for (const k in s) s[k].move(dt);
    for (const b of bits) { if (t >= b.due) b.v.to = b.to; b.v.move(dt); }
    s.loud.to = opened && who ? level : 0;
    // The drop is black like the island until it hangs free, and stays lit on the way back until it is nearly drawn in.
    s.lit.to = opened ? smooth(span(s.open.value, 0.42, 0.92)) : smooth(span((s.h.value - ISLAND.h) / (OPEN.h - ISLAND.h), 0.06, 0.46));
  });
  function drawShape(o) {
    const w = s.w.value, h = s.h.value + s.more.value * OPEN.row, y = s.y.value, lit = clamp(s.lit.value);
        for (const d of dyes) { d.setAttribute('y1', y.toFixed(2)); d.setAttribute('y2', (y + 44).toFixed(2)); }
    const free = calm ? 1 : smooth(span(y - ISLAND.h, LET_GO - 1, LET_GO + 2.4)), rim = free * pixel, tone = (v) => `color-mix(in srgb,var(--panel) ${(v * 100).toFixed(1)}%,#000)`;
    // Hanging free, the one pixel rim is drawn just inside the edge.
    shape.setAttribute('d', dropShape(w - rim, h - rim, y + rim / 2, s.isle.value));
    inks[0].style.stopColor = tone(lit * free); inks[1].style.stopColor = tone(lit);
    inks[2].style.stopOpacity = (lit * free).toFixed(3); inks[3].style.stopOpacity = (lit * 0.85).toFixed(3);
    if (calm) skin.style.opacity = o.toFixed(3);
    shadow.style.opacity = (calm ? o : lit).toFixed(3);
    shadow.style.transform = `translate(-50%,${u(y)}) scale(${(w / OPEN.w).toFixed(4)},${(h / OPEN.h).toFixed(4)})`;
    const size = clamp(w / OPEN.w, 0.5, 1.03);
    inside.style.transform = `translate(-50%,${u(y)}) scale(${size.toFixed(4)})`;
    const side = (OPEN.w - w / size) / 2, foot = OPEN.h + OPEN.row - h / size;
    inside.style.clipPath = calm || (opened && s.h.still && s.w.still) ? '' : `inset(0 ${u(side)} ${u(foot)} ${u(side)} round ${u(30)})`;
    row.style.opacity = (smooth(clamp(s.more.value)) * clamp(bits[1].v.value * 1.3)).toFixed(3);
    row.style.transform = `translateY(${u((1 - s.more.value) * -10)})`;
    island.style.transform = `translateX(-50%) scale(${(1 + s.isle.value * 0.07).toFixed(4)},${(1 - s.isle.value * 0.05).toFixed(4)})`;
  }
  const offDraw = onDraw(() => {
    if (resting) return;
    const o = clamp(s.open.value), y = s.y.value;
    const calmed = shaped.every((v) => v.still) && bits.every((b) => b.v.still && b.v.to === b.to);
    if (!calmed || !settled) {
      drawShape(o);
      for (const { part, v } of bits) {
        part.style.opacity = clamp(v.value * 1.3).toFixed(3);
        if (!calm) part.style.transform = `translateY(${u((1 - v.value) * -15)}) scale(${mix(part === pill ? 0.8 : 0.62, 1, v.value).toFixed(4)})`;
      }
    }
    settled = calmed;
    light.style.opacity = (o * (0.4 + s.loud.value * 0.45)).toFixed(3);
    light.style.transform = `translate(-50%,${u(y)}) scale(${(0.92 + s.loud.value * 0.14).toFixed(4)})`;
    if (!opened && calmed) { resting = true; pal.rest(true); el.classList.add('bk-shut'); }
  });

  const heard = () => { said.textContent = !who ? 'Quiet' : who === 'you' ? (muted ? 'Your microphone is off' : 'You are talking') : `${name} is talking`; };
  function press(key) {
    if (key === 'close') { me.close(); tell('close'); }
    if (key === 'mute') { me.mute(!muted); tell('mute', muted); }
    if (key === 'captions') { me.captions(!showing); tell('captions', showing); }
    if (key === 'settings') { more = !more; s.more.to = more ? 1 : 0; row.inert = !more; keys[0].setAttribute('aria-expanded', more); }
  }
  row.inert = true;
  keys.forEach((k) => k.addEventListener('click', () => press(k.dataset.key)));
  paces.forEach((b, i) => b.addEventListener('click', () => { pace = speeds[i][1]; paces.forEach((o, k) => o.setAttribute('aria-pressed', k === i)); tell('speed', pace); }));

  const me = {
    el, buddy: pal, line,
    get opened() { return opened; }, get muted() { return muted; }, get showing() { return showing; }, get pace() { return pace; },
    get amount() { return s.open.value; },
    // How far down the black drop reaches, in panel units.
    get edge() { return resting ? ISLAND.h : calm ? mix(ISLAND.h, OPEN.drop + OPEN.h, span(s.open.value, 0.02, 0.5)) : s.y.value + s.h.value; },
    open() {
      if (opened) return me;
      opened = true; resting = settled = false; pal.rest(false); el.classList.remove('bk-shut'); inside.inert = false;
      if (!who) pal.mood(muted ? 'hush' : 'idle');
      const b = calm ? 0 : 1;
      if (calm) { s.w.jump(OPEN.w); s.h.jump(OPEN.h); s.y.jump(OPEN.drop); }
      s.y.tune(0.62, 0.34 * b).to = OPEN.drop; s.w.tune(0.56, 0.24 * b).to = OPEN.w; s.h.tune(0.7, 0.3 * b).to = OPEN.h;
      s.open.tune(0.5).to = 1;
      if (b) s.isle.speed += 9;
      bits.forEach((bit, i) => { bit.v.tune(0.56, 0.3 * b); bit.to = 1; bit.due = now() + (0.17 + i * 0.045) * b; });
      after(340 * b, () => { if (opened) pal.poke(0, 70).look(0.05, 0.22); });
      return me;
    },
    close() {
      if (!opened) return me;
      opened = false; inside.inert = true;
      if (more) press('settings');
      me.who(null); me.level(0);
      const b = calm ? 0 : 1;
      // The buttons go first, then the drop is drawn up and takes the character and the line with it.
      bits.forEach((bit, i) => { bit.v.tune(i ? 0.12 : 0.2); bit.to = 0; bit.due = now() + (i ? (bits.length - 1 - i) * 0.008 : 0.07) * b; });
      s.open.tune(0.42).to = 0;
      if (b) after(60, () => {
        if (opened) return;
        s.y.tune(0.5, 0.06).to = 0; s.w.tune(0.44, 0.04).to = ISLAND.w; s.h.tune(0.42, 0.04).to = ISLAND.h;
        after(230, () => { if (!opened) s.isle.speed += 7; });
      });
      return me;
    },
    mute(yes) {
      muted = yes;
      keys[2].setAttribute('aria-pressed', yes);
      if (yes) { line.level(0); pal.level(0); }
      if (who !== 'beeko') pal.mood(yes ? 'hush' : who === 'you' ? 'listen' : 'idle');
      line.who(yes && who === 'you' ? null : who);
      heard();
      return me;
    },
    captions(yes) { showing = yes; keys[1].setAttribute('aria-pressed', yes); return me; },
    who(next) {
      if (next === who) return me;
      who = next; heard();
      line.who(next === 'you' && muted ? null : next);
      pal.mood(next === 'you' ? (muted ? 'hush' : 'listen') : next === 'beeko' ? 'talk' : 'idle');
      return me;
    },
    level(v) { level = who === 'you' && muted ? 0 : v; line.level(level); pal.level(who === 'beeko' ? level : level * 0.35); return me; },
    remove() { offMove(); offDraw(); fit.disconnect(); pal.remove(); line.remove(); el.remove(); },
  };
  return me;
}

// --------------------------------------------------------------------------------------------------- working line
export function working(name = 'Beeko', { size = 22, seed } = {}) {
  const el = make(`<div class="bk-working" role="status"><span class="bk-working-words">${name} is working</span></div>`);
  const pal = buddy({ size, mood: 'work', glow: false, ...(seed ? { seed } : {}) });
  el.prepend(pal.el);
  // Fits whole passes of light into a stay of that many seconds, so the line never leaves with the light half way.
  const stay = (seconds) => {
    const run = seconds - 0.3, times = Math.max(1, Math.round(run / 1.35));
    el.style.setProperty('--pass', `${(run / times).toFixed(3)}s .3s ${times} both`);
  };
  return { el, buddy: pal, stay, remove() { pal.remove(); el.remove(); } };
}

// ----------------------------------------------------------------------------------------------------- the phone
// The time, signal, wifi and battery at the top of a phone.
export const status = `<div class="bk-status" aria-hidden="true"><b>9:41</b><span>
  <svg viewBox="0 0 18 12"><rect x="0" y="7.6" width="3.1" height="4.4" rx="1"/><rect x="4.9" y="5.2" width="3.1" height="6.8" rx="1"/><rect x="9.8" y="2.6" width="3.1" height="9.4" rx="1"/><rect x="14.7" y="0" width="3.1" height="12" rx="1"/></svg>
  <svg viewBox="0 0 17 12"><path d="M8.5 2.3c2.4 0 4.6.9 6.2 2.5.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.5a11.2 11.2 0 0 0-15.6 0c-.1.2-.1.4 0 .5l1.2 1.2c.1.1.3.1.4 0a8.9 8.9 0 0 1 6.2-2.5zM8.5 6.3c1.3 0 2.5.5 3.4 1.3.1.1.3.1.5 0l1.2-1.2c.1-.1.1-.3 0-.5a7.4 7.4 0 0 0-10.2 0c-.1.2-.1.4 0 .5l1.2 1.2c.2.1.4.1.5 0 .9-.8 2.1-1.3 3.4-1.3zM10.9 9c.1-.1.1-.3 0-.5a3.7 3.7 0 0 0-4.8 0c-.1.2-.1.4 0 .5l2.2 2.2c.1.1.3.1.4 0z"/></svg>
  <svg viewBox="0 0 27 12"><rect x=".5" y=".5" width="23" height="11" rx="3.4" fill="none" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="20" height="8" rx="2.1"/><path d="M25 4v4c.8-.3 1.4-1.1 1.4-2S25.8 4.3 25 4z" opacity=".5"/></svg></span></div>`;

// history is what was said before, script what is said now. smile: how many seconds into a line Beeko starts to smile.
export function voicePhone({ script, name = 'Beeko', captions = true, history, onDone }) {
  const el = make(`<section class="bk-phone" aria-label="${name} on a phone, an example conversation"><div class="bk-case"><div class="bk-screen">
    <div class="bk-chat"><div class="bk-chat-list"></div></div>
    <div class="bk-veil" aria-hidden="true"></div>
    ${status}
    <div class="bk-top" aria-hidden="true"><span class="bk-round">${icon('<path d="M14.2 6.2L8.4 12l5.8 5.8" stroke-width="1.9"/>')}</span><span class="bk-title"><b>${name}</b><small>Connected</small></span><span class="bk-round">${icon('<rect x="4" y="4.4" width="16" height="6.6" rx="1.8"/><rect x="4" y="13" width="16" height="6.6" rx="1.8"/><path d="M7.4 7.7h.1M7.4 16.3h.1M12.4 7.7h4.2M12.4 16.3h4.2"/>')}</span></div>
    <div class="bk-bar"><span class="bk-round" aria-hidden="true">${icon('<path d="M12 5.5v13M5.5 12h13" stroke-width="1.8"/>')}</span>
      <div class="bk-ask"><span aria-hidden="true">Ask ${name}</span><button type="button" class="bk-wave" aria-expanded="false" aria-label="Talk to ${name}"><i class="bk-ring"></i><span>${icons.wave}</span></button></div></div>
    <div class="bk-home" aria-hidden="true"></div></div></div></section>`);
  const $ = (q) => el.querySelector(q);
  const chat = $('.bk-chat'), list = $('.bk-chat-list'), veil = $('.bk-veil'), title = $('.bk-title'), wave = $('.bk-wave'), waveIn = $('.bk-wave > span'), ring = $('.bk-ring'), screen = $('.bk-screen');
  const panel = voicePanel({ name, captions, on: { close: () => halt(), captions: () => fold() } });
  screen.append(panel.el);
  const see = watch(el);

  // ---- the chat. Every message is placed from the bottom up by springs, so a new one makes room for itself.
  // A message has room, the space it takes in the column, and a look. The room opens first and the message comes up in
  // it. When it leaves it fades where it is, and only then does the space close. So messages never cross.
  const notes = [];
  let unit = 1, high = 0; // high: the height of the chat, known only on a short phone (bk-fill)
  const whole = (v) => { const dots = devicePixelRatio || 1; return Math.round(v * dots) / dots; };
  function measure(n) {
    if (n.words) {
      let wide = 0;
      for (const w of n.words) { wide = w.wide = Math.max(wide, w.el.offsetLeft + w.el.offsetWidth); w.bottom = w.el.offsetTop + w.el.offsetHeight; }
      grow(n, true);
    } else { n.w.jump(n.body.offsetWidth); n.h.jump(whole(n.body.offsetHeight)); }
    n.fresh = true;
  }
  function grow(n, now_) {
    const last = n.words[Math.max(0, n.said - 1)], w = last.wide + 15 * unit, h = last.bottom + 10 * unit;
    if (now_) { n.w.jump(w); n.h.jump(whole(h)); } else { n.w.to = w; n.h.to = whole(h); }
  }
  function note({ who, text, file, work, day }, { said = Infinity, old = false, spoken = false, takes = null } = {}) {
    const box = make(`<div class="bk-note bk-note-${file ? 'file' : work ? 'work' : day ? 'day' : who}"><div class="bk-note-in"></div></div>`), body = box.firstChild;
    const n = { box, body, spoken, w: new Spring(0, { time: 0.26 }), h: new Spring(0, { time: 0.34, bounce: calm ? 0 : 0.1 }), room: new Spring(0, { time: 0.42, bounce: calm ? 0 : 0.1 }), on: new Spring(0), want: true, fadeAt: 0, shutAt: 0, left: 1, gap: 8, side: who === 'you' ? 1 : -1, before: notes.at(-1)?.who, who };
    if (file) body.append(make(`<span class="bk-file"><svg viewBox="0 0 32 40" aria-hidden="true"><path d="M5 0h15.5L32 11.5V35a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5z" fill="var(--text)"/><path d="M20.5 0L32 11.5h-7.5a4 4 0 0 1-4-4z" fill="var(--soft)"/><path d="M7 19h18M7 25h18M7 31h10" stroke="var(--violet)" stroke-width="2.2" stroke-linecap="round"/></svg><span><b>${file.name}</b><small>${file.note}</small></span></span>`));
    else if (work) { n.line = working(name); body.append(n.line.el); }
    else if (day) body.textContent = day;
    else {
      n.words = text.split(/\s+/).map((word) => ({ el: make(`<span class="bk-word">${word}</span>`) }));
      n.words.forEach((w, i) => { if (i) body.append(' '); body.append(w.el); });
      n.said = Math.min(said, n.words.length);
      n.words.forEach((w, i) => w.el.classList.toggle('bk-said', i < n.said));
    }
    if (n.before !== who || work) n.gap = 14;
    list.append(box); notes.push(n);
    if (takes) { n.takes = takes; takes.heir = n; takes.shutAt = Infinity; }
    n.want = !spoken || panel.showing;
    if (old) { n.room.jump(1); n.on.jump(1); box.classList.add('bk-past'); }
    if (unit && list.clientWidth) measure(n);
    return n;
  }
  function say(n, upTo) { if (upTo <= n.said) return; for (let i = n.said; i < upTo; i++) n.words[i].el.classList.add('bk-said'); n.said = upTo; grow(n); }
  const fold = () => { for (const n of notes) if (n.spoken && !n.gone) { n.want = panel.showing; n.room.tune(0.46); } };
  function drop(n) { n.gone = true; n.want = false; n.room.tune(0.42); }
  // Clears the conversation in two beats: the messages fade from the bottom up, then the older chat settles down.
  function clear() {
    const list = notes.filter((n, i) => i >= kept && !n.gone).reverse(), gap = calm ? 0 : 0.04;
    list.forEach((n, i) => { drop(n); n.fadeAt = now() + i * gap; n.shutAt = now() + list.length * gap + 0.12; n.room.tune(0.66); });
  }
  // A message that takes the place of the working line opens its room at the pace the old one gives it up, so the chat
  // above is only ever pushed one way.
  function left(n) {
    if (n.heir) { if (n.heir.gone) n.shutAt = 0; else n.left = Math.min(n.left, 1 - clamp(n.heir.room.value)); }
    return n.room.value * n.left;
  }
  const cleared = () => !notes.some((n) => n.gone && left(n) > 0.03);
  function moveNote(n, dt, t, last) {
    if (n.want) {
      n.room.to = calm ? 1 : Math.min(1, n.room.to + dt / 0.08);
      if (n.takes ? n.takes.on.value < 0.25 : n.room.value > (last ? 0.5 : 0.94)) n.on.tune(0.46, calm ? 0 : 0.18).to = 1;
    } else {
      if (t >= n.fadeAt) n.on.tune(0.25).to = 0;
      if (n.on.value < 0.08 && t >= n.shutAt) n.room.to = Math.max(0, n.room.to - dt / 0.2);
    }
    n.w.move(dt); n.h.move(dt); n.room.move(dt); n.on.move(dt);
  }
  const refit = () => { unit = screen.clientWidth / 390; high = el.classList.contains('bk-fill') ? list.clientHeight : 0; notes.forEach(measure); };
  const size = new ResizeObserver(refit);
  size.observe(screen);
  document.fonts?.addEventListener('loadingdone', refit);
  history.forEach((h, i) => { if (i === 0) note({ day: 'Yesterday' }, { old: true }); note(h, { old: true }); });
  const kept = notes.length;

  // ---- the press
  const s = { key: new Spring(1, { time: 0.3, bounce: 0.4 }), ringSize: new Spring(1.5, { time: 0.34 }), ringOn: new Spring(0, { time: 0.22 }), ringX: new Spring(0, { time: 0.42 }), ringY: new Spring(0, { time: 0.42 }), title: new Spring(1), back: new Spring(0, { time: 0.8, bounce: calm ? 0 : 0.22 }) };
  function touch(slide) {
    if (s.ringOn.value < 0.05) { s.ringSize.jump(slide ? 1.34 : 1.5); s.ringX.jump(slide ? -26 : 0); s.ringY.jump(slide ? 22 : 0); }
    s.ringSize.tune(0.34).to = slide ? 1.3 : 1.14; s.ringOn.tune(0.24).to = 1; s.ringX.to = 0; s.ringY.to = 0;
  }
  let pressed = false, titleBack = 0;
  const down = () => { titleBack = Infinity; s.key.tune(0.24, 0).to = 0.9; s.ringSize.tune(0.3).to = 1.14; };
  const up = () => { titleBack = now() + 0.2; s.key.tune(0.42, 0.5).to = 1; s.ringSize.tune(0.5).to = 1.62; s.ringOn.tune(0.42).to = 0; };

  // ---- the story, told on the shared clock: each step gives a number of milliseconds or a question to wait for
  let story = null, hold = 0, ask = null, voice = null, run = 0;
  function* speak(item) {
    if (item.who === 'you') yield () => !panel.muted;
    const say_ = speech(item.text, item.seconds);
    panel.who(item.who);
    voice = { ...say_, who: item.who, t: -0.12, done: false, n: null, text: item.text, spoken: 0, smile: item.smile ?? Infinity };
    yield () => voice.done;
    const you = item.who === 'you';
    voice = null; panel.level(0); panel.who(null);
    if (you) panel.buddy.mood('happy');
    yield you ? 520 : 460;
  }
  function* tell(byHand) {
    const mine = ++run;
    clear();
    if (!byHand) { yield cleared; yield 60; touch(true); yield 260; down(); yield 140; up(); yield 40; }
    let talking = false, place = null;
    for (const [i, item] of script.entries()) {
      if (item.text) {
        if (!talking) { panel.open(); wave.setAttribute('aria-expanded', true); talking = true; yield 560; yield cleared; }
        yield* speak(item);
        continue;
      }
      if (talking) { panel.close(); wave.setAttribute('aria-expanded', false); talking = false; yield 520; }
      if (item.working) {
        const n = note({ who: 'beeko', work: true }), next = script[i + 1];
        n.line.stay(item.working + 0.26);
        yield item.working * 1000; n.line.buddy.mood('happy'); yield 260; drop(n);
        if (next?.say || next?.file) { place = n; n.shutAt = now() + 0.4; }
        yield 130;
      }
      if (item.say) { note({ who: 'beeko', text: item.say }, { takes: place }); place = null; yield 620; }
      if (item.file) { note({ who: 'beeko', file: item.file }, { takes: place }); place = null; yield 700; }
    }
    if (talking) { yield 300; panel.close(); wave.setAttribute('aria-expanded', false); }
    yield 500;
    if (mine === run) onDone?.();
  }
  function halt() {
    story = null; ask = null; voice = null; hold = 0;
    panel.close(); wave.setAttribute('aria-expanded', false); up();
    for (const n of notes) if (n.line && !n.gone) drop(n);
    if (el.contains(document.activeElement) && panel.el.contains(document.activeElement)) wave.focus({ preventScroll: true });
  }
  function start(byHand) { story = tell(byHand); ask = voice = null; hold = 0; }

  wave.addEventListener('pointerdown', () => { pressed = true; touch(false); down(); });
  const letGo = () => { if (pressed) { pressed = false; up(); } };
  addEventListener('pointerup', letGo); addEventListener('pointercancel', letGo);
  wave.addEventListener('click', (e) => {
    if (e.detail === 0) { touch(false); down(); after(130, up); }
    if (story && panel.opened) halt(); else start(true);
  });

  const offMove = onMove((dt) => {
    if (!see.seen.on) return;
    if (story) {
      hold -= dt * 1000;
      for (let guard = 0; story && hold <= 0 && guard < 50; guard++) {
        if (ask && !ask()) { hold = 0; break; }
        const next = story.next();
        if (next.done) { story = null; break; }
        ask = typeof next.value === 'function' ? next.value : null;
        hold = ask ? 0 : hold + next.value;
      }
    }
    if (voice && !(voice.who === 'you' && panel.muted)) {
      voice.t += dt * panel.pace;
      panel.level(clamp(voice.loud(voice.t)));
      while (voice.spoken < voice.words.length && voice.words[voice.spoken].at - 0.05 <= voice.t) voice.spoken++;
      if (voice.t >= voice.smile) { voice.smile = Infinity; panel.buddy.mood('happy'); }
      const { spoken } = voice;
      if (spoken && !voice.n) voice.n = note({ who: voice.who, text: voice.text }, { said: 1, spoken: true });
      if (voice.n) say(voice.n, spoken);
      if (voice.t > voice.seconds + 0.16) voice.done = true;
    }
    s.back.to = panel.opened ? 1 : 0;
    // The title is out of the way before the drop comes, and returns once the drop is clear of it.
    if (now() < titleBack || panel.opened || panel.edge > 46) s.title.tune(0.17).to = 0; else s.title.tune(0.5, calm ? 0 : 0.2).to = 1;
    for (const k in s) s[k].move(dt);
    notes.forEach((n, i) => moveNote(n, dt, now(), i === notes.length - 1));
    for (let i = notes.length - 1; i >= 0; i--) { const n = notes[i]; if (n.gone && left(n) < 0.0006 && n.on.value < 0.01) { n.line?.remove(); n.box.remove(); notes.splice(i, 1); if (n.heir) n.heir.takes = null; } }
  });
  const height = (n) => n.h.value + whole(n.gap * unit);
  const offDraw = onDraw(() => {
    if (!see.seen.on) return;
    let y = 0;
    const back = s.back.value;
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i], on = n.on.value, room = left(n), tall = height(n);
      // Its top edge keeps its distance to the message above, whatever the room is.
      const at = y - (room < 1 ? (1 - room) * tall : 0) + (n.takes ? left(n.takes) * height(n.takes) : 0) - (calm ? 0 : (1 - on) * 6 * unit), size = calm ? 1 : mix(0.965, 1, on);
      // On a short phone a message goes as a whole before it gets under the title or the panel, so no half ones look out.
      // The newest, with nothing below it, always stays.
      const top = (high - at - n.h.value) / unit, clear = high ? Math.max(1 - span(y, 0, 40 * unit), smooth(span(top, mix(84, 158, back), mix(124, 198, back)))) : 1;
      const move = `translate3d(0,${(-at).toFixed(2)}px,0) scale(${size.toFixed(4)})`, seen = (smooth(span(on, 0.06, 0.9)) * (i < kept ? 1 - 0.36 * clamp(back) : 1) * clear).toFixed(3);
      if (move !== n.move) n.box.style.transform = n.move = move;
      if (seen !== n.seen) n.box.style.opacity = n.seen = seen;
      if (n.words && (n.fresh || !n.w.still || !n.h.still)) { n.box.style.width = `${n.w.value.toFixed(2)}px`; n.box.style.height = `${n.h.value.toFixed(2)}px`; n.fresh = !(n.w.still && n.h.still); }
      y += tall * room;
    }
    if (!calm) list.style.transform = `translateY(${(back * 5 * unit).toFixed(2)}px) scale(${(1 - back * 0.022).toFixed(5)})`;
    veil.style.opacity = clamp(back).toFixed(3);
    title.style.opacity = (clamp(s.title.value) * (1 - span(panel.edge, 38, 50))).toFixed(3);
    title.style.transform = calm ? '' : `translateY(${u((1 - s.title.value) * 4)})`;
    waveIn.style.transform = `scale(${s.key.value.toFixed(4)})`;
    ring.style.opacity = clamp(s.ringOn.value).toFixed(3);
    ring.style.transform = `translate(${u(s.ringX.value)},${u(s.ringY.value)}) scale(${s.ringSize.value.toFixed(4)})`;
  });

  const me = {
    el, panel,
    get playing() { return !!story; },
    play() { if (!story) start(false); return me; },
    stop() { halt(); return me; },
    reset() { halt(); clear(); return me; },
    remove() {
      offMove(); offDraw(); size.disconnect(); see.end(); document.fonts?.removeEventListener('loadingdone', refit);
      removeEventListener('pointerup', letGo); removeEventListener('pointercancel', letGo);
      for (const n of notes) n.line?.remove();
      panel.remove(); el.remove();
    },
  };
  return me;
}
