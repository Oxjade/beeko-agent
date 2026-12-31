// The lights in the brain: one glowing block for each thing Beeko knows, at a place that belongs to it.
// A new one flies in, a forgotten one goes dark and drops out. Used by blocks.js, which draws the brain around them.
import { BufferAttribute, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { calm, clamp, dice, mix, smooth, span, Spring } from './motion.js';
import { blend, brainSpot, facing, spotCount } from './shapes.js';
import { colors, rgb } from './theme.js';

const MOST = spotCount + 20, REACH = 0.36; // Blocks at once, with those on their way. How far a light warms the brain around it.

const vertex = (shared) => /* glsl */`
  attribute vec4 at, turn, lamp; varying vec3 vNormal, vView; varying vec2 vUv; varying float vLit, vHot, vHalo;
  ${shared}
  void main() {
    float seed = lamp.w, lit = lamp.x * (1. + .05 * sin(uTime * (.7 + seed) + seed * 40.));
    vec3 c = spin(uScene, spin(uTurn[4], at.xyz) + uMove[4]) - vec3(0., 0., uFar), eye = normalize(-c);
    vHalo = position.z > 9. ? 1. : 0.; vUv = position.xy; vLit = lit; vHot = lamp.y; vNormal = vec3(0.); vView = eye;
    if (vHalo > .5) {
      // The shine lies a little in front of its block and fades when the block turns away.
      vLit *= smoothstep(-.12, .3, dot(spin(uScene, spin(uTurn[4], spin(turn, vec3(0., 0., 1.)))), eye) + lamp.z);
      c += eye * .14 + vec3(position.xy * (.3 + .1 * lamp.y) * step(.004, at.w * lit), 0.);
    } else {
      vec4 q = both(uScene, both(uTurn[4], turn)); vec3 h = vec3(1., 1., .8) * at.w; float r = .45 * h.z;
      vNormal = spin(q, normal); c += spin(q, position * (h - r) + normal * r); vView = normalize(-c);
    }
    gl_Position = projectionMatrix * vec4(c, 1.);
  }
`;
// Its light is mixed in the colours of the screen, so that it stays apricot however bright it gets.
const fragment = (tone) => /* glsl */`
  varying vec3 vNormal, vView; varying vec2 vUv; varying float vLit, vHot, vHalo;
  void main() {
    vec3 warm = ${tone.apricot}, deep = ${tone.ember}, white = ${tone.text}, ash = ${tone.ash};
    if (vHalo > .5) {
      float d = dot(vUv, vUv), a = max(0., 1. - d); a *= a * (exp(-d * 18.) * .75 + exp(-d * 4.5) * .3) * mix(.12, 1., smoothstep(.0, .09, d));
      float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5) - .5;
      vec3 c = mix(deep, warm, exp(-d * 6.)) * a * min(1.7, vLit);
      gl_FragColor = vec4(c + grain * .0039 * min(1., a * 60.), 0.); return;
    }
    vec3 n = normalize(vNormal), v = normalize(vView), k = normalize(vec3(-.42, .78, .62)); float nv = max(0., dot(n, v)), soft = max(0., (dot(n, k) + .3) / 1.3), on = smoothstep(0., .7, vLit);
    // Dark it is a small stone. Lit it is hot in the middle of each side and deep and warm towards its edges.
    vec3 stone = ash * (.45 + .75 * soft), lamp = mix(mix(deep, warm, smoothstep(.1, .55, nv)), white, clamp(smoothstep(.45, 1., nv) * (.42 + .4 * vHot) + .18 * soft * soft, 0., 1.));
    vec3 c = mix(stone, lamp, on) + white * pow(max(0., dot(n, normalize(k + v))), 60.) * .4;
    gl_FragColor = vec4(min(c, 1.), 1.);
  }
`;

const spots = [], help = { turn: new Quaternion(), axis: new Vector3() };
function placeOf(i) {
  if (spots[i]) return spots[i];
  const { p, n } = brainSpot(i), seed = dice(i + 5)(), a = seed * 6.283;
  return spots[i] = { p: p.map((v, k) => v + n[k] * 0.022), n, seed, turn: new Quaternion(...facing(n, [Math.cos(a), Math.sin(a), 0.3])) };
}
// The place that belongs to an id, and where to look next when somebody is already there.
const hash = (id) => { let h = 0x811c9dc5; for (const c of String(id)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; return (h ^ (h >>> 13)) >>> 0; };

export function mountMarks({ scene, uniforms, shared, block, pulse }) {
  const lamps = new Map(), known = new Map(), bits = []; // Lamps by place. Every id ever seen here keeps its place. Bits are the blocks.
  const lit = uniforms.uLit.value;
  let list = [], begun = false, busy = true, last = null, version = 0, ground = null, near = null; // near: for each block of the brain, the places around it.

  // A block and, as four more corners far in front, its shine.
  const g = new InstancedBufferGeometry(), n = block.place.count, join = (a, more) => new BufferAttribute(new Float32Array([...a.array, ...more]), 3);
  g.setAttribute('position', join(block.place, [-1, -1, 10, 1, -1, 10, 1, 1, 10, -1, 1, 10])); g.setAttribute('normal', join(block.out, Array(12).fill(0)));
  g.setIndex([...block.index.array, n, n + 1, n + 2, n, n + 2, n + 3]);
  const [at, turn, lamp] = ['at', 'turn', 'lamp'].map((name) => { const a = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a; });
  g.instanceCount = 0;
  const glsl = (v) => `vec3(${v.map((x) => x.toFixed(4)).join(', ')})`;
  const mesh = new Mesh(g, new ShaderMaterial({ uniforms, vertexShader: vertex(shared), fragmentShader: fragment({ apricot: glsl(rgb(colors.apricot)), ember: glsl(blend(rgb(colors.apricot), rgb(colors.rose), 0.42)), text: glsl(rgb(colors.text)), ash: glsl(blend(rgb(colors.rose), rgb(colors.raised), 0.55)) }), transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
  mesh.frustumCulled = false; mesh.renderOrder = 0.5; scene.add(mesh);

  function placeFor(id, wished, taken) {
    const old = known.get(id) ?? (Number.isInteger(wished) && wished >= 0 && wished < spotCount ? wished : null);
    if (old !== null && old !== undefined && (!taken.has(old) || taken.size >= spotCount)) return old;
    const h = hash(id), first = h % spotCount;
    if (taken.size >= spotCount) return first; // More things than places: they share.
    if (!taken.size) return first;
    // Far from the others and turned to the person, so that a few lights stand all over the brain and not in one corner of it. Among places that are about as good, the id decides.
    const others = [...taken].map((i) => placeOf(i).p);
    let best = first, most = -1;
    for (let i = 0; i < spotCount; i++) {
      if (taken.has(i)) continue;
      const { p, n: out } = placeOf(i), room = Math.min(...others.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])));
      const good = room * mix(0.6, 1, clamp(out[2] * 0.94 - out[0] * 0.33)) + 0.12 * (hash(h + i) / 0xffffffff);
      if (good > most) { most = good; best = i; }
    }
    return best;
  }

  function bit(spot, coming) {
    const place = placeOf(spot), side = place.p[0] > 0 ? 1 : -1;
    const one = { spot, place, p: [...place.p], v: [0, 0, 0], q: place.turn.clone(), size: new Spring(0, { time: 0.45, bounce: 0.25 }), glow: 0, state: 'in', age: 0, over: 0, wait: 0 };
    one.size.to = 1;
    if (coming) {
      // From below, where the lines stand, round the side and over its place.
      one.state = 'coming'; one.over = 0.62;
      one.p = [place.p[0] * 0.5 + side * 0.5, -2.5, 1.5]; one.v = [side * 2.6, 2.6, 1.2];
      one.q.setFromAxisAngle(new Vector3(side, 0.4, 0).normalize(), 2.4);
    }
    bits.push(one);
    if (bits.length > MOST) bits.splice(Math.max(0, bits.findIndex((b) => b.guest || b.state === 'falling')), 1);
    return one;
  }
  // It comes out of its place still glowing, and loses its light on the way down.
  function letGo(one) {
    if (one.state === 'falling') return;
    one.state = 'falling'; one.age = 0; one.glow = 1.1;
    one.v = one.v.map((v, k) => v * 0.4 + one.place.n[k] * 1.1 + (k === 1 ? 0.7 : k === 2 ? 0.5 : 0));
  }

  const drop = (one) => { const i = bits.indexOf(one); if (i >= 0) bits.splice(i, 1); };
  function fly(b, dt) {
    const { p, n, turn } = b.place, aim = p.map((v, k) => v + n[k] * b.over), left = Math.hypot(...b.p.map((v, k) => v - aim[k]));
    if (left < 0.5) b.over = Math.max(0, b.over - dt * 1.5);
    for (let k = 0; k < 3; k++) { b.v[k] += ((p[k] + n[k] * b.over - b.p[k]) * 30 - b.v[k] * 9.6) * dt; b.p[k] += b.v[k] * dt; }
    b.q.slerp(turn, 1 - Math.exp(-dt * mix(1.5, 9, smooth(span(left, 1.2, 0.1)))));
    b.glow = Math.min(0.9, b.glow + dt * 1.6);
    if (b.over > 0 || left > 0.02) return;
    // It is there: its light takes over and a wave runs through the brain.
    b.state = 'in'; b.p = [...p]; b.v = [0, 0, 0]; b.q.copy(turn); pulse(p);
    const owner = lamps.get(b.spot);
    if (owner) owner.lit.jump(Math.max(owner.lit.value, b.glow));
    if (b.guest) drop(b);
  }
  function fall(b, dt) {
    const { n } = b.place;
    b.age += dt; b.v[1] -= 4.2 * dt; b.glow = 1.1 * (1 - smooth(span(b.age, 0.35, 1.15)));
    for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * dt;
    b.q.premultiply(help.turn.setFromAxisAngle(help.axis.set(n[1], -n[0], 0.4).normalize(), dt * 5));
    b.size.to = b.age > 1.05 ? 0 : 1;
    if (b.p[1] < -3.2 || (b.age > 1.1 && b.size.value < 0.02)) drop(b);
  }
  function show() {
    bits.forEach((b, i) => {
      const owner = lamps.get(b.spot), mine = owner?.block === b, on = mine && b.state === 'in' ? Math.max(0, owner.lit.value) : b.glow;
      // Brighter ones are larger, and so are those that stand for several things.
      const more = mine ? clamp(owner.ids.length - 1, 0, 4) * 0.06 : 0, big = (0.04 + 0.014 * clamp(on - 0.2) + 0.012 * clamp(on - 1)) * (1 + more);
      at.setXYZW(i, ...b.p, b.wait > 0 && b.state === 'coming' ? 0 : Math.max(0, b.size.value) * big);
      turn.setXYZW(i, b.q.x, b.q.y, b.q.z, b.q.w); lamp.setXYZW(i, on, clamp(on - 1), b.state === 'in' ? 0 : 2, b.place.seed);
    });
    g.instanceCount = bits.length; at.needsUpdate = turn.needsUpdate = lamp.needsUpdate = true; version++;
  }

  // For each block of the brain the places near it, the nearest first: [place, how far, place, how far, ...].
  function neighbours({ array, count }) {
    const all = Array.from({ length: spotCount }, (_, i) => placeOf(i).p), lists = [];
    for (let b = 0; b < count; b++) {
      const x = array[b * 4], y = array[b * 4 + 1], z = array[b * 4 + 2], list = [];
      for (let i = 0; i < spotCount; i++) { const p = all[i], far = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2; if (far < REACH * REACH) list.push([i, Math.sqrt(far)]); }
      lists.push(list.sort((a, c) => a[1] - c[1]).flat());
    }
    return lists;
  }
  // Each block gets the light of up to four lamps: the number of its place, and behind the point how much of it.
  function warm() {
    // The more lights there are, the closer each keeps to itself, so that the brain stays violet between them.
    const reach = mix(REACH, 0.23, span(lamps.size, 10, 45)), to = ground.array;
    near.forEach((list, b) => {
      let k = 0;
      for (let i = 0; i < list.length && k < 4 && list[i + 1] < reach; i += 2) if (lamps.has(list[i])) to[b * 4 + k++] = list[i] + (1 - (list[i + 1] / reach) ** 2) ** 2 * 0.97;
      while (k < 4) to[b * 4 + k++] = -1;
    });
    ground.needsUpdate = true;
  }

  function rename(was, id) {
    known.set(id, known.get(was)); known.delete(was);
    for (const one of lamps.values()) one.ids = one.ids.map((old) => (old === was ? id : old));
    for (const one of list) if (one.id === was) one.id = id;
  }

  // Where a place is on the screen, and front: 1 when it faces the person, below 0 when it is behind the brain.
  function where(spot, box) {
    const { p, n } = placeOf(spot), { uTurn, uMove, uScene, uFar } = uniforms, turned = (v) => new Vector3().fromArray(v).applyQuaternion(uTurn.value[4]);
    const v = turned(p).add(uMove.value[4]).applyQuaternion(uScene.value), out = turned(n).applyQuaternion(uScene.value);
    v.z -= uFar.value;
    const e = box.camera.projectionMatrix.elements, x = (e[0] * v.x + e[8] * v.z) / -v.z, y = (e[5] * v.y + e[9] * v.z) / -v.z;
    return { x: box.left + ((x + 1) / 2) * box.width, y: box.top + ((1 - y) / 2) * box.height, front: -out.dot(v) / v.length() };
  }

  return {
    mesh,
    get busy() { return busy; },
    get version() { return version; },
    // The brain is there. ground: for each of its blocks, which lights it gets.
    stand(set) { near = neighbours(set.place); ground = new InstancedBufferAttribute(new Float32Array(set.place.count * 4).fill(-1), 4).setUsage(DynamicDrawUsage); warm(); return ground; },
    set(next) {
      for (const { id, was } of next) if (was !== undefined && known.has(was) && !known.has(id)) rename(was, id);
      const ids = new Set(next.map((item) => item.id)), taken = new Set(), now = new Map();
      // Those that are already there keep their places. The others come after them.
      for (const item of [...next.filter(({ id }) => known.has(id)), ...next.filter(({ id }) => !known.has(id))]) {
        const spot = placeFor(item.id, item.spot, taken);
        taken.add(spot); known.set(item.id, spot);
        if (now.has(spot)) now.get(spot).push(item); else now.set(spot, [item]);
      }
      for (const [spot, one] of lamps) {
        if (!now.has(spot)) { one.ids = []; one.lit.to = 0; one.lit.tune(0.5); if (!calm) letGo(one.block); }
        else if (!calm && one.ids.some((id) => !ids.has(id))) letGo(bit(spot)); // It shared its place.
      }
      let waits = 0;
      for (const [spot, items] of now) {
        const want = Math.max(...items.map((item) => item.lit ?? 1)), old = lamps.get(spot), names = items.map((item) => item.id);
        if (old?.ids.length) {
          const more = begun && !calm && names.some((id) => !list.some((item) => item.id === id));
          Object.assign(old, { ids: names, want });
          if (more) Object.assign(bit(spot, true), { wait: waits++ * 0.14, guest: true });
          continue;
        }
        // A new light, or one that is just going out and comes back.
        const flies = begun && !calm, block = old?.block.state === 'in' ? old.block : bit(spot, flies), { p, seed } = placeOf(spot);
        block.wait = block.state === 'coming' ? waits++ * 0.14 : 0;
        if (block.state === 'in' && !old) block.size.to = 0;
        lamps.set(spot, { spot, ids: names, want, block, lit: (old?.lit ?? new Spring(0)).tune(0.6, 0.1), wait: flies || old ? 0 : 0.25 + 0.5 * span(p[0], -1.4, 1.4) + 0.3 * seed });
      }
      list = next.map(({ id, lit: bright = 1 }) => ({ id, lit: bright })); begun ||= next.length > 0; busy = true;
      if (ground) warm();
    },
    // From now on what is added flies in, even when nothing was there before.
    begin() { begun = true; },
    move(dt, stands) {
      if (!busy) return;
      let moving = false, fewer = false;
      for (const b of [...bits]) {
        if (b.wait > 0) {
          b.wait -= dt; moving = true;
          if (b.state === 'coming') continue;
        }
        if (b.state === 'coming') { fly(b, dt); moving = true; }
        if (b.state === 'falling') { fall(b, dt); moving = true; }
        if (!b.size.still) { b.size.move(dt); moving = true; }
      }
      for (const [spot, one] of lamps) {
        const { block: b } = one;
        if (one.wait > 0) { if (stands > 0.75) one.wait -= dt; moving = true; if (one.wait <= 0) b.size.to = 1; }
        else if (b.state === 'in') one.lit.to = one.ids.length ? one.want : 0;
        if (!one.lit.still) { one.lit.move(dt); moving = true; }
        lit[spot] = Math.max(0, one.lit.value);
        if (one.ids.length || one.lit.value >= 0.02 || (!calm && b.state !== 'falling' && bits.includes(b))) continue;
        lamps.delete(spot); lit[spot] = 0; fewer = true;
        if (calm) drop(b);
      }
      if (fewer && ground) warm();
      show();
      busy = moving;
    },
    // box: where the brain is on the screen, and its camera. The nearest light that can be seen, or null.
    at(x, y, box) {
      let best = null, close = 26;
      for (const [spot, one] of lamps) {
        if (!one.ids.length) continue;
        const place = where(spot, box), far = Math.hypot(place.x - x, place.y - y) + (one.want < 0.5 ? 9 : 0);
        if (place.front > 0.08 && far < close) { close = far; best = one; }
      }
      if (!best) return null;
      // Several things share this light: the brightest first, then one after another.
      const bright = (id) => list.find((item) => item.id === id).lit, top = Math.max(...best.ids.map(bright)), all = best.ids.filter((id) => bright(id) === top);
      return last = all[(all.indexOf(last) + 1) % all.length];
    },
    toFront(id) {
      if (!known.has(id)) return null;
      const [x, y, z] = placeOf(known.get(id)).n;
      return [-Math.atan2(x, z) - 0.34, Math.atan2(y, Math.hypot(x, z)) - 0.06];
    },
    where: (id, box) => (known.has(id) ? where(known.get(id), box) : null),
    spots: () => Object.fromEntries(known),
    remove() { scene.remove(mesh); g.dispose(); mesh.material.dispose(); },
  };
}
