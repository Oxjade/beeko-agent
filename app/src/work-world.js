// The blocks of the place "At work". The one canvas of the app lies over everything, so the picture keeps clear of the card
// by itself and fades out at its edges. When nothing goes on any more it comes to rest, and then the last picture simply stays.
import { Camera, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget } from 'three';
import { mountBlocks } from '../../look/blocks.js';
import { calm, clamp, mix, smooth, Spring } from '../../look/motion.js';
import { Straight } from '../../look/straight.js';

const QUALITY = 0.5;  // 2,500 blocks.
// How each thing sits in its room: how large, and how far above the middle.
const FIT = { loose: [0.6, 0.06], laptop: [0.94, 0.1], globe: [0.86, 0.08], house: [0.86, 0.08], brain: [1.12, -0.06] }, NAMES = Object.keys(FIT);
const LAP = 40, HIGH = 262; // So much of it lies behind the card, and the height of the room for which FIT was tried.

/** box() is the room of the picture, wide() says whether it is narrower than the window, and card() what lies in front of it, both as rectangles of the window. Above top() the picture ends. at: the first thing. */
export function world(stage, { box, card, wide = () => false, top = () => 0, at = 'brain' }) {
  if (!stage) return null;
  let scene = null, picture = null, drawn = '', cover = 0, own = 0, above = 0, now = at, high = 0, dim = false;
  const lamp = new Spring(1, { time: 0.9 }); // While Beeko waits everything is darker.
  const loose = new Spring(at === 'loose' ? 1 : 0, { time: 0.9 }); // Loose blocks fill the room, so they fade out further inside it.
  const come = new Spring(0, { time: 0.35 }); // A slow phone has the picture late. It never pops up.
  const room = { getBoundingClientRect: box };
  const blocks = mountBlocks({ ...stage, add(made) { scene = made; return () => {}; } }, room, { quality: QUALITY, at, Straight });

  const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { picture: { value: null }, size: { value: [1, 1] }, card: { value: [0, 0, 0, 0] }, soft: { value: [56, 30] }, above: { value: -99 }, side: { value: 0.01 }, part: { value: [1, 1] }, fade: { value: 1 } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: /* glsl */`
      uniform sampler2D picture; uniform vec2 size, soft, part; uniform vec4 card; uniform float fade, above, side; varying vec2 at;
      void main() {
        vec2 p = vec2(at.x, 1. - at.y) * size, half_ = (card.zw - card.xy) * .5, q = abs(p - card.xy - half_) - half_ + 24.;
        float beside = half_.x > 0. ? clamp(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 23.5, 0., 1.) : 1.;
        float edge = smoothstep(0., soft.x, p.y) * smoothstep(0., soft.y, size.y - p.y) * smoothstep(above, above + 30., p.y) * smoothstep(0., side, p.x) * smoothstep(0., side, size.x - p.x);
        gl_FragColor = texture2D(picture, at * part) * (edge * beside * fade);
      }`,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, transparent: true, depthTest: false, depthWrite: false,
  }));
  sheet.frustumCulled = false;
  const flat = new Scene(), eye = new Camera(), u = sheet.material.uniforms;
  flat.add(sheet);
  const front = (size) => { const c = card(); return c ? [c.left - size.left, c.top - size.top, c.right - size.left, c.bottom - size.top] : [0, 0, 0, 0]; };

  /** The blocks are drawn aside first, so that they can fade as one and stay without being drawn again. */
  function paint(renderer, size, t) {
    const sharp = renderer.getPixelRatio(), wide = Math.max(2, Math.round(size.width * sharp)), high = Math.max(2, Math.round(size.height * sharp));
    picture ??= new WebGLRenderTarget(wide, high, { samples: 4, resolveDepthBuffer: false });
    const same = `${wide} ${high} ${scene.state()}`;
    if ((calm || scene.rests()) && same === drawn) return; // With reduced motion nothing in it moves by itself.
    // While the room glides to another height only a part of it is used, because making a new one costs a slow phone a picture.
    if (picture.width !== wide || picture.height < high || picture.height > high * 1.8) picture.setSize(wide, high);
    picture.viewport.set(0, 0, wide, high); u.part.value = [1, high / picture.height];
    renderer.setRenderTarget(picture);
    renderer.clear();
    scene.draw(renderer, size, t);
    renderer.setRenderTarget(null);
    drawn = same;
  }
  // A phone may take the graphics away for a while. What was kept is empty after that.
  const canvas = stage.renderer.domElement, again = () => { drawn = ''; };
  canvas.addEventListener('webglcontextrestored', again);
  const leave = stage.add({
    ...scene, el: room, margin: 0,
    move(dt, t, size) {
      for (const spring of [lamp, come, loose]) if (calm) spring.jump(spring.to); else spring.move(dt);
      if (size.height !== high) { high = size.height; fit(); }
      scene.move(dt, t, size);
    },
    rests: () => scene.rests() && lamp.still && come.still && loose.still,
    state: () => [scene.state(), cover.toFixed(3), lamp.value.toFixed(3), come.value.toFixed(3), loose.value.toFixed(3), front(room.getBoundingClientRect()).map(Math.round)].join(),
    draw(renderer, size, t) {
      if (cover > 0.996) return;
      paint(renderer, size, t);
      come.to = 1;
      u.picture.value = picture.texture; u.size.value = [size.width, size.height]; u.card.value = front(size); u.above.value = top() - size.top; u.side.value = wide() ? 90 : 0.01 + 90 * clamp(loose.value); u.soft.value = [mix(56, 90, loose.value), mix(30, 90, loose.value)]; u.fade.value = (1 - cover) * lamp.value * clamp(come.value);
      renderer.render(flat, eye);
    },
  });

  const shine = () => { loose.to = now === 'loose' ? 1 : 0; lamp.to = (dim ? 0.55 : 1) * (loose.to ? 0.5 : 1); };
  shine(); lamp.jump(lamp.to);
  // In a lower room the card takes a larger part of it.
  function fit() {
    const [zoom, up] = FIT[now], lap = card() && high ? LAP / high : 0, tried = LAP / HIGH;
    blocks.set('zoom', zoom * clamp((1 - lap) / (1 - tried), 0.6, 1.1)); blocks.set('y', up + lap - tried);
  }
  return {
    to(name) { if (name !== now) { now = name; blocks.to(name); fit(); shine(); } },
    /** Whether it stands, after to(). */
    there: () => blocks.near(NAMES.indexOf(now)) > 0.9,
    dark(on) { dim = on; blocks.set('light', on ? 0.4 : 1); shine(); },
    /** How much something else covers the place. leaving: it goes away, and that must be seen. */
    cover(v, leaving) { own = smooth(clamp(v * (leaving ? 1 : 1.6))); cover = Math.max(own, above); },
    below(v) { above = smooth(clamp(v * 1.6)); cover = Math.max(own, above); },
    pulse: () => blocks.pulse(),
    /** Without this it comes to a standstill four seconds after the last change. */
    awake: (on) => blocks.rest(!on),
    remove() { leave(); blocks.remove(); canvas.removeEventListener('webglcontextrestored', again); picture?.dispose(); sheet.geometry.dispose(); sheet.material.dispose(); },
  };
}
