// The threads Beeko pulls behind it when it flies from one place to another. One draw call, and none at rest.
import { BufferAttribute, Camera, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcColorFactor, Scene, ShaderMaterial, Vector3 } from 'three';
import { clamp, mix, smooth, span } from '../../look/motion.js';
import { glow, rgb } from '../../look/theme.js';

const PAST = 26, STRANDS = 30, POINTS = 44, EVERY = 1 / 60;

const vertex = /* glsl */`
in vec2 at; in float strand;
uniform vec3 uPast[${PAST}], uGlow[4];
uniform vec2 uScreen, uBall;
uniform float uPower, uClock, uThin;
out vec4 light; out float across;
vec3 past(float age) { float i = clamp(age, 0., 1.) * ${PAST - 1}.; int a = int(i); return mix(uPast[a], uPast[min(a + 1, ${PAST - 1})], fract(i)); }
vec3 lightAt(float x) { x = clamp(x, 0., 1.) * 3.; return x < 1. ? mix(uGlow[0], uGlow[1], x) : x < 2. ? mix(uGlow[1], uGlow[2], x - 1.) : mix(uGlow[2], uGlow[3], x - 2.); }
void main() {
  float age = at.x, side = -cos(strand * 3.14159);
  vec3 here = past(age);
  vec2 way = past(age - .03).xy - past(age + .03).xy;
  float quick = length(way);
  way = quick > .01 ? way / quick : vec2(0., 1.);
  vec2 out_ = vec2(-way.y, way.x);
  float drift = sin(age * 6.5 + strand * 23. - uClock * 5.) * .16 * age;
  float open = pow(1. - age, .7) * .94 * smoothstep(0., 9., quick); // Where it was slow the threads run together, so they never fold over.
  vec2 spot = here.xy + out_ * (here.z * (side * open + drift) + at.y * uThin);
  across = at.y;
  float edge = abs(side);
  float power = uPower * smoothstep(.0, .16, age) * pow(1. - age, 1.5) * mix(.35, 1., edge * edge) * smoothstep(2., 13., quick);
  // They begin at the edge of the ball as it is now, never over its face. What is far behind may be much wider than it.
  power *= smoothstep(.92, 1.3, length((spot - uPast[0].xy) / max(uBall, vec2(1.))));
  light = vec4(lightAt(mix(.12, .95, edge) * (1. - age * .75)), power);
  gl_Position = vec4(spot / uScreen * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
const fragment = /* glsl */`
precision highp float;
in vec4 light; in float across; out vec4 color;
void main() { float soft = light.a * exp(-across * across * 3.5); color = vec4(light.rgb * soft, soft * .5); }`;

function shape() {
  const geometry = new InstancedBufferGeometry(), at = new Float32Array((POINTS + 1) * 4), index = [];
  for (let i = 0; i <= POINTS; i++) {
    at.set([i / POINTS, -1, i / POINTS, 1], i * 4);
    if (i < POINTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  geometry.setAttribute('at', new BufferAttribute(at, 2));
  geometry.setAttribute('strand', new InstancedBufferAttribute(Float32Array.from({ length: STRANDS }, (_, i) => (i + 0.5) / STRANDS), 1));
  geometry.setIndex(index);
  geometry.instanceCount = STRANDS;
  return geometry;
}

// spot() gives { x, y, r, w, h } of the ball in pixels: w and h are its half width and height while it is stretched. canvas is the one the stage draws on.
export function trail(stage, canvas, spot) {
  const past = Array.from({ length: PAST }, () => new Vector3());
  const u = { uPast: { value: past }, uGlow: { value: glow.map((hex) => new Vector3(...rgb(hex))) }, uScreen: { value: [1, 1] }, uBall: { value: [1, 1] }, uPower: { value: 0 }, uClock: { value: 0 }, uThin: { value: 1 } };
  const lines = new Mesh(shape(), new ShaderMaterial({ glslVersion: '300 es', uniforms: u, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthTest: false, depthWrite: false, side: 2, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor }));
  const scene = new Scene(), camera = new Camera();
  lines.frustumCulled = false;
  scene.add(lines);
  let due = 0, power = 0, fresh = true, quiet = false;

  const leave = stage.add({
    el: canvas, fade: () => (power > 0.01 ? 1 : 0),
    move(dt, t) {
      const now = spot();
      u.uClock.value = t;
      // Its seat was put somewhere else, as when the phone is turned. That is no flight.
      if (!now.flying && Math.hypot(now.x - past[0].x, now.y - past[0].y) > 60) { fresh = true; power = 0; }
      if (fresh) { for (const p of past) p.set(now.x, now.y, now.r); fresh = false; }
      if ((due += dt) >= EVERY) { due -= EVERY; for (let i = PAST - 1; i > 0; i--) past[i].copy(past[i - 1]); }
      past[0].set(now.x, now.y, now.r); u.uBall.value = [now.w, now.h];
      const long = Math.hypot(past[0].x - past[PAST - 1].x, past[0].y - past[PAST - 1].y);
      power = quiet ? 0 : mix(power, smooth(span(long, 30, 220)), 0.16);
    },
    draw(renderer, box) {
      u.uScreen.value = [box.width, box.height];
      u.uPower.value = clamp(power) * 0.85;
      u.uThin.value = 1.5 / renderer.getPixelRatio() + 0.25;
      renderer.render(scene, camera);
    },
  });
  return {
    /** Forgets the way so far. */
    cut() { fresh = true; power = 0; },
    /** Only a ball pulls threads. While it is a ribbon, or becomes one, there are none. */
    set quiet(yes) { quiet = yes; },
    remove() { leave(); lines.geometry.dispose(); lines.material.dispose(); },
  };
}
