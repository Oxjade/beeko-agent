// The light between the star and Beeko: it swells out of the star, goes over into the orb and fades there. One draw call.
import { AddEquation, Camera, CustomBlending, Mesh, OneFactor, OneMinusSrcColorFactor, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3 } from 'three';
import { clamp, mix, Spring } from '../../look/motion.js';
import { colors, rgb } from '../../look/theme.js';

const fragment = `
uniform vec3 violet, rose, apricot, indigo, spot;
uniform vec2 size;
uniform float power, core, clock;
varying vec2 v;
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  vec2 q = (v * size * .5 - spot.xy) / spot.z;
  float d = length(q), a = atan(q.y, q.x);
  float ray = pow(.5 + .5 * sin(a * 5. + clock * .5 + sin(a * 3. - clock * .3) * 1.4), 3.) * .6 + pow(.5 + .5 * sin(a * 13. - clock * .7 + sin(a * 4.) * 2.), 4.) * .4;
  vec3 side = mix(violet, mix(rose, apricot, .5), smoothstep(-.8, .9, q.x * .8 - q.y * .6));
  vec3 c = mix(apricot, vec3(1.), .82) * exp(-d * d * mix(7., 2.2, core)) * core * 1.5;
  c += mix(rose, apricot, .7) * exp(-d * d * 1.7) * .75;
  c += side * (exp(-d * 1.5) * .7 + ray * exp(-d * 1.05) * .7 * smoothstep(.2, 1.1, d));
  c += indigo * exp(-d * .8) * .25;
  c *= power;
  c += (grain(gl_FragCoord.xy) - .5) / 255. * step(.002, c.r + c.b);
  float m = max(c.r, max(c.g, c.b));
  if (m > 1.) c = mix(c / m, vec3(1.), min(1., (m - 1.) * .8));
  gl_FragColor = vec4(c, m);
}`;

export function mountFlare(stage) {
  if (!stage) return { rise() {}, follow() {}, remove() {} };
  const colour = (name) => ({ value: new Vector3(...rgb(colors[name])) });
  const u = { violet: colour('violet'), rose: colour('rose'), apricot: colour('apricot'), indigo: colour('indigo'), spot: { value: new Vector3(0, 0, 1) }, size: { value: new Vector2(1, 1) }, power: { value: 0 }, core: { value: 0 }, clock: { value: 0 } };
  const scene = new Scene(), camera = new Camera();
  const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: u, vertexShader: 'varying vec2 v; void main() { v = position.xy; gl_Position = vec4(v, 0., 1.); }', fragmentShader: fragment,
    transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor,
  }));
  sheet.frustumCulled = false;
  scene.add(sheet);
  const power = new Spring(0, { time: 0.6 }), core = new Spring(0, { time: 0.7 }), wide = new Spring(0.5, { time: 0.7, bounce: 0.15 });
  let spot = { x: 0, y: 0, r: 60 }, box = null, on = false;
  const leave = stage.add({
    el: stage.renderer.domElement, fade: () => (on ? 1 : 0),
    move(dt, t) { u.clock.value = t; for (const s of [power, core, wide]) s.move(dt); if (on && power.to === 0 && power.value < 0.004) on = false; },
    draw(renderer, { width, height }) {
      const now = box?.(), x = now?.x ?? spot.x, y = now?.y ?? spot.y, r = now ? Math.min(now.w, now.h) * 0.36 : spot.r;
      u.size.value.set(width, height);
      u.spot.value.set(x - width / 2, height / 2 - y, Math.max(1, mix(spot.r, r, now ? 1 : 0) * wide.value));
      u.power.value = clamp(power.value, 0, 2); u.core.value = clamp(core.value);
      renderer.render(scene, camera);
    },
  });
  return {
    rise(from) { spot = from; on = true; power.jump(0); power.to = 1.15; core.to = 1; wide.jump(0.45); wide.to = 1.25; },
    /** From now on it stays with this box, { x, y, w, h }, and goes out. */
    follow(place) { box = place; power.tune(0.95).to = 0; core.tune(0.6).to = 0; },
    remove() { leave(); sheet.geometry.dispose(); sheet.material.dispose(); },
  };
}
