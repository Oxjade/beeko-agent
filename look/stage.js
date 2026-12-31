// One WebGL canvas for a whole page. Each scene draws into the box of the element it belongs to, so many moving
// pieces share a single renderer. Scenes off screen cost nothing.
import { Camera, CustomBlending, LinearSRGBColorSpace, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderer, WebGLRenderTarget } from 'three';
import { calm, clamp, now, onDraw, onMove, Spring } from './motion.js';

export const pointer = { x: 0, y: 0, inside: false, down: false };
const px = new Spring(0, { time: 0.18 }), py = new Spring(0, { time: 0.18 });
export const softPointer = { get x() { return px.value; }, get y() { return py.value; } };
let followed = 0;
function follow(dt, t) {
  if (t === followed) return; // Another stage has already done it.
  followed = t;
  px.to = pointer.x; py.to = pointer.y; px.move(dt); py.move(dt);
}

// Scenes whose shaders are still to be made. That happens in a quiet moment, one scene after another, so the page does not
// stutter when the visitor gets there. Two kinds do not wait and follow right after the first picture, while little moves
// yet: scenes with soon: true, and those that were in the picture, for the parts of them that did not show.
const cold = [];
let quiet = 2.4;
function prepare(t) {
  const soon = cold.findIndex(({ scene }) => scene.soon || scene.drawn);
  if (!cold.length || (soon < 0 && t < quiet)) return;
  const { scene, make } = cold.splice(Math.max(0, soon), 1)[0];
  if (soon < 0) quiet = Infinity;
  scene.warm(make).finally(() => { scene.ready = true; if (soon < 0) quiet = now() + 0.15; });
}

// Draws a scene aside and lays it over the page as one picture, so it can fade without its parts showing through.
function fader(renderer) {
  const aside = new WebGLRenderTarget(4, 4, { samples: 4, resolveDepthBuffer: false }), camera = new Camera(), scene = new Scene();
  aside.scissorTest = true;
  const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { picture: { value: aside.texture }, size: { value: [1, 1] }, fade: { value: 1 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D picture; uniform vec2 size; uniform float fade; void main() { gl_FragColor = texture2D(picture, gl_FragCoord.xy / size) * fade; }',
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false,
  }));
  sheet.frustumCulled = false;
  scene.add(sheet);
  return {
    draw(view, clip, fade, paint) {
      const { width, height } = renderer.domElement, sharp = renderer.getPixelRatio(), u = sheet.material.uniforms;
      if (aside.width !== width || aside.height !== height) aside.setSize(width, height);
      aside.viewport.set(...view).multiplyScalar(sharp).round();
      aside.scissor.set(...clip).multiplyScalar(sharp).round();
      renderer.setRenderTarget(aside);
      renderer.clear();
      paint();
      renderer.setRenderTarget(null);
      u.size.value = [width, height]; u.fade.value = fade;
      renderer.render(scene, camera);
    },
    end() { aside.dispose(); sheet.geometry.dispose(); sheet.material.dispose(); },
  };
}

// How many pixels to draw for each point of the page. If the device cannot keep up, it tries fewer, and stays there only
// if that really brings more frames. A phone that saves power shows 30 a second whatever we do.
function sharpness(ratio) {
  const dense = window.devicePixelRatio || 1, least = dense >= 2 ? 1.25 : 1;
  let value = Math.min(ratio, dense), last = 0, pace = 1000 / 60, slow = 0, trial = null, settled = value <= least;
  return {
    get value() { return value; },
    watch(at) {
      const gap = at - last;
      last = at;
      if (settled || gap > 200) return;
      if (trial) {
        // The first frames after a change are always slow.
        if (++trial.frames > 10) trial.sum += gap;
        if (trial.frames < 40) return;
        const better = trial.sum / 30 < trial.pace * 0.85;
        if (better) pace = trial.sum / 30; else value = trial.value;
        settled = !better || value <= least;
        trial = null;
        return;
      }
      pace += (gap - pace) * 0.05;
      // Under 51 pictures a second for a while, whether all of them are a little late or some of them very late.
      slow = pace > 19.5 ? slow + 1 : Math.max(0, slow - 1);
      if (slow < 46) return;
      trial = { value, pace, frames: 0, sum: 0 };
      value = Math.max(least, value - 0.5);
      slow = 0;
    },
  };
}

// canvas: covers the window (position fixed), or a part of the page that scrolls. Without antialias and depth it takes
// far less memory, which is enough for scenes that smooth their own edges. Returns add(scene) where a scene is
// { el, move?(dt, t, box, light), draw(renderer, box, t), margin?, warm?(make), soon?, state?() }.
// light is how much of the scene shows, 0 to 1. box is { x, y, width, height, left, top } in CSS pixels, x and y from the canvas, left and top from the window.
// warm calls make(scene, camera) for its Three.js scenes, so their shaders are ready ahead of time. state tells everything the picture depends on: with reduced
// motion a scene is drawn again only when it changes.
// layer() gives a stage for one piece with fade(0 to 1) on top. Scenes are drawn in the order they were added.
export function createStage(canvas, { ratio = 2, alpha = true, antialias = true, depth = true } = {}) {
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, alpha, antialias, depth, powerPreference: 'high-performance' }); }
  catch { document.documentElement.classList.add('no-webgl'); return null; }
  // Our shaders write finished colours. With one colour space for the screen and the side picture each is built only once.
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setScissorTest(true);
  renderer.autoClear = false;
  const scenes = new Set(), sharp = sharpness(ratio);
  let wide = 1, high = 1, faded = null, away = false, last = null, pictures = 0;
  function fit() {
    wide = canvas.clientWidth; high = canvas.clientHeight;
    if (renderer.domElement.width === Math.floor(wide * sharp.value) && renderer.domElement.height === Math.floor(high * sharp.value)) return;
    renderer.setPixelRatio(sharp.value);
    renderer.setSize(wide, high, false);
    last = null;
  }
  // Not every device can make shaders without holding up the page. There it happens at once, but still in the quiet moment.
  const make = async (scene, camera) => (renderer.extensions.has('KHR_parallel_shader_compile') ? renderer.compileAsync(scene, camera) : void renderer.compile(scene, camera));
  const boxOf = (el, frame = canvas.getBoundingClientRect()) => { const { left, top, width, height } = el.getBoundingClientRect(); return { x: left - frame.left, y: top - frame.top, width, height, left, top }; };
  const seen = ({ x, y, width, height }, margin = 0) => width > 0 && y < high + margin && y + height > -margin && x < wide + margin && x + width > -margin;

  function show(scene, t, fade, part) {
    const { x, y, width, height } = scene.box, left = clamp(x, 0, wide), top = clamp(y, 0, high), right = clamp(x + width, 0, wide), bottom = clamp(y + height, 0, high);
    const view = [x, high - y - height, width, height], clip = part ?? [left, high - bottom, right - left, bottom - top];
    scene.drawn = true;
    if (fade < 0.997) {
      renderer.setViewport(0, 0, wide, high);
      renderer.setScissor(...clip);
      faded ??= fader(renderer);
      faded.draw(view, clip, fade, () => scene.draw(renderer, scene.box, t));
    } else {
      renderer.setViewport(...view);
      renderer.setScissor(...clip);
      renderer.clearDepth();
      scene.draw(renderer, scene.box, t);
    }
  }
  // The first drawing sends the shapes to the graphics chip. It happens in a corner of two points where nobody sees it:
  // faded out, or while the whole canvas is somewhere else on the page.
  function rehearse(t) {
    for (const scene of scenes) if (scene.ready && !scene.drawn && scene.box.width > 0 && (scene.fade || away)) { show(scene, t, scene.fade ? 0 : 1, [0, 0, 2, 2]); last = null; return; }
  }

  const stopMove = onMove((dt, t) => {
    follow(dt, t);
    // A new scene may settle for three seconds, even if nobody sees it yet.
    for (const s of scenes) if (t < s.settled || (!away && seen(s.box, s.margin))) s.move?.(dt, t, s.box, s.light ?? 0);
  });
  const stopDraw = onDraw((t) => {
    if (pictures++) prepare(t);
    if (!window.beekoManual && t > 3 && !away && last !== 'empty') sharp.watch(performance.now());
    fit();
    const frame = canvas.getBoundingClientRect();
    away = frame.bottom < -100 || frame.top > innerHeight + 100;
    for (const s of scenes) { s.box = boxOf(s.el, frame); s.light = s.fade?.() ?? 1; }
    rehearse(t);
    if (away) return;
    const list = [...scenes].filter((s) => s.light >= 0.003 && seen(s.box, s.margin));
    // An empty canvas is wiped once. With reduced motion, or while everything on it rests, a picture stays until something in it changes.
    const picture = !list.length ? 'empty' : calm || list.every((s) => s.rests?.()) ? list.map((s) => (s.state ? [...Object.values(s.box), s.light, s.state()] : t)).join() : null;
    if (picture !== null && picture === last) return;
    last = picture;
    renderer.setScissor(0, 0, wide, high);
    renderer.setViewport(0, 0, wide, high);
    renderer.clear();
    for (const s of list) show(s, t, s.light);
  });
  canvas.addEventListener('webglcontextrestored', () => { last = null; });
  const track = (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = 1 - (e.clientY / innerHeight) * 2; pointer.inside = true; };
  if (!calm) addEventListener('pointermove', track, { passive: true });
  addEventListener('pointerdown', (e) => { track(e); pointer.down = true; }, { passive: true });
  for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, (e) => { pointer.down = false; if (e.pointerType !== 'mouse') pointer.inside = false; }, { passive: true });
  const stage = {
    renderer,
    add(scene) {
      scene.box = boxOf(scene.el);
      scene.settled = now() + 3;
      scenes.add(scene);
      if (scene.warm) cold.push({ scene, make });
      return () => { scenes.delete(scene); const i = cold.findIndex((c) => c.scene === scene); if (i >= 0) cold.splice(i, 1); };
    },
    layer(start = 1) {
      let at = start;
      return { ...stage, add: (scene) => stage.add(Object.assign(scene, { fade: () => at })), fade(v) { at = clamp(v); } };
    },
    end() { stopMove(); stopDraw(); faded?.end(); renderer.dispose(); },
  };
  return stage;
}
