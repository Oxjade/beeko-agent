// Makes look/hand-data.js: a human hand and a mechanical hand on the same bones, each with a resting and a reaching pose.
// node scripts/make-hands.mjs path/to/generic-hand/right.glb
// The model is "generic-hand" from @webxr-input-profiles/assets 1.0.20, MIT licence, Copyright (c) 2019 Amazon.
import { readFileSync, writeFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 1. Read the model. Our space: fingers point to -x, the back of the hand is up, the thumb is towards the viewer,
// the wrist is at 0 and the index finger ends one unit away.
const file = readFileSync(process.argv[2]), jsonSize = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonSize)), bin = file.subarray(28 + jsonSize);
const read = (i) => {
  const a = gltf.accessors[i], start = (gltf.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type], Type = { 5121: Uint8Array, 5123: Uint16Array, 5126: Float32Array }[a.componentType];
  return new Type(new Uint8Array(bin.subarray(start, start + a.count * size * Type.BYTES_PER_ELEMENT)).buffer);
};
const turn = (v) => V(v.y, v.x, -v.z);
const part = gltf.meshes[0].primitives[0], raw = read(part.attributes.POSITION), binds = read(gltf.skins[0].inverseBindMatrices);
const rawJoints = read(part.attributes.JOINTS_0), rawWeights = read(part.attributes.WEIGHTS_0), rawIndex = read(part.indices);

const ARM = 25, WRIST = 0;
const fingers = { thumb: [1, 2, 3, 4], index: [5, 6, 7, 8, 9], middle: [10, 11, 12, 13, 14], ring: [15, 16, 17, 18, 19], pinky: [20, 21, 22, 23, 24] };
const parents = Array(26).fill(WRIST);
parents[ARM] = -1; parents[WRIST] = ARM;
for (const list of Object.values(fingers)) list.forEach((j, i) => { if (i) parents[j] = list[i - 1]; });
const spots = [], flex = [];
for (let i = 0; i < 25; i++) {
  const m = new Matrix4().fromArray(binds, i * 16).invert(), q = new Quaternion(...gltf.nodes[i].rotation);
  spots[i] = turn(V().setFromMatrixPosition(m));
  flex[i] = turn(V(-1, 0, 0).applyQuaternion(q)).normalize();
}
const origin = spots[WRIST].clone(), unit = 1 / origin.distanceTo(spots[9]);
const place = (v) => v.sub(origin).multiplyScalar(unit);
spots.forEach(place);
spots[ARM] = V(); flex[ARM] = V(0, 0, 1);

// 2. The human skin: join doubled points, cut the stump and grow a forearm from the cut.
const known = new Map(), points = [], skin = [], same = [];
for (let i = 0; i < raw.length / 3; i++) {
  const p = place(turn(V(raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]))), key = p.toArray().map((n) => Math.round(n * 1e4)).join();
  if (!known.has(key)) {
    known.set(key, points.length);
    points.push(p);
    skin.push([0, 1, 2, 3].map((k) => [rawJoints[i * 4 + k], rawWeights[i * 4 + k]]).filter((w) => w[1] > 0.01));
  }
  same.push(known.get(key));
}
const CUT = 0.045;
let faces = [];
for (let i = 0; i < rawIndex.length; i += 3) {
  const f = [0, 1, 2].map((k) => same[rawIndex[i + k]]);
  if (new Set(f).size === 3 && !f.every((k) => points[k].x > CUT)) faces.push(f);
}
const edges = new Set(faces.flatMap(([a, b, c]) => [`${a},${b}`, `${b},${c}`, `${c},${a}`])), next = new Map();
for (const e of edges) { const [a, b] = e.split(',').map(Number); if (!edges.has(`${b},${a}`)) next.set(b, a); }
let loop = [];
for (let at = next.keys().next().value; !loop.includes(at); at = next.get(at)) loop.push(at);
if (loop.length !== next.size) throw new Error(`the cut is not one ring: ${loop.length} of ${next.size}`);
const middle = loop.reduce((s, i) => s.add(points[i]), V()).divideScalar(loop.length);
const ROUND = 20, ARM_LENGTH = 2.3, arms = [0.06, 0.16, 0.32, 0.55, 0.85, 1.25, 1.75, ARM_LENGTH];
// The arm is a soft oval that turns from flat at the wrist to round near the elbow.
const armAt = (s) => ({ high: lerp(0.122, 0.21, ease(0, 1.3, s)), wide: lerp(0.165, 0.235, ease(0, 1.3, s)), drop: lerp(0, -0.05, ease(0, 1.4, s)) });
const angleOf = (i) => Math.atan2(points[i].y - middle.y, points[i].z - middle.z);
let ring = [];
arms.forEach((s, r) => {
  const { high, wide, drop } = armAt(s), made = [];
  for (let k = 0; k < ROUND; k++) {
    const a = (k / ROUND) * Math.PI * 2;
    made.push(points.push(V(middle.x + s, middle.y + drop + Math.sin(a) * high, middle.z * (1 - ease(0, 1, s)) + Math.cos(a) * wide)) - 1);
    skin.push([[ARM, ease(-0.02, 0.2, s)], [WRIST, 1 - ease(-0.02, 0.2, s)]]);
  }
  if (r) for (let k = 0; k < ROUND; k++) { const l = (k + 1) % ROUND; faces.push([ring[k], made[k], made[l]], [ring[k], made[l], ring[l]]); }
  ring = made;
  if (!r) {
    // Zip the uneven cut to the first even ring by walking around both.
    const cut = loop.map((i) => [i, (angleOf(i) + Math.PI * 2) % (Math.PI * 2)]).sort((a, b) => a[1] - b[1]);
    let i = 0, k = 0;
    while (i < cut.length || k < ROUND) {
      const a = cut[i % cut.length], nextCut = i < cut.length ? (cut[(i + 1) % cut.length][1] + (i + 1 >= cut.length ? Math.PI * 2 : 0)) : 1e9;
      const nextRing = k < ROUND ? ((k + 1) / ROUND) * Math.PI * 2 : 1e9;
      if (nextCut < nextRing) { faces.push([a[0], made[k % ROUND], cut[(i + 1) % cut.length][0]]); i++; } else { faces.push([a[0], made[k % ROUND], made[(k + 1) % ROUND]]); k++; }
    }
  }
});
// Points near the wrist follow the arm a little, so the wrist bends like skin and not like a hinge.
points.forEach((p, i) => {
  if (i >= known.size) return;
  const pull = ease(-0.12, 0.06, p.x) * 0.5;
  if (pull > 0.01) skin[i] = [...skin[i].map(([j, w]) => [j, w * (1 - pull)]), [ARM, pull]];
});
const used = [...new Set(faces.flat())].sort((a, b) => a - b), order = new Map(used.map((v, i) => [v, i]));
const human = {
  points: used.map((i) => points[i]), faces: faces.map((f) => f.map((i) => order.get(i))),
  skin: used.map((i) => { const s = skin[i].sort((a, b) => b[1] - a[1]).slice(0, 3), sum = s.reduce((n, w) => n + w[1], 0); return s.map(([j, w]) => [j, w / sum]); }),
};

// 3. The mechanical hand: shaped shells with gaps between them, and dark discs in the joints.
const machine = { points: [], faces: [], skin: [], rings: [] };
const SIDES = 10;
// Same joints as the human hand, but with longer finger ends, so the pointing finger is drawn as three slim segments.
const LONGER = { thumb: [1, 1, 1, 1.45], index: [1, 1, 1.06, 1.36, 2.35], middle: [1, 1, 1, 1.1, 1.9], ring: [1, 1, 1, 1.1, 1.9], pinky: [1, 1, 1, 1.1, 1.8] };
const frame = spots.map((p) => p.clone());
for (const [name, list] of Object.entries(fingers)) list.forEach((j, i) => { if (i) frame[j].subVectors(spots[j], spots[list[i - 1]]).multiplyScalar(LONGER[name][i]).add(frame[list[i - 1]]); });
// Each ring is { at, high, wide }: a rounded box across the line from a to b. "at" runs along that line.
function shell(joint, a, b, up, rings, { tone = 0, square = 2.6, sides = SIDES } = {}) {
  const along = b.clone().sub(a), side = along.clone().cross(up).normalize(), top = side.clone().cross(along).normalize(), base = machine.points.length;
  for (const r of rings) for (let k = 0; k < sides; k++) {
    const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), p = 2 / square;
    const y = Math.sign(s) * Math.abs(s) ** p * r.high + (r.lift ?? 0), z = Math.sign(c) * Math.abs(c) ** p * r.wide + (r.slide ?? 0);
    machine.points.push(a.clone().addScaledVector(along, r.at).addScaledVector(top, y).addScaledVector(side, z));
    machine.skin.push([[joint, 1]]);
  }
  for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < sides; k++) {
    const l = (k + 1) % sides, i = base + r * sides, j = i + sides;
    machine.faces.push([i + k, j + l, i + l], [i + k, j + k, j + l]);
  }
  machine.rings.push([rings.length, sides, joint, tone]);
}
// A closed form: narrow bevels at both ends and a chosen thickness in between. A nose ends in a round tip instead.
const closed = (from, to, sizes, { nose = false } = {}) => {
  const list = [], n = sizes.length - 1, length = to - from, bevel = length * 0.05, f = sizes[0], l = sizes[n];
  const put = (size, at, much) => list.push({ ...size, at, high: Math.max(0.0005, size.high * much), wide: Math.max(0.0005, size.wide * much) });
  put(f, from, 0); put(f, from, 0.93);
  sizes.forEach((size, i) => put(size, lerp(from + bevel, to - (nose ? length * 0.24 : bevel), i / n), 1));
  if (nose) { put(l, to - length * 0.12, 0.87); put(l, to - length * 0.035, 0.58); } else put(l, to, 0.93);
  put(l, to, 0);
  return list;
};
const UP = V(0, 1, 0);
const disc = (joint, at, axis, radius, half) => {
  const a = at.clone().addScaledVector(axis, -half), b = at.clone().addScaledVector(axis, half), up = Math.abs(axis.y) > 0.8 ? V(1, 0, 0) : UP;
  shell(joint, a, b, up, [{ at: 0, high: 0.001, wide: 0.001 }, { at: 0, high: radius, wide: radius }, { at: 1, high: radius, wide: radius }, { at: 1, high: 0.001, wide: 0.001 }], { tone: 1, square: 2, sides: 8 });
};
const thick = { index: 0.058, middle: 0.056, ring: 0.054, pinky: 0.047 };
// GAP is half the space at every joint: together about one dot, a dark line and not a hole.
const GAP = 0.013;
for (const [name, list] of Object.entries(fingers)) {
  const isThumb = name === 'thumb', first = isThumb ? 0 : 1, size = isThumb ? 0.07 : thick[name];
  for (let i = first; i < list.length - 1; i++) {
    const joint = list[i], a = frame[joint], b = frame[list[i + 1]], last = i === list.length - 2, up = flex[joint].clone().cross(b.clone().sub(a)).normalize();
    if (up.y < 0) up.negate();
    const h = size * (1 - (i - first) * 0.1), gap = GAP / a.distanceTo(b);
    if (isThumb && i === 0) {
      shell(joint, a, b, up, closed(-0.06, 1 - gap, [{ high: 0.058, wide: 0.07 }, { high: 0.088, wide: 0.098 }, { high: 0.086, wide: 0.092 }, { high: 0.07, wide: 0.074 }]), { square: 2.3 });
    } else {
      const end = last ? 1.04 : 1 - gap, tip = last ? 0.76 : 0.94;
      shell(joint, a, b, up, closed(gap, end, [{ high: h * 1.04, wide: h * 1.04 }, { high: h, wide: h }, { high: h * tip, wide: h * tip }], { nose: last }));
    }
    if (!isThumb || i) disc(joint, a, flex[joint], h * 0.76, h * 0.62);
  }
}
const knuckles = [6, 11, 16, 21].map((j) => frame[j]);
const palmEnd = knuckles[0].clone().lerp(knuckles[3], 0.45), palmStart = V(0.02, 0.01, 0);
// The back plate, then the palm under it, with a dark seam between them.
shell(WRIST, palmStart, palmEnd, UP, closed(0.02, 0.98, [
  { high: 0.075, wide: 0.15, lift: 0.05 }, { high: 0.088, wide: 0.19, lift: 0.055 }, { high: 0.084, wide: 0.215, lift: 0.042 }, { high: 0.066, wide: 0.215, lift: 0.03 }, { high: 0.052, wide: 0.205, lift: 0.022 }]), { square: 3, sides: 18 });
shell(WRIST, palmStart, palmEnd, UP, closed(0.1, 0.88, [
  { high: 0.04, wide: 0.13, lift: -0.085 }, { high: 0.05, wide: 0.17, lift: -0.085 }, { high: 0.046, wide: 0.19, lift: -0.075 }, { high: 0.036, wide: 0.19, lift: -0.062 }]), { square: 3, sides: 14 });
shell(WRIST, palmStart, palmEnd, UP, closed(0.0, 0.93, [{ high: 0.05, wide: 0.12, lift: -0.03 }, { high: 0.05, wide: 0.16, lift: -0.025 }, { high: 0.04, wide: 0.17, lift: -0.02 }]), { tone: 1, square: 2.6, sides: 10 });
const elbow = V(ARM_LENGTH, -0.04, 0), along = (x) => x / ARM_LENGTH;
shell(ARM, V(), elbow, UP, closed(along(-0.045), along(0.12), [{ high: 0.092, wide: 0.12 }, { high: 0.096, wide: 0.126 }]), { tone: 1, square: 2.2, sides: 12 });
shell(ARM, V(), elbow, UP, closed(along(0.045), along(0.115), [{ high: 0.115, wide: 0.15 }, { high: 0.118, wide: 0.152 }]), { square: 2.4, sides: 14 });
shell(ARM, V(), elbow, UP, closed(along(0.15), along(0.86), [{ high: 0.125, wide: 0.155 }, { high: 0.15, wide: 0.18 }, { high: 0.17, wide: 0.2 }, { high: 0.165, wide: 0.195 }]), { square: 2.7, sides: 14 });
shell(ARM, V(), elbow, UP, closed(along(0.8), along(0.98), [{ high: 0.13, wide: 0.15 }, { high: 0.13, wide: 0.15 }]), { tone: 1, square: 2.2, sides: 10 });
shell(ARM, V(), elbow, UP, closed(along(0.92), 1, [{ high: 0.18, wide: 0.21 }, { high: 0.2, wide: 0.23 }, { high: 0.2, wide: 0.23 }]), { square: 2.7, sides: 14 });

// 4. Poses, in degrees. Each finger: [spread, knuckle, middle joint, last joint]. Plus means bending towards the palm.
// The thumb: [across, under the palm, base, middle, last]. wrist: [bend, sideways]. view: how the whole hand is held, x then y then z.
const poses = {
  human: {
    view: [-16, -12, -30],
    rest: { wrist: [18, 0], thumb: [2, 34, 2, 12, 16], index: [2, 16, 28, 18], middle: [0, 36, 36, 20], ring: [-3, 48, 38, 24], pinky: [-6, 58, 38, 22] },
    reach: { wrist: [-4, 0], thumb: [-6, 40, -4, 6, 10], index: [2, 12, 10, 6], middle: [0, 40, 36, 22], ring: [0, 48, 42, 26], pinky: [0, 50, 42, 26] },
  },
  machine: {
    view: [8, 6, 12],
    rest: { wrist: [10, 0], thumb: [20, 58, -4, 8, 18], index: [2, 14, 38, 30], middle: [6, 48, 30, 14], ring: [0, 62, 36, 22], pinky: [-4, 70, 34, 24] },
    reach: { wrist: [0, 0], thumb: [16, 56, -10, 6, 18], index: [2, -4, 3, 4], middle: [6, 38, 34, 12], ring: [0, 52, 40, 30], pinky: [-4, 58, 40, 26] },
  },
};
const about = (axis, degrees) => new Quaternion().setFromAxisAngle(axis, degrees * Math.PI / 180);
function jointsOf(pose) {
  const turns = Array.from({ length: 26 }, () => new Quaternion());
  turns[WRIST] = about(flex[WRIST], pose.wrist[0]).multiply(about(UP, pose.wrist[1]));
  for (const [name, list] of Object.entries(fingers)) {
    const isThumb = name === 'thumb', [spread, ...bends] = pose[name], under = isThumb ? bends.shift() : 0;
    bends.forEach((b, i) => { const j = list[isThumb ? i : i + 1]; turns[j] = about(flex[j], b); if (!i) turns[j].premultiply(about(UP, spread)).premultiply(about(V(1, 0, 0), under)); });
  }
  return turns;
}
const viewOf = ([x, y, z]) => about(V(0, 0, 1), z).multiply(about(V(0, 1, 0), y)).multiply(about(V(1, 0, 0), x));
// Where every joint is once the pose is applied from the arm outwards.
function stand(turns, view, spots) {
  const spin = [], at = [];
  const visit = (j) => {
    if (spin[j]) return;
    const p = parents[j];
    if (p < 0) { spin[j] = view.clone().multiply(turns[j]); at[j] = V(); return; }
    visit(p);
    spin[j] = spin[p].clone().multiply(turns[j]);
    at[j] = spots[j].clone().sub(spots[p]).applyQuaternion(spin[p]).add(at[p]);
  };
  spots.forEach((_, j) => visit(j));
  return { spin, at };
}

// 5. Soft shadows, worked out once per pose: how much of a wide light above and in front reaches every point.
const normalsOf = (points, faces) => {
  const n = points.map(() => V()), e = V(), f = V();
  for (const [a, b, c] of faces) { e.subVectors(points[b], points[a]).cross(f.subVectors(points[c], points[a])); n[a].add(e); n[b].add(e); n[c].add(e); }
  return n.map((v) => v.normalize());
};
function shadows(mesh, turns, view, spots, web) {
  const { spin, at } = stand(turns, view, spots);
  const posed = mesh.points.map((p, i) => mesh.skin[i].reduce((s, [j, w]) => s.addScaledVector(p.clone().sub(spots[j]).applyQuaternion(spin[j]).add(at[j]), w), V()));
  const normals = normalsOf(posed, mesh.faces), light = V(-0.25, 0.8, 0.55).normalize();
  const tris = mesh.faces.map(([a, b, c]) => {
    const p = posed[a], u = posed[b].clone().sub(p), v = posed[c].clone().sub(p), mid = posed[a].clone().add(posed[b]).add(posed[c]).divideScalar(3);
    return { p, u, v, mid, r: Math.max(mid.distanceTo(posed[a]), mid.distanceTo(posed[b]), mid.distanceTo(posed[c])) };
  });
  const rays = Array.from({ length: 90 }, (_, i) => { const y = 1 - ((i + 0.5) / 90) * 2, a = i * 2.399963, r = Math.sqrt(1 - y * y); return V(Math.cos(a) * r, y, Math.sin(a) * r); });
  const h = V(), q = V(), s = V(), REACH = 0.75;
  const hit = (from, dir) => tris.some((t) => {
    s.subVectors(t.mid, from); const d = s.dot(dir);
    if (d < -t.r || d > REACH + t.r || s.lengthSq() - d * d > t.r * t.r) return false;
    h.crossVectors(dir, t.v); const det = t.u.dot(h);
    if (Math.abs(det) < 1e-9) return false;
    s.subVectors(from, t.p); const u = s.dot(h) / det;
    if (u < 0 || u > 1) return false;
    q.crossVectors(s, t.u); const v = dir.dot(q) / det;
    if (v < 0 || u + v > 1) return false;
    const far = t.v.dot(q) / det;
    return far > 0.004 && far < REACH;
  });
  const got = posed.map((p, i) => {
    const from = p.clone().addScaledVector(normals[i], 0.006);
    let open = 0, all = 0;
    for (const dir of rays) {
      const facing = normals[i].dot(dir);
      if (facing <= 0.02) continue;
      const bright = facing * (0.35 + 2.4 * Math.max(0, dir.dot(light)) ** 2);
      all += bright; if (!hit(from, dir)) open += bright;
    }
    return all ? open / all : 0;
  });
  // The fold between thumb and index finger turns away softly, so its shadow is spread out and deepens towards the edge.
  if (!web) return got;
  const near = mesh.points.map((p) => 1 - ease(0.04, 0.2, p.distanceTo(web))), beside = mesh.points.map(() => new Set());
  for (const [a, b, c] of mesh.faces) { beside[a].add(b).add(c); beside[b].add(a).add(c); beside[c].add(a).add(b); }
  let soft = got;
  for (let pass = 0; pass < 3; pass++) soft = soft.map((v, i) => { const list = [...beside[i]]; return lerp(v, (v + list.reduce((sum, k) => sum + soft[k], 0)) / (list.length + 1), near[i]); });
  return soft.map((v, i) => v * (1 - 0.3 * near[i] ** 1.5));
}

// 6. Pack. Points as 16 bit numbers, directions folded into two bytes, everything as one text.
const SCALE = 13000;
const fold = (v) => { const s = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z) || 1; let x = v.x / s, y = v.y / s; if (v.z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]; return [x, y].map((n) => Math.round(n * 127)); };
const short = (list) => Buffer.from(new Int16Array(list).buffer), bytes = (list) => Buffer.from(Uint8Array.from(list, (n) => n & 255));
const round = (n) => Math.round(n * 1e4) / 1e4;
const out = {};
for (const [name, mesh] of Object.entries({ human, machine })) {
  const { view, rest, reach } = poses[name], look = viewOf(view), turns = [rest, reach].map(jointsOf);
  const shade = turns.map((t) => shadows(mesh, t, look, ...(name === 'human' ? [spots, spots[2].clone().lerp(spots[6], 0.5)] : [frame])));
  const n = mesh.points.length, isSkin = name === 'human';
  const chunks = [short(mesh.points.flatMap((p) => p.toArray().map((x) => Math.round(x * SCALE)))), bytes(normalsOf(mesh.points, mesh.faces).flatMap(fold)), bytes(mesh.points.flatMap((_, i) => shade.map((s) => Math.round(s[i] * 255))))];
  // Three byte lists end on an odd count sometimes, so the 16 bit corner list goes before them.
  if (isSkin) chunks.push(short(mesh.faces.flat()), bytes(mesh.skin.flatMap((s) => [0, 1, 2].map((k) => s[k]?.[0] ?? 0))), bytes(mesh.skin.flatMap((s) => [0, 1, 2].map((k) => Math.round((s[k]?.[1] ?? 0) * 255)))));
  out[name] = { spots: (isSkin ? spots : frame).map((p) => p.toArray().map(round)), count: n, ...(isSkin ? { faces: mesh.faces.length } : { rings: mesh.rings }), view: look.toArray().map(round), rest: turns[0].map((q) => q.toArray().map(round)), reach: turns[1].map((q) => q.toArray().map(round)), pack: Buffer.concat(chunks).toString('base64') };
  console.log(name, n, 'points', mesh.faces.length, 'faces');
}
const text = `// Made by scripts/make-hands.mjs. Do not edit.
// The human hand comes from "generic-hand" in @webxr-input-profiles/assets 1.0.20, MIT licence, Copyright (c) 2019 Amazon
// (https://github.com/immersive-web/webxr-input-profiles). The forearm, the poses and the mechanical hand are ours.
export const handData = ${JSON.stringify({ scale: SCALE, tip: 9, parents, flex: flex.map((p) => p.toArray().map(round)), ...out })};
`;
writeFileSync(new URL('../look/hand-data.js', import.meta.url), text);
console.log(Math.round(text.length / 1024), 'KB');
