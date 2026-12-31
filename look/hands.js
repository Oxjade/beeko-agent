// A mechanical hand and a human hand, drawn as round dots on a fixed grid, reaching for a star of blocks.
import {
  AddEquation, BoxGeometry, BufferAttribute, BufferGeometry, Camera, CustomBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh,
  OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import { calm, clamp, dice, mix, onDraw, smooth, span, Spring } from './motion.js';
import { pointer } from './stage.js';
import { colors, rgb } from './theme.js';
import { handData } from './hand-data.js';

const { parents, tip } = handData, JOINTS = parents.length, UPWARD = [25, 0, ...Array.from({ length: 24 }, (_, i) => i + 1)];
const flex = handData.flex.map((p) => new Vector3(...p));
const fingerOf = (j) => (j === 0 || j === 25 ? -1 : j < 5 ? 0 : Math.floor((j - 5) / 5) + 1);
const color = (name) => new Vector3(...rgb(colors[name]));

// ---- the two hands as one mesh ----

function unpack({ count, faces, rings, pack }, isSkin) {
  const all = Uint8Array.from(atob(pack), (c) => c.charCodeAt(0)).buffer;
  let at = 0;
  const take = (Type, n) => { const part = new Type(all, at, n); at += part.byteLength; return part; };
  const mesh = { count, points: take(Int16Array, count * 3), folds: take(Int8Array, count * 2), shade: take(Uint8Array, count * 2) };
  if (isSkin) return { ...mesh, index: take(Uint16Array, faces * 3), joints: take(Uint8Array, count * 3), weights: take(Uint8Array, count * 3) };
  Object.assign(mesh, { joints: [], tone: [], index: [] });
  let base = 0;
  for (const [rows, sides, joint, tone] of rings) {
    for (let i = 0; i < rows * sides; i++) { mesh.joints.push(joint); mesh.tone.push(tone ? 255 : Math.round((Math.floor(i / sides) / (rows - 1)) * 100)); }
    for (let r = 0; r < rows - 1; r++) for (let k = 0; k < sides; k++) {
      const i = base + r * sides, l = (k + 1) % sides;
      mesh.index.push(i + k, i + sides + l, i + l, i + k, i + sides + k, i + sides + l);
    }
    base += rows * sides;
  }
  return mesh;
}
function handsGeometry() {
  const human = unpack(handData.human, true), machine = unpack(handData.machine, false), n = human.count + machine.count;
  const points = new Float32Array(n * 3), normals = new Float32Array(n * 3), joints = new Uint8Array(n * 3), weights = new Uint8Array(n * 3), looks = new Uint8Array(n * 4);
  [human, machine].forEach((m, side) => {
    const from = side ? human.count : 0;
    for (let i = 0; i < m.count; i++) {
      const o = from + i;
      let x = m.folds[i * 2] / 127, y = m.folds[i * 2 + 1] / 127;
      const z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
      normals.set([x, y, z], o * 3);
      for (let k = 0; k < 3; k++) points[o * 3 + k] = m.points[i * 3 + k] / handData.scale;
      for (let k = 0; k < 3; k++) {
        joints[o * 3 + k] = side ? (k ? 0 : m.joints[i] + JOINTS) : m.joints[i * 3 + k];
        weights[o * 3 + k] = side ? (k ? 0 : 255) : m.weights[i * 3 + k];
      }
      looks.set([m.shade[i * 2], m.shade[i * 2 + 1], side ? 255 : 0, side ? m.tone[i] : 0], o * 4);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(points, 3));
  g.setAttribute('normal', new BufferAttribute(normals, 3));
  g.setAttribute('joint', new BufferAttribute(joints, 3));
  g.setAttribute('weight', new BufferAttribute(weights, 3, true));
  g.setAttribute('looks', new BufferAttribute(looks, 4, true));
  g.setIndex([...human.index, ...Array.from(machine.index, (i) => i + human.count)]);
  return g;
}

const handsVertex = `
attribute vec3 joint, weight;
attribute vec4 looks;
uniform vec4 bones[${JOINTS * 6}];
uniform vec2 size, posed;
varying vec3 at, facing;
varying vec4 look;
void main() {
  vec4 p = vec4(position, 1.), row[3];
  for (int r = 0; r < 3; r++) {
    row[r] = vec4(0.);
    for (int k = 0; k < 3; k++) row[r] += bones[int(joint[k]) * 3 + r] * weight[k];
  }
  at = vec3(dot(row[0], p), dot(row[1], p), dot(row[2], p));
  facing = vec3(dot(row[0].xyz, normal), dot(row[1].xyz, normal), dot(row[2].xyz, normal));
  look = vec4(mix(looks.x, looks.y, looks.z > .5 ? posed.y : posed.x), looks.yzw);
  gl_Position = vec4(at.xy * 2. / size, -at.z / 4000., 1.);
}`;
// Light that is too strong turns white instead of changing colour.
const bright = 'vec3 bright(vec3 c) { float m = max(c.r, max(c.g, c.b)); return m > 1. ? mix(c / m, vec3(1.), min(1., (m - 1.) * .8)) : c; }';
const handsFragment = `${bright}
uniform vec3 violet, rose, apricot, star, tips[2];
uniform vec2 size;
uniform float hand, power, heat, side, foot;
varying vec3 at, facing;
varying vec4 look;
void main() {
  float machine = look.z, away = machine > .5 ? 1. : -1.;
  vec3 n = normalize(facing);
  vec3 key = normalize(vec3(.3 * away, .85, .5));
  float open = look.x, lit = max(0., dot(n, key)), soft = .5 + .5 * dot(n, key);
  float edge = pow(1. - abs(n.z), 3.);
  vec2 toStar = star.xy - at.xy;
  float far = length(toStar) / hand;
  vec3 glowFrom = normalize(vec3(toStar / hand, .28));
  float glow = power * max(0., dot(n, glowFrom) * .8 + .2) / (1. + far * far * 9.) * (.35 + .65 * open);
  vec3 c;
  if (machine > .5) {
    // Polished shell: a bright strip of studio light above, a dark band, then a weak light from below.
    float h = n.y * .86 + n.z * .32;
    float strip = smoothstep(.5, .92, h);
    float band = smoothstep(.05, .5, n.y) * (1. - strip);
    float v = .16 + .36 * soft - .1 * band + .5 * strip;
    v += .3 * smoothstep(.32, .06, look.w) * max(0., n.z * .6 + n.y * .5);
    float joint = step(.5, look.w);
    v *= (.34 + .66 * open) * mix(1., .22, joint);
    c = mix(violet * vec3(.5, .52, .62), vec3(.84, .81, .95), smoothstep(.05, .5, v)) * (.08 + 1.42 * v);
    c += vec3(1., .97, 1.) * pow(max(0., dot(n, normalize(key + vec3(0., 0., 1.)))), 22.) * .4 * open * (1. - joint);
    c += mix(violet, vec3(1.), .35) * glow * 1.1 * (1. - .9 * joint);
  } else {
    float v = (.2 + .34 * soft + .46 * lit) * (.3 + .7 * open);
    vec3 deep = rose * vec3(.62, .3, .36), skin = mix(rose, apricot, .7), pale = mix(apricot, vec3(1.), .6);
    c = mix(deep, skin, smoothstep(.12, .52, v));
    c = mix(c, pale, smoothstep(.55, 1., v)) * (.19 + .95 * v);
    c += mix(apricot, vec3(1.), .5) * edge * .22 * open * soft;
    c += mix(apricot, vec3(1.), .35 + .3 * heat) * glow * .9;
  }
  vec3 fromTip = machine > .5 ? tips[1] : tips[0];
  float reach = length(at.xy - fromTip.xy) / hand;
  // The arm dims along its length and still has faint dots where it leaves the picture.
  float fade = 1. - smoothstep(.6, fromTip.z, reach) * .93;
  fade *= smoothstep(0., side, (size.x * .5 - abs(at.x)) / hand + side * .3) * smoothstep(foot * .45, foot, .5 + at.y / size.y);
  c *= fade * mix(machine > .5 ? vec3(.8, .74, 1.) : vec3(1., .74, .66), vec3(1.), fade);
  gl_FragColor = vec4(bright(c), 1.);
}`;

// ---- dots, light and rays, all in one flat picture ----

const dotsVertex = 'void main() { gl_Position = vec4(position.xy * 2., 0., 1.); }';
const dotsFragment = `${bright}
uniform sampler2D hands;
uniform vec3 violet, rose, apricot, indigo, star;
uniform vec2 origin, size, grid;
uniform vec4 waves[2];
uniform float cell, sharp, power, flash, heat, radius, time, shown;
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float beams(float a, float t) {
  float s = sin(a * 3. + t * .21 + sin(a * 2. - t * .13) * 1.3) * .35 + .65;
  float f = sin(a * 11. - t * .32 + sin(a * 5. + t * .17) * 2.) * .5 + .5;
  #ifdef RICH
  float g = sin(a * 23. + t * .27 + sin(a * 7.) * 1.7) * .5 + .5;
  #else
  float g = .5;
  #endif
  return s * s * (.2 + f * f * .7 + f * g * .8);
}
void main() {
  vec2 p = (gl_FragCoord.xy - origin) / sharp - size * .5;
  vec2 id = floor(p / cell + grid * .5), mid = (id + .5 - grid * .5) * cell;
  vec2 fromStar = mid - star.xy;
  float d = length(fromStar), ring = 0., push = 0.;
  for (int i = 0; i < 2; i++) {
    float x = (d - waves[i].x) / waves[i].y, crest = exp(-x * x * (x > 0. ? 5. : 1.4)) * waves[i].z;
    ring += crest;
    push += crest * x;
  }
  vec2 shift = fromStar / max(d, 1.) * ring * cell * -1.6;
  // Four reads around the middle of the cell, so a dot swells and shrinks as an edge passes instead of switching.
  vec2 spot = id + .5 + shift / cell;
  vec4 h = (texture2D(hands, (spot + vec2(.25, .25)) / grid) + texture2D(hands, (spot + vec2(-.25, .25)) / grid) + texture2D(hands, (spot + vec2(.25, -.25)) / grid) + texture2D(hands, (spot - vec2(.25, .25)) / grid)) * .25;
  vec3 c = h.rgb;
  if (c.r > c.b * 1.12) c.gb *= mix(.72, 1., h.a);
  float light = max(c.r, max(c.g, c.b)) / max(h.a, .001);
  // On an outline a dot gets dimmer more than smaller, so the edge stays round dots and never turns to dust.
  float solid = smoothstep(.06, .9, h.a) * shown, there = smoothstep(.04, .3, h.a) * shown;
  // A fingertip over the star is lit by it, so it never shows as dark holes.
  vec3 lit = mix(mix(violet, vec3(1.), .62), mix(apricot, vec3(1.), .5), step(star.x, mid.x)) * (.55 + .6 * light);
  float over = power * smoothstep(1.2, .95, d / radius);
  c = mix(c, max(c / max(h.a, .08), lit), over);
  float r = (.31 + .15 * smoothstep(.0, .55, light) + .04 * ring) * mix(.66, 1., solid) * smoothstep(0., .08, there);
  c *= there;
  c += h.a * ring * mix(mix(rose, apricot, .6), vec3(1.), .4) * (.2 + light * .75);
  float bare = (1. - solid) * ring;
  r = max(r, .17 * smoothstep(.02, .5, bare));
  c += mix(violet, rose, .5 + .5 * sin(atan(fromStar.y, fromStar.x) + 1.)) * bare * .5;
  vec2 rim = smoothstep(0., .12, 1. - abs(p) / size * 2.);
  float px = 1. / (cell * sharp), out1 = length(p - mid) / cell;
  float dot1 = smoothstep(r + px * .75, r - px * .75, out1) * min(1., r / px);
  c = bright(c) * dot1 * rim.y;

  vec2 q = (p - star.xy) / radius;
  float l = length(q), a = atan(q.y, q.x);
  vec3 side = mix(violet, mix(rose, apricot, .7), smoothstep(-.7, .8, q.x / max(l, .001) * .7 - q.y / max(l, .001) * .55));
  side = mix(side, mix(apricot, rose, .25), heat * .4);
  float past = smoothstep(.35, 1.15, l);
  float fall = 1.75 + .35 * sin(a * 4. + time * .17) + .3 * sin(a * 9. - time * .11);
  float ray = beams(a, time) * exp(-l * fall) * past * 2.;
  ray /= 1. + ray * 1.4;
  float halo = exp(-l * l * 1.1) * .18 + exp(-l * 1.35) * .22;
  vec3 air = side * (ray * (.18 + power * .95) + halo * power);
  air += mix(side, vec3(1.), .8) * exp(-l * l * 12.) * power * .3;
  air += mix(apricot, vec3(1.), .55) * flash * (exp(-l * l * 2.4) * .8 + exp(-l * .8) * .28 + ray * 1.6);
  c += air * min(rim.x, rim.y);
  c += (grain(gl_FragCoord.xy) - .5) / 255. * step(.002, c.r + c.b);
  c = clamp(c, 0., 1.);
  // Light adds to the star, but dots cover it.
  gl_FragColor = vec4(c, max(max(dot1 * there, .35 * smoothstep(.72, .4, out1) * solid), max(c.r, max(c.g, c.b)) * smoothstep(1.2, 2., l)));
}`;

// ---- the star ----

// Each arm is a list of layers going outwards. Each layer says from which step to which step across it is filled.
const ARMS = [
  [[0, 0], [0, 0], [0, 1], [0, 1], [0, 1], [-1, 1], [0, 1], [0, 0]],
  [[0, 0], [0, 0], [0, 1], [-1, 1], [-1, 0], [-1, 0], [-1, 1], [-1, -1]],
  [[0, 0], [0, 0], [0, 1], [0, 1], [0, 2], [0, 2], [0, 1], [1, 1]],
  [[0, 0], [0, 0], [-1, 0], [-1, 0], [-2, 0], [-1, 1], [-1, 0], [0, 0]],
  [[0, 0], [0, 0], [0, 1], [-1, 1], [-1, 1], [0, 1], [0, 1], [0, 0]],
  [[0, 0], [0, 0], [-1, 0], [-1, 0], [-2, 0], [-2, 0], [-1, 0], [0, 0]],
];
const DEEP = 2, LONG = 8;
function starGeometry() {
  const roll = dice(7), spots = [], ways = [];
  ARMS.forEach((layers, arm) => {
    const cubes = layers.flatMap(([from, to], r) => {
      const list = [];
      for (let t = from; t <= to; t++) for (let z = 0; z < DEEP; z++) if (r < layers.length - 1 || z !== arm % 2) list.push([r + 0.5, t, z]);
      return list;
    });
    const has = (x, y, z) => (cubes.some((c) => c[0] === x && c[1] === y && c[2] === z) ? 0 : 1);
    for (const [x, y, z] of cubes) spots.push([x, y, z, arm, has(x + 1, y, z), has(x, y + 1, z), has(x, y, z + 1), has(x - 1, y, z), has(x, y - 1, z), has(x, y, z - 1)]);
  });
  const box = new BoxGeometry(1, 1, 1), g = new InstancedBufferGeometry(), col = (list, size) => new InstancedBufferAttribute(new Float32Array(list), size);
  g.setAttribute('position', box.attributes.position);
  g.setAttribute('normal', box.attributes.normal);
  g.setIndex(box.index);
  g.setAttribute('spot', col(spots.flatMap((s) => s.slice(0, 4)), 4));
  g.setAttribute('bareUp', col(spots.flatMap((s) => s.slice(4, 7)), 3));
  g.setAttribute('bareDown', col(spots.flatMap((s) => s.slice(7, 10)), 3));
  spots.forEach(() => ways.push(roll(), roll(), roll(), roll()));
  g.setAttribute('way', col(ways, 4));
  g.instanceCount = spots.length;
  return g;
}
const starVertex = `
attribute vec4 spot, way;
attribute vec3 bareUp, bareDown;
uniform vec4 turn;
uniform vec3 star;
uniform vec2 size, loose;
uniform float radius, open;
varying vec3 face, sideways, upright, inside, up, down, at;
varying float out1, apart;
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 about(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1. - cos(a)); }
void main() {
  float angle = spot.w * 1.0471976 + .5235988, c = cos(angle), s = sin(angle);
  float flies = smoothstep(.35, .75, way.x) * smoothstep(2., 6., spot.x);
  float free = mix(loose.x, loose.y, way.y) * flies + open * .05 * (spot.x - 1.);
  vec3 axis = normalize(way.yzw - .5 + .001);
  vec3 local = about(position * (1. - .12 * clamp(free, 0., 1.)), axis, free * (2. + way.z * 3.));
  vec3 p = vec3(spot.x, spot.y, spot.z - .5) + local;
  p.x += free * (3. + way.w * 5.);
  p.y += free * (way.z - .5) * 6.;
  p.z += free * (way.y - .3) * 6.;
  p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
  // Where two sides of the cube point to now. The fragment shader bends the light around the edges with them.
  vec3 a = about(vec3(1., 0., 0.), axis, free * (2. + way.z * 3.)), b = about(vec3(0., 1., 0.), axis, free * (2. + way.z * 3.));
  sideways = spin(turn, vec3(a.x * c - a.y * s, a.x * s + a.y * c, a.z));
  upright = spin(turn, vec3(b.x * c - b.y * s, b.x * s + b.y * c, b.z));
  out1 = length(p) / ${LONG}.;
  p = spin(turn, p) * radius / ${LONG}.;
  p *= 1. + p.z / radius * .16;
  at = p / radius;
  inside = position; face = normal;
  apart = smoothstep(.0, .2, free);
  up = mix(bareUp, vec3(1.), apart); down = mix(bareDown, vec3(1.), apart);
  gl_Position = vec4((star.xy + p.xy) * 2. / size, -p.z / 4000., 1.);
  // A face pressed against its neighbour is never seen, so leave it out.
  if (apart == 0. && dot(max(normal, 0.), bareUp) + dot(max(-normal, 0.), bareDown) < .5) gl_Position = vec4(2., 2., 2., 1.);
}`;
const starFragment = `${bright}
uniform vec3 violet, rose, apricot, indigo;
uniform float power, flash, heat;
varying vec3 face, sideways, upright, inside, up, down, at;
varying float out1, apart;
void main() {
  // Close to a bare edge the surface turns towards the next side, so every edge is a small polished bevel.
  // On a small star the bevel grows to a pixel or two, or it would break into dashes.
  vec3 wide = clamp(fwidth(inside) * 1.25, .1, .26), from = .5 - wide * 1.3, to = .5 - wide * .3;
  vec3 turns = (smoothstep(from, to, inside) * up - smoothstep(from, to, -inside) * down) * (1. - abs(face));
  float rim = max(max(abs(turns.x), abs(turns.y)), abs(turns.z));
  vec3 inward = cross(sideways, upright), bent = face + turns * .9;
  vec3 n = normalize(sideways * bent.x + upright * bent.y + inward * bent.z);
  float core = exp(-out1 * out1 * mix(16., 8., clamp(power * 1.15, 0., 1.)));
  float lit = max(0., dot(n, normalize(vec3(-.42, .66, .62))));
  // Sides that look down are always warm, sides that look at us only on the right.
  float under = smoothstep(.45, .8, -n.y), warm = max(under, smoothstep(.1, .6, dot(n, normalize(vec3(.8, -.75, .04))) + at.x * 1.35 * (1. - .5 * out1)));
  // One narrow reflection slides over a whole arm, not one per cube.
  float slide = at.y * .8 - at.x * .55 + n.x * .9 - n.y * .5 - .12;
  float gloss = (exp(-slide * slide * 260.) * .6 + exp(-slide * slide * 18.) * .1) * smoothstep(.2, .7, n.z);
  float tipward = smoothstep(.25, 1., out1);
  vec3 cold = mix(indigo * .42, violet * .8, lit * lit) * (1.15 - .45 * tipward);
  cold = mix(cold, vec3(.24, .36, 1.) * 1.1, smoothstep(.1, .45, core));
  vec3 hot = mix(mix(rose, apricot, .88) * 1.08, mix(rose, apricot, .22) * vec3(.74, .62, .8), tipward * (1. - .55 * under));
  hot = mix(hot, apricot * vec3(1.1, .92, .7), smoothstep(.12, .5, core));
  vec3 c = mix(cold, hot, warm);
  c += mix(mix(violet, apricot, warm), vec3(1.), .45) * gloss;
  c *= .32 + .75 * power + .25 * (1. - out1);
  float white = smoothstep(.45, .82, core);
  c = mix(c, vec3(1., .975, .95) * (.55 + .55 * power), white);
  vec3 edge = mix(mix(mix(violet, rose, .3), vec3(1.), .55), mix(apricot, vec3(1.), .5), warm) * (.16 + 1.15 * lit * lit + .4 * warm) * (.45 + .7 * power);
  // Around the core the edges turn darker than the light, so the blocks stay readable.
  edge = mix(edge, mix(indigo, violet, .35), smoothstep(.3, .7, core));
  c = mix(c, edge, rim * .85 * smoothstep(.05, .18, out1));
  c = mix(c, mix(apricot, vec3(1.), .7), clamp(flash * .95 - out1 * .4, 0., .8));
  c += apricot * heat * .03;
  gl_FragColor = vec4(bright(c), 1.);
}`;

// ---- putting it together ----

const quat = (list) => new Quaternion(...list);
const poseOf = (hand) => ({ spots: hand.spots.map((p) => new Vector3(...p)), view: quat(hand.view), rest: hand.rest.map(quat), reach: hand.reach.map(quat) });
// When each finger starts and ends its move: thumb, index, middle, ring, little finger.
const STARTS = [0.12, 0.2, 0.13, 0.06, 0], ENDS = [1.1, 1.3, 1.2, 1.12, 1.05];
const share = (f, amount) => (f < 0 ? smooth(amount) : smooth(span(amount * 1.3, STARTS[f], ENDS[f])));
const q1 = new Quaternion(), q2 = new Quaternion(), v1 = new Vector3(), AXIS_Z = new Vector3(0, 0, 1);

export function mountHands(stage, el, { quality = 1, cell: chosen = 0 } = {}) {
  if (!stage) return { reach() {}, touch: async () => {}, part() {}, remove() {} };
  const u = Object.fromEntries(['violet', 'rose', 'apricot', 'indigo'].map((name) => [name, { value: color(name) }]));
  Object.assign(u, {
    star: { value: new Vector3() }, tips: { value: [new Vector3(), new Vector3()] }, size: { value: new Vector2(1, 1) }, grid: { value: new Vector2(1, 1) }, origin: { value: new Vector2() },
    bones: { value: Array.from({ length: JOINTS * 6 }, () => new Vector4()) }, posed: { value: new Vector2() }, waves: { value: [new Vector4(0, 1, 0, 0), new Vector4(0, 1, 0, 0)] },
    turn: { value: new Vector4(0, 0, 0, 1) }, loose: { value: new Vector2() }, hands: { value: null },
    hand: { value: 1 }, side: { value: 0.1 }, foot: { value: 0.001 }, cell: { value: 8 }, sharp: { value: 1 }, power: { value: 0 }, flash: { value: 0 }, heat: { value: 0 }, radius: { value: 1 }, time: { value: 0 }, open: { value: 0 }, shown: { value: 1 },
  });
  const rich = quality > 0.7, target = new WebGLRenderTarget(4, 4, { samples: rich ? 8 : 4, minFilter: LinearFilter, magFilter: LinearFilter });
  target.texture.generateMipmaps = false;
  u.hands.value = target.texture;
  const camera = new Camera(), backstage = new Scene(), front = new Scene();
  const add = (scene, geometry, material) => { const m = new Mesh(geometry, new ShaderMaterial({ uniforms: u, ...material })); m.frustumCulled = false; scene.add(m); return m; };
  const meshes = [
    add(backstage, handsGeometry(), { vertexShader: handsVertex, fragmentShader: handsFragment, side: DoubleSide }),
    add(front, starGeometry(), { vertexShader: starVertex, fragmentShader: starFragment }),
    add(front, new PlaneGeometry(1, 1), {
      vertexShader: dotsVertex, fragmentShader: dotsFragment, defines: rich ? { RICH: '' } : {}, transparent: true, depthTest: false, depthWrite: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }),
  ];
  meshes[2].renderOrder = 1;

  const hands = [handData.human, handData.machine].map(poseOf);
  const near = new Spring(calm ? 0.9 : 0, { time: 0.7 }), meet = new Spring(0, { time: 0.5 });
  const flash = new Spring(0, { time: 0.55 }), full = new Spring(0, { time: 1.1 }), swell = new Spring(0, { time: 0.9, bounce: 0.45 });
  const looseA = new Spring(0, { time: 0.9, bounce: 0.1 }), looseB = new Spring(0, { time: 1.25, bounce: 0.12 }), shown = new Spring(1, { time: 0.4 });
  const leanX = new Spring(0, { time: 0.5 }), leanY = new Spring(0, { time: 0.5 });
  const springs = [near, meet, flash, full, swell, looseA, looseB, shown, leanX, leanY], waves = [9, 9], AIM = Math.PI / 3;
  let wanted = 0, touching = false, striking = false, met = false, said = null, contact = null, clock = 0, aim = 0, turned = 0, turning = 0;

  function burst() {
    met = true; striking = false;
    full.to = 1;
    said?.(); said = null;
    if (calm) return;
    // The hands bounce off the star and come to rest on it.
    meet.to = 1; meet.speed *= -0.42; meet.tune(0.75, 0.2);
    flash.speed += 26; swell.speed += 4.5; looseA.speed += 15; looseB.speed += 11.5; turning += 1.6;
    const free = waves.findIndex((age) => age > 1.7);
    if (free >= 0) waves[free] = 0;
  }
  function strike() {
    striking = true;
    // From rest they draw back a little first. Aiming past the star keeps them fast until they hit it.
    meet.to = 1.6; meet.tune(0.44);
    meet.speed -= 1.9 * clamp(1 - Math.abs(near.speed) * 2);
  }
  // With reduced motion the hands change places while they are faded out.
  function swap() {
    const there = touching ? 1 : 0;
    shown.to = meet.value === there ? 1 : 0;
    if (shown.to || shown.value > 0.03) return;
    meet.jump(there); near.jump(touching ? 1 : 0.9);
    if (touching) burst();
  }
  function move(dt, t) {
    clock = calm ? 6 : t;
    // A lifted finger lets go of the picture softly.
    leanX.to = pointer.inside && !calm ? pointer.x : 0; leanY.to = pointer.inside && !calm ? pointer.y : 0;
    for (const s of springs) s.move(dt);
    if (calm) { swap(); turned = aim; return; }
    if (touching && !met && !striking && near.value > 0.74) strike();
    if (striking && meet.value >= 1) burst();
    waves[0] += dt; waves[1] += dt;
    if (touching) {
      // The star turns two arms towards the fingertips and is held there.
      const to = aim + Math.round((turned - aim) / AIM) * AIM;
      turning += ((to - turned) * 90 - turning * 15) * dt;
    } else turning += (0.16 + near.value * 0.1 - turning) * 3 * dt;
    turned += turning * dt;
  }

  // Work out where each joint is and hand it to the shader in screen units. Every hand is placed by its fingertip.
  const spin = Array.from({ length: JOINTS }, () => new Quaternion()), at = Array.from({ length: JOINTS }, () => new Vector3());
  function pose(which, amount, tipAt, scale, tilt, t) {
    const hand = hands[which], spots = hand.spots, b = u.bones.value, mirror = which ? -1 : 1, life = calm ? 0 : 1, seed = which * 2.7;
    for (const j of UPWARD) {
      const f = fingerOf(j), p = parents[j];
      // The pointing finger of the machine unfolds one joint after the other, from the knuckle to the tip.
      const own = which && f === 1 && j < tip ? smooth(span(amount * 1.3, (j - 6) * 0.17 + 0.04, (j - 6) * 0.17 + 0.88)) : share(f, amount);
      q1.slerpQuaternions(hand.rest[j], hand.reach[j], own);
      if (life && j !== 25) {
        const sway = f < 0 ? Math.sin(t * 0.62 + seed) * 0.022 : (Math.sin(t * (0.71 + f * 0.09) + f * 1.3 + seed) + Math.sin(t * (1.13 + f * 0.07) + f * 2.1)) * (f === 1 ? 0.012 : 0.022);
        q1.premultiply(q2.setFromAxisAngle(flex[j], sway * (which ? 0.45 : 1)));
      }
      if (p < 0) { spin[j].setFromAxisAngle(AXIS_Z, tilt).multiply(hand.view).multiply(q1); at[j].set(0, 0, 0); } else {
        spin[j].copy(spin[p]).multiply(q1);
        at[j].copy(spots[j]).sub(spots[p]).applyQuaternion(spin[p]).add(at[p]);
      }
    }
    const root = v1.copy(at[tip]).multiplyScalar(-scale), rx = tipAt.x + mirror * root.x, ry = tipAt.y + root.y, rz = root.z;
    for (let j = 0; j < JOINTS; j++) {
      const { x, y, z, w } = spin[j], s = spots[j], a = at[j], o = (which * JOINTS + j) * 3, wide = scale * mirror;
      const xx = 1 - 2 * (y * y + z * z), xy = 2 * (x * y - w * z), xz = 2 * (x * z + w * y);
      const yx = 2 * (x * y + w * z), yy = 1 - 2 * (x * x + z * z), yz = 2 * (y * z - w * x);
      const zx = 2 * (x * z - w * y), zy = 2 * (y * z + w * x), zz = 1 - 2 * (x * x + y * y);
      b[o].set(xx * wide, xy * wide, xz * wide, (a.x - xx * s.x - xy * s.y - xz * s.z) * wide + rx);
      b[o + 1].set(yx * scale, yy * scale, yz * scale, (a.y - yx * s.x - yy * s.y - yz * s.z) * scale + ry);
      b[o + 2].set(zx * scale, zy * scale, zz * scale, (a.z - zx * s.x - zy * s.y - zz * s.z) * scale + rz);
    }
  }

  const tipAt = new Vector2();
  function draw(renderer, box) {
    const { width: w, height: h } = box, sharp = renderer.getPixelRatio(), t = clock;
    const tall = smooth(span(w / h, 1.25, 0.7)), S = mix(Math.min(w * 0.275, h * 0.45), Math.min(w * 0.6, h * 0.32), tall);
    const wish = chosen || Math.max(h / 140, w / 212, clamp(S / 50, 4.4, 9)), cell = chosen || Math.max(3, Math.round(wish * sharp) / sharp);
    const cols = Math.ceil(w / cell / 2) * 2 + 2, rows = Math.ceil(h / cell / 2) * 2 + 2;
    if (target.width !== cols || target.height !== rows) target.setSize(cols, rows);

    const n = clamp(near.value, -0.05, 1.05), m = meet.value, life = calm ? 0 : 1;
    const glow = 0.12 + 0.5 * n * n + 0.08 * clamp(m) + 0.17 * full.value;
    const sx = 0, sy = h * (0.5 - mix(0.63, 0.61, tall));
    const px = leanX.value, py = leanY.value;
    const float = Math.sin(t * 0.8) * S * 0.006 * life;
    u.star.value.set(sx + px * S * 0.008, sy + float + py * S * 0.006, 0);
    const R = S * mix(0.37, 0.3, tall) * (0.5 + 0.42 * smooth(clamp(n)) + 0.1 * full.value + 0.1 * swell.value);

    const gap = mix(mix(mix(0.82, 0.36, tall), mix(0.47, 0.31, tall), n), mix(0.335, 0.25, tall), m);
    const rise = mix(mix(mix(0.24, 0.41, tall), mix(0.1, 0.26, tall), n), mix(0.045, 0.14, tall), m);
    const breath = Math.sin(t * 0.9 + 0.6) * 0.008 * life, even = mix(0.55, 1, tall);
    tipAt.set(sx + S * (gap - mix(0.1, 0.05, tall) * (1 - n) + px * 0.018), sy + S * (-rise * even + mix(0.13, 0.12, tall) * (1 - n) + breath + py * 0.014));
    // Where the arm has gone dark, counted from the fingertip in hand sizes: a little outside the picture.
    const edge = (w / 2 - tipAt.x) / S * 1.2;
    u.tips.value[0].set(tipAt.x, tipAt.y, mix(clamp(edge, 1.15, 2.3), 1.3, tall));
    const human = clamp(n * 0.94 + m * 0.06);
    aim = Math.atan2(-rise * even, gap) + mix(0.12, 0, tall) - AIM / 2;
    pose(0, human, tipAt, S, mix(0, -0.52, tall) + (1 - n) * mix(-0.2, -0.28, tall) - py * 0.012, t);
    // The arm of the star on this side leans a little lower, and the finger comes to rest on it.
    const high = mix(rise * mix(0.35, 1.05, n), mix(-0.035, 0.13, tall), clamp(m));
    tipAt.set(sx - S * (gap + mix(0.015, 0, clamp(m)) - px * 0.018), sy + S * (high - breath * 0.7 + py * 0.014));
    u.tips.value[1].set(tipAt.x, tipAt.y, clamp(edge, 1.6, 2.3));
    pose(1, human, tipAt, S * mix(1.04, 0.84, tall), mix(0, 0.64, tall) - (1 - n) * mix(0.06, 0.34, tall) + py * 0.012, t);

    u.posed.value.set(smooth(human), smooth(human));
    u.size.value.set(cols * cell, rows * cell);
    u.grid.value.set(cols, rows);
    u.hand.value = S; u.side.value = mix(0.08, 0.22, tall);
    // On a phone the arm sinks into the dark before the bottom, where the page has its icons.
    u.foot.value = 0.001 + 0.24 * tall * span(w, 700, 480); u.cell.value = cell; u.sharp.value = sharp; u.radius.value = R; u.time.value = t;
    u.power.value = glow; u.flash.value = Math.max(0, flash.value); u.heat.value = full.value;
    u.open.value = (1 - smooth(clamp(n * 1.15))) * 0.9;
    u.loose.value.set(Math.max(0, looseA.value - 0.015), Math.max(0, looseB.value - 0.015));
    u.shown.value = clamp(shown.value);
    for (let i = 0; i < 2; i++) { const age = waves[i]; u.waves.value[i].set(S * (0.12 + 2.5 * (1 - Math.exp(-age * 1.35))), S * (0.1 + age * 0.16), smooth(clamp(age * 14)) * (1 - smooth(clamp((age - 0.35) / 1.3))), 0); }
    q1.setFromAxisAngle(AXIS_Z, turned);
    q2.set(-0.24 + Math.sin(t * 0.47) * 0.07 * life, 0.24 + Math.sin(t * 0.36 + 1) * 0.04 * life, 0.02, 0.94).normalize().multiply(q1);
    u.turn.value.set(q2.x, q2.y, q2.z, q2.w);

    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(backstage, camera);
    renderer.setRenderTarget(before);
    u.size.value.set(w, h);
    renderer.getCurrentViewport(viewport);
    u.origin.value.set(viewport.x, viewport.y);
    renderer.render(front, camera);
  }
  const viewport = new Vector4(), leave = stage.add({
    el, move, draw,
    state: () => springs.map((s) => s.value.toFixed(3)).join(),
    warm: (make) => Promise.all([make(backstage, camera), make(front, camera)]),
  });

  return {
    reach(v) { wanted = clamp(v); if (!touching && !calm) near.to = wanted; },
    // Resolves when the fingertips meet the star. If the hands are still apart they reach out first.
    touch() {
      if (touching) return contact;
      touching = true;
      if (!calm) { near.to = 1; near.tune(0.7 + 0.35 * clamp(1 - near.value)); }
      return contact = new Promise((done) => { said = done; });
    },
    part() {
      touching = striking = met = false;
      full.to = 0;
      if (!calm) { meet.to = 0; meet.tune(0.7); near.to = wanted; near.tune(0.7 + 0.35 * clamp(near.value - wanted)); }
      said?.(); said = null;
    },
    remove() {
      leave();
      said?.(); said = null;
      for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); }
      target.dispose();
    },
  };
}

// ---- small icons made of dots ----

const ICONS = {
  server: ['.###########.', '#...........#', '#.#.#...###.#', '#...........#', '.###########.', '.............', '.###########.', '#...........#', '#.#.#...###.#', '#...........#', '.###########.'],
  computer: ['.###########.', '#...........#', '#...........#', '#...........#', '#...........#', '#...........#', '#...........#', '.###########.', '.....#.#.....', '.....#.#.....', '...#######...'],
  phone: ['..#######..', '.#.......#.', '.#..###..#.', '.#.......#.', '.#.......#.', '.#.......#.', '.#.......#.', '.#.......#.', '.#.......#.', '.#.......#.', '.#...#...#.', '.#.......#.', '..#######..'],
  key: ['...####......', '..#....#.....', '.#..##..#....', '.#..##..#....', '..#....#.....', '...####......', '.....#.......', '.....#.......', '.....###.....', '.....#.......', '.....####....', '.....#.......', '.....#.......'],
  lock: ['....###....', '...#...#...', '..#.....#..', '..#.....#..', '..#.....#..', '.#########.', '.#.......#.', '.#...#...#.', '.#...#...#.', '.#...#...#.', '.#.......#.', '.#########.'],
  tick: ['...........##', '..........###', '.........###.', '........###..', '.......###...', '##....###....', '###..###.....', '.######......', '..####.......', '...##........'],
};
// A tick is written in one stroke: down to the corner, then up, a little faster on the long side.
function stroke(x, y) {
  const down = (x - 1 + (y - 6)) * Math.SQRT1_2, up = (x - 4 - (y - 9)) * Math.SQRT1_2;
  const onLong = Math.abs((x - 4) + (y - 9)) < Math.abs((x - 1) - (y - 6)) && x > 3.4;
  return 0.03 + (onLong ? 0.15 + Math.max(0, up) * 0.026 : clamp(down, 0, 4.3) * 0.035);
}
export function dotIcon(name, { size = 48 } = {}) {
  const rows = ICONS[name], holder = document.createElement('span'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
  holder.className = `bk-dot-icon bk-dot-icon-${name}`;
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = `display:inline-block;width:${size}px;height:${size}px;line-height:0`;
  canvas.style.cssText = 'width:100%;height:100%;display:block';
  holder.append(canvas);
  const wide = rows[0].length, high = rows.length, left = (14 - wide) / 2, top = (14 - high) / 2;
  const dots = rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [{ x: x + left + 0.5, y: y + top + 0.5 }] : [])));
  dots.forEach((d) => { d.due = name === 'tick' ? stroke(d.x - left, d.y - top) : (d.x + d.y * 1.6) * 0.021; });
  const lands = name === 'tick' ? Math.max(...dots.map((d) => d.due)) : 9;
  const white = rgb(colors.text), warm = rgb(colors.apricot), cool = rgb(colors.violet);
  // shown is the time since the drawing began, leaving the time since the old drawing was told to go.
  let shown = calm ? 9 : -1, leaving = -1, ripples = [], last = null, stop = null;
  function paint() {
    const sharp = Math.min(3, devicePixelRatio || 1), px = Math.round((canvas.clientWidth || size) * sharp);
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const s = px / 14, stay = leaving < 0 ? 1 : 1 - smooth(clamp(leaving / 0.16)), swell = Math.max(0, shown - lands - 0.04);
    const landed = swell * 22 * Math.exp(1 - swell * 11);
    pen.clearRect(0, 0, px, px);
    for (const d of dots) {
      const t = shown - d.due;
      if (t <= 0) continue;
      const grow = t > 0.6 ? 1 : 1 - Math.exp(-t * 11) * Math.cos(t * 15), fresh = Math.exp(-t * 5);
      let wave = landed * 0.4;
      // Each ring swells up from nothing under the pointer.
      for (const r of ripples) wave += Math.exp(-(((Math.hypot(d.x - r.x, d.y - r.y) - r.age * 15) / 2.1) ** 2)) * smooth(clamp(r.age / 0.12)) * clamp(1.4 - r.age * 1.2);
      wave = Math.min(1.2, wave);
      const heat = clamp(fresh + wave), tint = warm.map((v, i) => mix(mix(v, cool[i], clamp(d.x / 14)), 1, 0.25));
      pen.fillStyle = `rgba(${white.map((v, i) => Math.round(mix(v, tint[i], heat * 0.75) * 255)).join()},${0.5 + 0.5 * heat})`;
      pen.beginPath();
      pen.arc(d.x * s, (d.y - wave * 0.16) * s, Math.max(0, s * (0.3 + 0.13 * wave) * grow * stay), 0, 7);
      pen.fill();
    }
  }
  function run() {
    if (stop) return;
    last = null;
    stop = onDraw((t) => {
      const dt = last === null ? 0 : t - last;
      last = t;
      if (leaving >= 0) { leaving += dt; if (leaving >= 0.16) { leaving = -1; shown = 0; } } else shown += dt;
      for (const r of ripples) r.age += dt;
      ripples = ripples.filter((r) => r.age < 1.2);
      paint();
      if (leaving < 0 && shown > 2 && !ripples.length) { stop(); stop = null; }
    });
  }
  holder.play = () => {
    if (calm || leaving >= 0) return;
    if (shown > 0) leaving = 0; else shown = 0;
    run();
  };
  holder.addEventListener('pointerenter', (e) => {
    if (calm || ripples.some((r) => r.age < 0.25)) return;
    const b = holder.getBoundingClientRect();
    ripples.push({ x: ((e.clientX - b.left) / b.width) * 14, y: ((e.clientY - b.top) / b.height) * 14, age: 0 });
    run();
  });
  // Stands there finished at once, for a visitor who comes from below.
  holder.stand = () => { watch.disconnect(); if (shown < 0) { shown = 9; paint(); } };
  const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); if (calm) paint(); else holder.play(); } });
  watch.observe(holder);
  return holder;
}
