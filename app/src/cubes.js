// A code made of glossy blocks. It builds itself, light passes over it, and its blocks can fly off and gather in a point.
// Used on the page that explains how to connect, and for the real code once the camera has found it.
import {
  AddEquation, BoxGeometry, Camera, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry,
  Quaternion, Scene, ShaderMaterial, Vector2, Vector3, Vector4, Euler,
} from 'three';
import { calm, clamp, dice, mix, smooth, Spring } from '../../look/motion.js';
import { softPointer } from '../../look/stage.js';
import { colors, rgb } from '../../look/theme.js';

const SIDE = 21; // Blocks along one side.
const AXIS = new Vector3(0, 0, 1);
const nothing = { build() {}, place() {}, fly(to, then) { then?.(); }, fade() {}, flying: false, remove() {} };

// Three corner marks, the rest by chance. It looks like a code and says nothing.
function filled(x, y, roll) {
  for (const [cx, cy] of [[3, 3], [SIDE - 4, 3], [3, SIDE - 4]]) {
    const far = Math.max(Math.abs(x - cx), Math.abs(y - cy));
    if (far <= 4) return (far === 3 || far <= 1) && 0.5;
  }
  return roll() < 0.47 && roll();
}
function blocks() {
  const roll = dice(23), cells = [], ways = [], box = new BoxGeometry(1, 1, 1), g = new InstancedBufferGeometry();
  const has = Array.from({ length: SIDE }, (_, y) => Array.from({ length: SIDE }, (_, x) => filled(x, y, roll)));
  const at = (x, y) => (has[y]?.[x] === undefined || has[y][x] === false ? 1 : 0);
  const bare = [];
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) if (has[y][x] !== false) {
    cells.push(x - (SIDE - 1) / 2, (SIDE - 1) / 2 - y, (x + y * 1.25) / (SIDE * 2.25), has[y][x]);
    ways.push(roll(), roll(), roll(), roll());
    bare.push(at(x + 1, y), at(x, y - 1), at(x - 1, y), at(x, y + 1));
  }
  g.setAttribute('position', box.attributes.position); g.setAttribute('normal', box.attributes.normal); g.setIndex(box.index);
  for (const [name, list] of Object.entries({ cell: cells, way: ways, bare })) g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(list), 4));
  g.instanceCount = cells.length / 4;
  return g;
}

const common = `
uniform vec3 violet, rose, apricot, indigo, spot, goal;
uniform vec2 size;
uniform float flash, sweep, clock;
vec3 bright(vec3 c) { float m = max(c.r, max(c.g, c.b)); return m > 1. ? mix(c / m, vec3(1.), min(1., (m - 1.) * .8)) : c; }`;
const vertex = `${common}
attribute vec4 cell, way, bare;
uniform vec4 turn;
uniform float built, going;
varying vec3 face, sideways, upright, inside, here;
varying vec4 open;
varying float lit, hot;
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 about(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1. - cos(a)); }
void main() {
  // Arriving: each block has its own moment, flies in from the side it belongs to, and presses in a little too far.
  float own = clamp((built - cell.z * 1.05 - way.x * .22) / .82, 0., 1.), back = own - 1.;
  float land = 1. + 2.1 * back * back * back + 1.1 * back * back, away = 1. - land;
  // Leaving: the outer ones go first, on a curve round the point where they all end.
  float go = smoothstep(way.y * .3 + (1. - length(cell.xy) / 15.) * .12, way.y * .3 + .68, going);
  float ease = go * go * (3. - 2. * go);
  float line = cell.y - sweep * 10.5, crest = exp(-line * line * (line > 0. ? .05 : .5));
  vec3 axis = normalize(way.yzw - .5 + .001);
  float tumble = away * (2.5 + way.w * 3.) + sin(go * 3.14159) * (2. + way.z * 4.);
  float high = .8 + .7 * cell.w;
  vec3 local = about(position * vec3(.95, .95, high), axis, tumble);
  vec3 base = vec3(cell.xy, high * .5 + crest * .9 + .3 * sin(clock * .9 + cell.x * .35 - cell.y * .22));
  base += away * vec3(cell.x * .9 + (way.x - .5) * 13., cell.y * .7 + (way.z - .5) * 11., 5. + way.w * 9.);
  here = base + local;
  // The block's middle travels, and the block shrinks towards it, so it stays a block and never becomes a streak.
  vec3 mid = spin(turn, base) * spot.z, part = spin(turn, local) * spot.z;
  mid.xy += spot.xy - goal.xy;
  float angle = ease * (1.5 + way.z * .9), c = cos(angle), s = sin(angle);
  vec2 middle = goal.xy + mat2(c, s, -s, c) * mid.xy * (1. - ease);
  part *= mix(1., goal.z, ease) * (1. - smoothstep(.86, 1., go)) * smoothstep(0., .3, own);
  vec2 centre = mix(spot.xy, goal.xy, ease);
  vec2 put = centre + (middle + part.xy - centre) * (1. + (mid.z + part.z) / 900.);
  sideways = about(vec3(1., 0., 0.), axis, tumble); upright = about(vec3(0., 1., 0.), axis, tumble);
  inside = position; face = normal;
  open = mix(bare, vec4(1.), smoothstep(0., .12, away + go));
  lit = crest; hot = smoothstep(.1, .8, go);
  gl_Position = vec4(put * 2. / size, -(mid.z + part.z + go * 200.) / 4000., 1.);
  if (own <= 0. || go >= 1.) gl_Position = vec4(2., 2., 2., 1.);
}`;
const fragment = `${common}
uniform vec4 turn;
uniform vec3 lamp;
uniform float glowing;
varying vec3 face, sideways, upright, inside, here;
varying vec4 open;
varying float lit, hot;
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
// Light far from its lamp turns from white to apricot, rose, violet and indigo, like the rim of the orb.
vec3 warmth(float v) {
  vec3 c = mix(indigo, violet, smoothstep(0., .16, v));
  c = mix(c, rose, smoothstep(.12, .38, v)); c = mix(c, apricot, smoothstep(.32, .66, v));
  return mix(c, vec3(1., .96, .9), smoothstep(.62, 1.1, v));
}
void main() {
  // Where a block stands free its edge is a small polished bevel.
  vec3 wide = clamp(fwidth(inside) * 1.25, .08, .26), from = .5 - wide * 1.3, to = .5 - wide * .3;
  vec3 turns = (smoothstep(from, to, inside) * vec3(open.xy, 1.) - smoothstep(from, to, -inside) * vec3(open.zw, 1.)) * (1. - abs(face));
  float rim = max(max(abs(turns.x), abs(turns.y)), abs(turns.z));
  vec3 bent = face + turns * .9, n = normalize(sideways * bent.x + upright * bent.y + cross(sideways, upright) * bent.z), seen = spin(turn, n);
  // The studio: a soft light from above on the left, and one long reflection that slides over the whole slab.
  float key = max(0., dot(seen, normalize(vec3(-.42, .66, .62))));
  float slide = (here.y * .8 - here.x * .55) / 10.5 + seen.x * .9 - seen.y * .5 + sin(clock * .43) * .7 + .25;
  float gloss = (exp(-slide * slide * 130.) * .55 + exp(-slide * slide * 9.) * .1) * smoothstep(.15, .7, seen.z);
  vec3 c = mix(indigo * .16, violet * .5, key * key) * (.5 + .7 * key);
  c += mix(violet, vec3(1.), .5) * gloss;
  // The lamp floats close above the blocks. Sides that look at it catch it, and it runs down between them.
  vec3 to1 = lamp - here;
  float d = length(to1), fall = 1. / (1. + d * d * .02), caught = (max(0., dot(n, to1 / d)) * .85 + .15) * fall * glowing;
  c += warmth(caught * 1.25) * caught * 1.5;
  vec3 to2 = vec3(0., sweep * 10.5 - here.y, 2.6 - here.z);
  float d2 = length(to2), bar = (max(0., dot(n, to2 / d2)) * .8 + .2) / (1. + d2 * d2 * .16);
  c += warmth(bar * 1.5) * bar * 1.7;
  vec3 edge = mix(violet, vec3(1.), .42) * (.12 + 1.1 * key * key) + warmth(caught * 1.7 + bar) * (caught * 1.5 + bar);
  c = mix(c, edge, rim * .8);
  c = mix(c, mix(mix(rose, apricot, .75), vec3(1., .98, .95), .35 + .65 * key) * (.75 + .5 * key + rim * .3), clamp(flash * 1.2 + hot * .85, 0., 1.));
  gl_FragColor = vec4(bright(c), 1.);
}`;
const haloVertex = 'varying vec2 v; void main() { v = position.xy * 2.; gl_Position = vec4(v, 0., 1.); }';
const haloFragment = `${common}
uniform float air;
varying vec2 v;
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  vec2 p = v * size * .5 - spot.xy, q = p / (spot.z * 10.5);
  float d = length(q * vec2(.92, 1.));
  vec3 tint = mix(violet, mix(rose, apricot, .55), smoothstep(-.9, 1.1, q.x * .8 - q.y * .6));
  vec3 c = tint * (exp(-d * d * .75) * .3 + exp(-d * 1.9) * .12) * air;
  c += mix(apricot, vec3(1.), .5) * flash * exp(-d * d * 1.6) * .5;
  c += (grain(gl_FragCoord.xy) - .5) / 255. * step(.002, c.r + c.b);
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`;

/**
 * where()  gives { x, y, size } of the code in the window: its middle and its side. It may change every frame.
 * build()  the blocks fly together. place({ x, y, size, angle }) puts them there at once, flat, for a code the camera sees.
 * fly(goal, done)  all of them gather at goal() = { x, y, r } and done is called when most of them are there.
 */
export function mountCubes(stage, where) {
  if (!stage) return nothing;
  const canvas = stage.renderer.domElement, colour = (name) => ({ value: new Vector3(...rgb(colors[name])) });
  const u = {
    violet: colour('violet'), rose: colour('rose'), apricot: colour('apricot'), indigo: colour('indigo'),
    spot: { value: new Vector3() }, goal: { value: new Vector3(0, 0, 0.3) }, size: { value: new Vector2(1, 1) }, turn: { value: new Vector4(0, 0, 0, 1) },
    built: { value: -1 }, going: { value: 0 }, lamp: { value: new Vector3() }, glowing: { value: 1 }, flash: { value: 0 }, sweep: { value: -9 }, clock: { value: 0 }, air: { value: 0 },
  };
  const scene = new Scene(), camera = new Camera(), light = stage.layer(1);
  const cubes = new Mesh(blocks(), new ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: fragment }));
  const halo = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ uniforms: u, vertexShader: haloVertex, fragmentShader: haloFragment, transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
  halo.renderOrder = -1;
  for (const mesh of [halo, cubes]) { mesh.frustumCulled = false; scene.add(mesh); }
  const flat = new Spring(0, { time: 0.9 }), flash = new Spring(0, { time: 0.5 }), air = new Spring(0, { time: 1.2 }), angle = new Quaternion(), tilt = new Quaternion(), euler = new Euler();
  let pinned = null, goal = null, done = null, passing = 0, clock = 0;

  const leave = light.add({
    el: canvas,
    move(dt, t) {
      clock = t;
      for (const s of [flat, flash, air]) s.move(dt);
      if (u.built.value >= 0) u.built.value += dt;
      if (goal) {
        u.going.value = Math.min(1.3, u.going.value + dt / 1.05);
        air.to = 0;
        if (u.going.value > 0.8) { done?.(); done = null; }
        return;
      }
      // A bar of light goes down over the code, then it rests.
      if (u.built.value > 2.2) { passing = (passing + dt) % 4.6; u.sweep.value = passing < 1.7 ? mix(1.5, -1.9, smooth(passing / 1.7)) : -9; }
    },
    draw(renderer, box) {
      const { x, y, size, angle: lean = 0 } = pinned ?? where(), f = clamp(flat.value);
      u.size.value.set(box.width, box.height);
      u.spot.value.set(x - box.width / 2, box.height / 2 - y, Math.max(0.01, size / SIDE));
      if (goal) { const to = goal(); u.goal.value.set(to.x - box.width / 2, box.height / 2 - to.y, clamp(to.r / 8 / u.spot.value.z, 0.05, 1.5)); }
      const life = calm ? 0 : 1;
      angle.setFromEuler(euler.set(-0.5 + Math.sin(clock * 0.5) * 0.05 * life + softPointer.y * 0.12, 0.36 + Math.sin(clock * 0.37 + 1) * 0.09 * life + softPointer.x * 0.16, 0.14));
      tilt.setFromAxisAngle(AXIS, -lean);
      angle.slerp(tilt, f);
      u.turn.value.set(angle.x, angle.y, angle.z, angle.w);
      const run = clock * life + 2.2;
      u.lamp.value.set(Math.sin(run * 0.53) * 5.5 + 1.5 + softPointer.x * 4, Math.cos(run * 0.41) * 4.5 - 1.5 + softPointer.y * 4, 3.4);
      u.clock.value = clock * life; u.flash.value = Math.max(0, flash.value); u.air.value = Math.max(0, air.value);
      renderer.render(scene, camera);
    },
  });
  return {
    build() { u.built.value = calm ? 9 : 0; air.to = 1; if (calm) air.jump(1); },
    place(spot) { pinned = spot; flat.jump(1); u.built.value = 9; flash.jump(1); flash.to = 0; air.to = 1; },
    fly(to, then) { if (goal) return; goal = to; done = then; u.going.value = 0; u.sweep.value = -9; pinned ??= where(); },
    fade: (v) => light.fade(v),
    get flying() { return Boolean(goal); },
    remove() { leave(); for (const mesh of [halo, cubes]) { mesh.geometry.dispose(); mesh.material.dispose(); } },
  };
}
