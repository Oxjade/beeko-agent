// Small things made of glossy blocks, in the light of look/blocks.js. They stand between the words and scroll with them,
// so each has a canvas of its own. All are drawn by the page's one WebGL renderer and copied over in the same frame.
import { BoxGeometry, BufferAttribute, CustomBlending, Euler, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Vector3 } from 'three';
import { after, calm, clamp, mix, Spring } from '../../look/motion.js';
import { blend, light } from '../../look/shapes.js';
import { softPointer } from '../../look/stage.js';

const SIZE = 16;

const vertex = /* glsl */`
  attribute vec4 spot, size, turn, paint;
  uniform float uGrow, uFlip, uFine, uLift, uHigh;
  varying vec3 vNormal, vView, vColor, vGlow; varying float vOpen, vDeep;
  vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  float chance(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  void main() {
    // Every block flies in, turning, and settles in its place. spot.w says when. Large plates do not fly: they grow behind
    // the blocks that have landed.
    float plate = step(2.2, max(size.x, max(size.y, size.z)));
    float seed = chance(spot.x * 3.1 + spot.y * 7.7 + spot.z * 1.3), x = clamp(uGrow * 1.75 - spot.w * .75, 0., 1.), e = 1. - pow(1. - x, 3.), away = (1. - e) * (1. - plate);
    float angle = away * (2. + 4. * seed); vec4 tumble = vec4(normalize(vec3(seed - .5, .7, fract(seed * 7.) - .5)) * sin(angle), cos(angle));
    vec3 h = size.xyz * mix(smoothstep(0., .45, x), smoothstep(.62, .98, x), plate), a = abs(position), s = sign(position);
    float r = size.w * min(h.x, min(h.y, h.z));
    vec3 n = normalize(s * tan(clamp((a - uFine) / (1. - uFine), 0., 1.) * .7854)), l = s * (h - r) + n * r;
    n = spin(turn, spin(tumble, n)); l = spin(turn, spin(tumble, l));
    vec3 out1 = spin(turn, vec3(0., 0., 1.)), p = spot.xyz + l + away * vec3((seed - .5) * 14., min(5. + 9. * seed, (.25 + .75 * fract(seed * 5.)) * max(0., uHigh - spot.y)), (fract(seed * 13.) - .5) * 12.);
    p.y += uLift; vDeep = p.y; p.y *= uFlip;
    vec4 at = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * at;
    vNormal = normalMatrix * n; vView = -at.xyz;
    // Sides that face a neighbour are darker, and the ones that turn away from us catch the light behind.
    float edge = pow(1. - clamp(abs(dot(normalize(normalMatrix * out1), normalize(vView))), 0., 1.), 2.2);
    vOpen = mix(1., mix(.22, 1., smoothstep(-.35, .8, dot(n, out1))), e);
    vColor = paint.rgb; vGlow = paint.rgb * paint.w * 2.2 + vec3(.26, .05, 1.) * edge * .16;
  }
`;
const fragment = /* glsl */`
  uniform vec3 uKey, uFill, uRim; uniform vec4 uPane; uniform float uFlip;
  varying vec3 vNormal, vView, vColor, vGlow; varying float vOpen, vDeep;
  void main() {
    vec3 n = normalize(vNormal), v = normalize(vView), k = normalize(vec3(-.5, .74, .58)), h = normalize(k + v), r = reflect(-v, n);
    float nv = max(dot(n, v), 0.), nh = max(dot(n, h), 0.), soft = max((dot(n, k) + .28) / 1.28, 0.), back = max(dot(n, normalize(vec3(.82, .22, -.4))), 0.);
    float pane = smoothstep(.42, .6, r.y) * (1. - smoothstep(.35, .75, abs(r.x + .15))) * (1. - smoothstep(.85, .98, r.y));
    vec3 c = vColor * (uKey * soft * soft * 1.75 + uFill * (.55 + .45 * n.y) * .5 + .05);
    c += uKey * (pow(nh, 70.) * .95 + pow(nh, 9.) * .07 + pane * .16) * (.2 + dot(vColor, vec3(.26)));
    c += uRim * (pow(1. - nv, 3.) * .5 + back * back * 1.5) * (.2 + vColor);
    c = c * vOpen + vGlow;
    float top = max(c.r, max(c.g, c.b)) + 1e-4;
    c = pow(mix(c * (1. - exp(-top * 1.45)) / top, 1. - exp(-c * 1.45), .3), vec3(.4545));
    // Below the floor lies what a black, polished floor gives back.
    if (uFlip < 0.) { vec2 rim = min(gl_FragCoord.xy, uPane.xy - gl_FragCoord.xy) / uPane.zw; c *= .4 * exp(-max(vDeep, 0.) * .3) * smoothstep(0., 1., rim.x) * smoothstep(0., .8, rim.y); gl_FragColor = vec4(c, max(c.r, max(c.g, c.b))); }
    else gl_FragColor = vec4(c, 1.);
  }
`;
// Light in the air behind a thing and light lying on the floor.
const airVertex = /* glsl */`
  attribute vec4 spot, tint; varying vec2 vUv; varying vec4 vTint;
  void main() {
    vUv = position.xy; vTint = tint;
    vec4 at = modelViewMatrix * vec4(spot.xyz + (spot.w < 0. ? vec3(position.x, 0., -position.y * .62) * -spot.w : vec3(0.)), 1.);
    if (spot.w > 0.) { at.xy += position.xy * spot.w; at.xyz *= 1.3; }
    gl_Position = projectionMatrix * at;
  }
`;
const airFragment = /* glsl */`
  uniform float uGrow; uniform vec4 uPane; varying vec2 vUv; varying vec4 vTint;
  void main() {
    float d = min(1., dot(vUv, vUv)), a = (1. - d) * (1. - d) * exp(-d * 1.6) * vTint.a * smoothstep(.1, 1., uGrow);
    vec3 c = vTint.rgb * a + (fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5) - .5) * .006 * min(1., a * 30.);
    vec2 rim = min(gl_FragCoord.xy, uPane.xy - gl_FragCoord.xy) / uPane.zw;
    c = max(c, 0.) * smoothstep(0., 2.6, rim.x) * smoothstep(0., 2., rim.y); gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
  }
`;

const over = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };
const quad = [new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), [0, 1, 2, 0, 2, 3]];
let warmed = false;

// A picture is { wide, high, turn: [down, side], build(tools), play?(tools, t, lit), air: [[place, size, colour, strength]] }.
// build puts down the blocks that stay. play puts down the ones that move, again for every frame.
export function thing(slot, stage, { wide, high, turn, room = 90, count = 1600, build, play, air = [] }) {
  slot.style.aspectRatio = `${wide} / ${high}`;
  if (!stage) return { show() {}, fit() {}, read() {}, move() {}, draw() {} };
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), { renderer } = stage;
  slot.append(canvas);

  const fine = innerWidth > 900 ? 5 : 3, box = new BoxGeometry(2, 2, 2, fine, fine, fine), geometry = new InstancedBufferGeometry(), data = new Float32Array(count * SIZE), rows = new InstancedInterleavedBuffer(data, SIZE);
  geometry.setAttribute('position', box.getAttribute('position')); geometry.setIndex(box.index);
  ['spot', 'size', 'turn', 'paint'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(rows, 4, i * 4)));
  const u = { uGrow: { value: 0 }, uLift: { value: 0 }, uHigh: { value: high - 1.5 }, uPane: { value: [1, 1, 1, 1] }, uFine: { value: 1 / fine }, uKey: { value: new Vector3(...blend(light.text, light.violet, 0.12)) }, uFill: { value: new Vector3(...light.indigo) }, uRim: { value: new Vector3(...blend(light.rose, light.apricot, 0.3)) } };
  const skin = (flip) => new ShaderMaterial({ uniforms: { ...u, uFlip: { value: flip } }, vertexShader: vertex, fragmentShader: fragment, blending: NoBlending, side: flip < 0 ? 1 : 0 });
  const scene = new Scene(), camera = new PerspectiveCamera(20, 1, 1, room * 2), soft = new InstancedBufferGeometry();
  soft.setAttribute('position', new BufferAttribute(quad[0], 3)); soft.setIndex(quad[1]); soft.instanceCount = air.length;
  soft.setAttribute('spot', new InstancedBufferAttribute(new Float32Array(air.flatMap(([place, size]) => [...place, size])), 4));
  soft.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(air.flatMap(([, , colour, strength]) => [...colour, strength])), 4));
  const meshes = [new Mesh(geometry, skin(-1)), new Mesh(geometry, skin(1)), new Mesh(soft, new ShaderMaterial({ uniforms: u, vertexShader: airVertex, fragmentShader: airFragment, side: 2, ...over }))];
  meshes.forEach((mesh, i) => { mesh.frustumCulled = false; mesh.renderOrder = i; scene.add(mesh); });

  // Blocks are put down in a frame, a place with a turn of its own, such as the lid of a laptop.
  let used = 0, q = new Quaternion(), from = [0, 0, 0], ax, ay, az;
  const basis = new Matrix4();
  const tools = {
    light, blend, uniforms: u,
    frame(place = [0, 0, 0], x = 0, y = 0, z = 0) { from = place; q = new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ')); basis.makeRotationFromQuaternion(q); const e = basis.elements; ax = [e[0], e[1], e[2]]; ay = [e[4], e[5], e[6]]; az = [e[8], e[9], e[10]]; },
    // The middle of a block, its half sizes, its colour, how much it shines by itself, and its roundness from 0 to 1.
    put(x, y, z, w, h, d, colour, glow = 0, round = 0.5) {
      if (used >= count || w < 0.004) return;
      const i = used++ * SIZE, X = from[0] + ax[0] * x + ay[0] * y + az[0] * z, Y = from[1] + ax[1] * x + ay[1] * y + az[1] * z, Z = from[2] + ax[2] * x + ay[2] * y + az[2] * z;
      data[i] = X; data[i + 1] = Y; data[i + 2] = Z; data[i + 3] = clamp((X + 14) / 28 * 0.4 + Y / 24 * 0.6);
      data[i + 4] = w; data[i + 5] = h; data[i + 6] = d; data[i + 7] = round;
      data[i + 8] = q.x; data[i + 9] = q.y; data[i + 10] = q.z; data[i + 11] = q.w;
      data[i + 12] = colour[0]; data[i + 13] = colour[1]; data[i + 14] = colour[2]; data[i + 15] = glow;
    },
  };
  tools.frame();
  build(tools);
  const still = used;

  const grow = new Spring(0, { time: 1.7 }), lit = [0, 1, 2, 3].map((i) => new Spring(i ? 0 : 1, { time: 0.6 }));
  let t = 0, seen = false, chosen = 0, painted = '', sizes = null;
  // The outline of the resting thing as the eye sees it. The camera is moved so that it fills the slot from its left edge
  // and stands on its bottom edge, wherever it is turned to.
  const pose = (x, y) => { camera.position.set(0, 0, room).applyEuler(new Euler(-x, y, 0, 'YXZ')); camera.quaternion.setFromEuler(new Euler(-x, y, 0, 'YXZ')); camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); };
  const around = (() => {
    pose(turn[0], -turn[1]);
    const at = new Vector3(), b = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < still; i++) for (let c = 0; c < 8; c++) {
      const o = i * SIZE, turned = new Quaternion(data[o + 8], data[o + 9], data[o + 10], data[o + 11]);
      at.set((c & 1 ? 1 : -1) * data[o + 4], (c & 2 ? 1 : -1) * data[o + 5], (c & 4 ? 1 : -1) * data[o + 6]).applyQuaternion(turned);
      at.set(at.x + data[o], at.y + data[o + 1], at.z + data[o + 2]).applyMatrix4(camera.matrixWorldInverse);
      const x = at.x / -at.z, y = at.y / -at.z;
      b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y);
    }
    return b;
  })();
  function aim(w, h, inner, bleed) {
    const k = Math.min(inner.w / (around[1] - around[0]), inner.h / (around[3] - around[2])), e = camera.projectionMatrix.elements;
    camera.updateProjectionMatrix();
    e[0] = (2 * k) / w; e[5] = (2 * k) / h; e[8] = e[0] * around[0] + 1 - (2 * bleed) / w; e[9] = e[5] * around[2] + 1 - (2 * bleed) / h;
  }
  if (!warmed) { warmed = true; after(4200, () => renderer.compileAsync(scene, camera).catch(() => {})); }

  return {
    // The security picture has four scenes. A fifth one shows nothing new and lets the last one play on.
    show(next) { chosen = Math.min(3, next); },
    fit() { const bleed = -canvas.offsetLeft; sizes = { w: canvas.offsetWidth, h: canvas.offsetHeight, bleed, inner: { w: slot.clientWidth, h: slot.clientHeight } }; painted = ''; },
    read(tall) { const { top, bottom } = slot.getBoundingClientRect(); seen = bottom > -60 && top < tall + 60; if (top < tall * 0.86) grow.to = 1; },
    move(dt) {
      if (!seen) return;
      if (calm) grow.jump(1); else t += dt;
      grow.move(dt);
      lit.forEach((v, i) => { v.to = i === chosen ? 1 : 0; v.move(dt); });
    },
    draw() {
      if (!seen || !sizes?.w) return;
      const target = renderer.domElement, sharp = Math.min(renderer.getPixelRatio(), target.width / sizes.w, target.height / sizes.h), w = Math.round(sizes.w * sharp), h = Math.round(sizes.h * sharp);
      const state = calm ? [w, h, grow.value, ...lit.map((v) => v.value.toFixed(3))].join() : null;
      if (calm && state === painted) return;
      painted = state;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      u.uGrow.value = clamp(grow.value);
      u.uPane.value = [w, h, sizes.bleed * sharp, sizes.bleed * sharp];
      used = still;
      tools.frame();
      play?.(tools, calm ? 2.6 : t, lit.map((v) => clamp(v.value)));
      geometry.instanceCount = used;
      if (used > still) { rows.clearUpdateRanges(); rows.addUpdateRange(still * SIZE, (used - still) * SIZE); rows.needsUpdate = true; }
      const x = calm ? 0 : softPointer.x, y = calm ? 0 : softPointer.y;
      pose(turn[0] + 0.07 * y + 0.012 * Math.sin(t * 0.6), -turn[1] - 0.16 * x - 0.03 * Math.sin(t * 0.42));
      aim(sizes.w, sizes.h, sizes.inner, sizes.bleed);
      const ratio = renderer.getPixelRatio();
      renderer.setViewport(0, 0, w / ratio, h / ratio); renderer.setScissor(0, 0, w / ratio, h / ratio);
      renderer.clear();
      renderer.render(scene, camera);
      pen.globalCompositeOperation = 'copy';
      pen.drawImage(target, 0, target.height - h, w, h, 0, 0, w, h);
      renderer.clear();
    },
  };
}
