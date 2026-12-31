// The quiet parts of the front page: the three steps, the places to run it, security and pricing. They follow the
// scroll like the scenes above, with site.js asking for all positions first and then drawing.
import { calm, clamp, mix, onMove, smooth, span, Spring } from '../../look/motion.js';
import { dotIcon } from '../../look/hands.js';
import { pixelMark } from '../../look/signs.js';
import { linux, mac } from './logo-shapes.js';
import { cloud, laptop, safe, server } from './thing-shapes.js';
import { thing } from './things.js';

const $$ = (query) => [...document.querySelectorAll(query)];
const svg = (tag, more = {}) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const key in more) node.setAttribute(key, more[key]); return node; };

// A light runs down the stairs and wakes one step after another.
function mountStairs(root) {
  const steps = [...root.children], light = new Spring(0, { time: 0.7 });
  const lines = svg('svg', { class: 'stairs-line', 'aria-hidden': 'true' }), base = svg('path'), lit = svg('path', { stroke: 'url(#stairs-light)' }), head = svg('circle', { r: 26, fill: 'url(#stairs-head)' }), core = svg('circle', { r: 3.5, fill: '#fff' });
  const defs = svg('defs');
  defs.innerHTML = '<linearGradient id="stairs-light" gradientUnits="userSpaceOnUse"><stop stop-color="var(--indigo)"/><stop offset=".35" stop-color="var(--violet)"/><stop offset=".7" stop-color="var(--rose)"/><stop offset="1" stop-color="var(--apricot)"/></linearGradient><radialGradient id="stairs-head"><stop stop-color="var(--apricot)" stop-opacity=".9"/><stop offset=".35" stop-color="var(--rose)" stop-opacity=".4"/><stop offset="1" stop-color="var(--violet)" stop-opacity="0"/></radialGradient>';
  lines.append(defs, base, lit, head, core);
  root.append(lines);
  let long = 1, goal = 0, starts = [0, 0, 0], drawn = -1, ready = false;

  // Side by side, every step lies lower than the one before it. On a phone the line runs down beside them.
  function fit() {
    const box = root.getBoundingClientRect(), slim = getComputedStyle(root).display !== 'grid';
    const at = steps.map((step) => { const b = step.getBoundingClientRect(), tread = step.querySelector('h3').getBoundingClientRect().top - box.top; return { x: b.left - box.left + 0.5, top: b.top - box.top, low: b.bottom - box.top, tread: Math.round(tread - 26) + 0.5 }; });
    const right = box.width, points = [];
    at.forEach((step, i) => {
      if (slim) points.push([step.x, i ? step.top : 0], [step.x, at[i + 1]?.top ?? step.low]);
      else points.push([step.x, step.tread], [at[i + 1]?.x ?? right, step.tread]);
    });
    const turns = points.filter(([x, y], i) => !i || Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) > 0.5);
    let d = '';
    turns.forEach(([x, y], i) => {
      const from = turns[i - 1], to = turns[i + 1];
      if (!from || !to) { d += `${from ? 'L' : 'M'}${x} ${y}`; return; }
      const a = Math.hypot(x - from[0], y - from[1]), b = Math.hypot(to[0] - x, to[1] - y), r = Math.min(18, a / 2, b / 2);
      d += `L${x + ((from[0] - x) / a) * r} ${y + ((from[1] - y) / a) * r}Q${x} ${y} ${x + ((to[0] - x) / b) * r} ${y + ((to[1] - y) / b) * r}`;
    });
    lines.setAttribute('width', box.width); lines.setAttribute('height', box.height);
    for (const path of [base, lit]) path.setAttribute('d', d);
    const [first, last] = [turns[0], turns.at(-1)];
    for (const [key, v] of Object.entries({ x1: first[0], y1: first[1], x2: last[0] + 0.01, y2: last[1] })) defs.firstChild.setAttribute(key, v);
    long = lit.getTotalLength();
    // How far along the line each step begins.
    const spans = turns.slice(1).map(([x, y], i) => Math.hypot(x - turns[i][0], y - turns[i][1])), all = spans.reduce((a, b) => a + b, 0);
    let run = 0; const reached = [0]; spans.forEach((v) => reached.push(run += v));
    starts = [0, 1, 2].map((i) => reached[i * 2] / all);
    drawn = -1;
  }
  return {
    fit,
    read(tall) { const { top, height } = root.getBoundingClientRect(); goal = span(tall * 0.74 - top, 0, Math.max(120, height - tall * 0.1)); ready ||= (light.jump(goal), true); },
    move(dt) { light.to = calm ? 1 : goal; light.move(dt); if (calm) light.jump(1); },
    draw() {
      const v = clamp(light.value);
      if (Math.abs(v - drawn) < 1e-4) return;
      drawn = v;
      const { x, y } = lit.getPointAtLength(long * v), glow = smooth(span(v, 0, 0.05)) * (1 - smooth(span(v, 0.97, 1)));
      lit.style.strokeDasharray = `${(long * v).toFixed(1)} ${long + 9}`;
      lit.style.opacity = v > 0.002 ? 1 : 0;
      for (const node of [head, core]) { node.setAttribute('cx', x.toFixed(1)); node.setAttribute('cy', y.toFixed(1)); node.style.opacity = glow.toFixed(3); }
      steps.forEach((step, i) => { const on = smooth(span(v, starts[i] - 0.03, starts[i] + 0.14)); step.style.opacity = mix(0.28, 1, calm ? 1 : on).toFixed(3); });
    },
  };
}

// The four lines about security. The one being read is bright, and the picture beside them acts it out.
function mountFacts(root, picture) {
  const facts = [...root.children].map((node) => ({ node, on: new Spring(0, { time: 0.45 }), top: 0 }));
  let current = 0;
  return {
    read(tall) { for (const fact of facts) fact.top = fact.node.getBoundingClientRect().top; current = Math.max(0, facts.findLastIndex(({ top }) => top < tall * 0.62)); picture.show(current); },
    move(dt) { facts.forEach(({ on }, i) => { on.to = i === current ? 1 : 0; on.move(dt); }); },
    draw() { for (const { node, on } of facts) node.style.setProperty('--on', clamp(on.value).toFixed(3)); },
  };
}

// Every price rises out of its line, like the headlines.
function mountBill(root) {
  for (const spot of root.querySelectorAll('[data-mark]')) spot.append(spot.dataset.mark === 'beeko' ? pixelMark({ size: 44 }) : dotIcon(spot.dataset.mark, { size: 46 }));
  const prices = [...root.querySelectorAll('b')].map((node) => {
    node.innerHTML = `<span>${node.innerHTML}</span>`;
    return { node, word: node.firstChild, up: new Spring(0, { time: 1 }), top: 0 };
  });
  return {
    read(tall) { for (const price of prices) { price.top = price.node.getBoundingClientRect().top; price.up.to = price.top < tall * 0.9 ? 1 : 0; } },
    move(dt) { for (const { up } of prices) up.move(dt); },
    draw() { for (const { word, up } of prices) if (calm) word.style.opacity = clamp(up.value).toFixed(3); else word.style.transform = `translateY(${((1 - up.value) * 112).toFixed(2)}%)`; },
  };
}

export function mountParts(stage) {
  const pictures = $$('[data-thing]').map((slot) => thing(slot, stage, { laptop, server, cloud, linux, mac, safe }[slot.dataset.thing]));
  const all = [mountStairs(document.querySelector('.stairs')), mountFacts(document.querySelector('.facts'), pictures.at(-1)), mountBill(document.querySelector('.bill')), ...pictures];
  onMove((dt) => { for (const part of all) part.move(dt); });
  return {
    fit() { for (const part of all) part.fit?.(); },
    read(tall) { for (const part of all) part.read(tall); },
    draw() { for (const part of all) part.draw(); },
  };
}
