// The world Beeko works in: thousands of small glossy blocks that fly together into things and come apart again.
import { BufferAttribute, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NoBlending, OneFactor, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, ZeroFactor } from 'three';
import { calm, clamp, dice, mix, onDraw, smooth, span, Spring } from './motion.js';
import { pointer } from './stage.js';
import { blend, cities, ember, globeSize, groups, lampPlace, lamps, light, onGlobe, order, outline, pageAt, routes, screen, shapeSteps, spotCount } from './shapes.js';

const FOV = 30, REACH = 1.86, LAST = order.length - 1;

const tools = /* glsl */`
  float fall(float a, float b, float x) { return 1. - smoothstep(a, b, x); }
  vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  vec4 both(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
  vec4 about(vec3 axis, float angle) { return vec4(axis * sin(angle * .5), cos(angle * .5)); }
  vec4 between(vec4 a, vec4 b, float t) { return normalize(mix(a, dot(a, b) < 0. ? -b : b, t)); }
  float chance(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
`;
const xyz = (v) => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;
const shared = /* glsl */`
  uniform vec4 uTurn[5]; uniform vec3 uMove[5]; uniform float uShow[5];
  uniform vec4 uScene; uniform float uFar, uTime, uRush, uPlace, uSpread;
`;
// How much a place on the screen belongs to the words: beside or below the thing, above and below the brain, and along
// the top, where the bar is, and the bottom. Spare blocks and streaks keep out of there.
const words = /* glsl */`
  uniform vec4 uBeside; uniform vec2 uMid, uLines; uniform float uStands, uWords;
  float words(vec4 at) {
    vec2 s = at.xy / at.w, off = s - uMid;
    float beside = smoothstep(uBeside.w, uBeside.w + .16, dot(off, uBeside.xy)) * fall(uLines.x, uLines.x + .2, s.y) * uBeside.z;
    return max(beside, max(smoothstep(.28, .44, abs(off.y)) * uShow[4], smoothstep(uLines.y - .07, uLines.y, abs(s.y)) * uStands)) * uWords;
  }
`;

const blockVertex = /* glsl */`
  attribute vec3 cut; attribute vec4 placeA, sizeA, turnA, paintA, aboutA, placeB, sizeB, turnB, paintB, aboutB;
  uniform int uA, uB; uniform float uCount, uStep, uPage, uLights, uNudge; uniform vec3 uRay, uPageAt, uPageMove, uHot;
  uniform vec4 uPageTurn, uPulse[3], uEdge[5]; uniform vec3 uPulseTone, uLamp, uRimSide[2];
  uniform vec4 uArms, uRoom, uPlane; uniform vec3 uFrom, uSpot[20], uPointer; uniform float uSwing, uHand, uGloss, uCut;
  varying vec3 vNormal, vView, vColor, vGlow, vShape; varying float vTri, vOpen;
  ${shared}${tools}${words}
  #ifdef STRAIGHT
  uniform float uFree, uBorn, uHome; uniform vec3 uDust[3];
  #endif
  #ifdef MARKS
  attribute vec4 lampsBy; uniform float uLit[60];
  float litBy(float n) { return n < 0. ? 0. : uLit[int(n)] * fract(n) * 1.02; }
  #endif
  // A change that travels from place 0 to place 1, stays a moment and travels on. All is quiet for the rest of its round.
  float passing(float round, float place, float travel, float grow, float stay) {
    float t = fract(round) - clamp(place, 0., 1.) * travel;
    return smoothstep(0., grow, t) * (1. - smoothstep(grow + stay, grow * 2. + stay, t));
  }
  // How far the slab a slot belongs to has thinned into rods. Then it hides and shades nothing any more.
  float gThin = 0.;
  // What a slot does by itself while the thing stands there.
  vec3 live(inout vec3 p, inout vec4 q, inout vec4 h, inout vec4 paint, vec4 info, float seed) {
    float job = info.z, amount = info.w;
    if (job < .5) return vec3(0.);
    if (job < 1.5) {
      float k = clamp(uPage * 1.55 - amount * .55, 0., 1.); k = k * k * (3. - 2. * k);
      vec4 t = between(vec4(0., 0., 0., 1.), uPageTurn, k);
      vec3 r = p - uPageAt; r *= 1. + .28 * k;
      // Paper bends: strongly while it is pulled out, a little for as long as it hangs there.
      float along = dot(r, ${xyz(screen.up)}), bend = k * (.13 + .05 * sin(uTime * .9 + along * 1.6)) + k * (1. - k) * .9;
      r += ${xyz(screen.n)} * bend * along * along;
      q = both(about(vec3(1., 0., 0.), atan(2. * bend * along)), q);
      p = uPageAt + spin(t, r) + uPageMove * k;
      h.xyz *= 1. + .28 * k; q = both(t, q);
      return vec3(0.);
    }
    if (job < 2.5) {
      int id = int((job - 2.) * 50. + .5); vec3 c = uSpot[id]; p -= c;
      if (id < 8) {
        // Now and then a band passes through a slab: its rows slide apart, turn a little and close again.
        float row = id % 2 == 0 ? p.y : p.x, w = pow(.5 + .5 * cos(row * 2.3 - uTime * .82 + amount * 3.), 9.);
        p += spin(q, vec3(0., 0., 1.)) * w * (.02 + .1 * seed) + p * vec3(.16, .05, .16) * w;
        q = both(about(normalize(vec3(seed - .5, fract(seed * 7.) - .5, .2)), w * (fract(seed * 13.) - .5) * 1.3), q);
        // Two of the slabs thin out into rows of rods, from one end to the other, and fill up again.
        if (id == 2 || id == 4) {
          float thin = passing(uTime * .062 + (id == 2 ? .86 : .3), (id == 2 ? p.x / 2.8 : .5 * p.x - .3 * p.y) + .5, .16, .15, .2) * (1. - .1 * seed);
          vec3 deep = abs(spin(vec4(-q.xyz, q.w), vec3(0., 0., 1.)));
          h.xyz *= mix(vec3(1.), mix(vec3(.25), vec3(.98), smoothstep(.4, .9, deep)), thin); h.w = mix(h.w, 1., thin); gThin = thin;
          // Near black pieces belong in a solid slab. Among rods they would look like gaps, so they take on more colour.
          paint.rgb *= 1. + thin * 4.5 * (1. - smoothstep(.02, .12, max(paint.r, max(paint.g, paint.b))));
        }
        vec4 sway = about(vec3(0., 1., 0.), .11 * sin(uTime * .26 + amount * 2.)); p = spin(sway, p); q = both(sway, q);
      } else {
        // The grids are dim rows of rods. One after another, and near the pointer, they swell into bright blocks and balls.
        vec2 off = (p.xy + c.xy * vec2(uSpread, 1.)) * uFar / (uFar - p.z - c.z) - uPointer.xy;
        float turn = mod(float(id - 8) * 5., 12.) / 12., way = id % 2 == 0 ? p.x + .4 * p.y : .4 * p.x - p.y;
        float lit = 1. - (1. - passing(uTime * .075 + turn, way * .8 + .5 + .1 * seed, .1, .075, .05)) * (1. - uHand * exp(-dot(off, off) * 2.6));
        float size = .037 + .012 * seed, grey = dot(paint.rgb, vec3(.35, .5, .15));
        h = mix(h, vec4(vec3(size), seed > .7 ? 1. : .42), lit);
        paint = mix(vec4(mix(vec3(grey), paint.rgb, .45) * mix(.16, .5, smoothstep(-2.8, -1., c.z)), .3), vec4(paint.rgb, .12), lit);
      }
      p += c * vec3(uSpread, 1., 1.) + vec3(.02 * sin(uTime * .43 + amount * 2.), .045 * sin(uTime * .6 + amount), .03 * sin(uTime * .37 + amount * 1.3)); return vec3(0.);
    }
    if (job < 3.5) { float c = fract(uTime * .085 + amount); p += vec3(.34 * c * c + .07 * sin(c * 6. + amount * 40.), .8 * c, .06 * sin(c * 5. + amount * 23.)); h.xyz *= sin(3.1416 * sqrt(c)) * (.7 + c); return vec3(0.); }
    if (job < 4.5) { p.x *= max(1., uSpread); p += .2 * vec3(sin(uTime * .23 + amount), sin(uTime * .31 + amount * 1.7), sin(uTime * .19 + amount * 2.3)); q = both(about(normalize(vec3(sin(amount), 1., cos(amount * 3.))), uTime * .4 + amount), q); return vec3(0.); }
    if (job < 5.5) { float s = sin(uTime * (.5 + seed) + seed * 40.); return uPulseTone * .22 * pow(max(s, 0.), 24.) * amount; }
    if (job < 6.5) return vec3(0.);
    float id = job - 10., on = 1. - smoothstep(id / 8., (id + .85) / 8., 1. - uLights);
    return uLamp * amount * on;
  }
  // What the lifted page does to the laptop under it: a soft shadow, a little light at its foot and a dimmer place on the screen.
  float under(vec3 p, float job, out float spill) {
    vec3 m = uPageAt + uPageMove * uPage; vec2 d = (p.xz - m.xz) / vec2(.85, .55), s = (p.xy - uPageAt.xy) / vec2(.6, .74);
    float low = fall(-.72, -.5, p.y) * step(job, .5) * uPage, back = (1. - fall(-.62, -.5, p.y)) * step(job, .5) * uPage;
    spill = low * exp(-dot(d - vec2(0., .5), d - vec2(0., .5)) * 1.3) * .06;
    return 1. - .85 * low * exp(-dot(d, d)) - .6 * back * fall(.7, 1.15, max(abs(s.x), abs(s.y)));
  }
  // The colour of the outline. The brain burns from below on one side and cools to violet on the other.
  vec4 edgeOf(int i, vec3 out1, vec3 p) {
    vec4 c = uEdge[i]; if (i < 4) return c;
    float side = dot(normalize(out1.xy + 1e-4), vec2(-.6, -.8)) * .5 + .5, wander = .5 + .5 * sin(p.x * 3.1 + 1.) * sin(p.y * 4. + p.x * 2. + uTime * .3);
    side = clamp(side + (wander - .5) * .5, 0., 1.);
    return vec4(mix(mix(uRimSide[0], uRimSide[1], smoothstep(.02, .3, side)), c.rgb, smoothstep(.22, .52, side)), c.a * mix(.45, 1.1, side) * (.6 + .5 * wander));
  }
  void main() {
    float seed = chance(float(gl_InstanceID) + 1.), seed2 = chance(float(gl_InstanceID) * 1.7 + 9.);
    float leave = placeA.w * .46, land = .54 + placeB.w * .46;
    float x = clamp((uStep - leave) / (land - leave), 0., 1.);
    float e = x * x * x * (x * (x * 6. - 15.) + 10.), air = 4. * e * (1. - e), rest = 1. - min(1., air * 3.);
    #ifdef STRAIGHT
    // How far this block has let go of both things. Where the next thing begins, blocks land first.
    float loosed = clamp(uFree * 1.72 - .6 * mix(1. - mix(placeA.w, placeB.w, uHome), seed, .35), 0., 1.); loosed = loosed * loosed * (3. - 2. * loosed);
    air = 1. - (1. - air) * (1. - loosed); rest = 1. - min(1., air * 3.);
    #endif

    vec3 a = placeA.xyz, b = placeB.xyz, ha, hb; vec4 qa = turnA, qb = turnB, boxA = sizeA, boxB = sizeB, inkA = paintA, inkB = paintB;
    vec3 glow = live(a, qa, boxA, inkA, aboutA, seed) * (1. - e); float rod = gThin * (1. - e);
    gThin = 0.; glow += live(b, qb, boxB, inkB, aboutB, seed) * e; rod += gThin * e;
    ha = boxA.xyz; hb = boxB.xyz;
    float core = step(5.5, aboutB.z) * step(aboutB.z, 6.5), shown = 1. - core * e, spillA = 0., spillB = 0.;
    float shade = uA == 1 ? mix(under(a, aboutA.z, spillA), 1., e) : uB == 1 ? mix(1., under(b, aboutB.z, spillB), e) : 1.;
    glow += ${xyz(blend(light.violet, light.text, 0.4))} * (spillA * (1. - e) + spillB * e);
    qa = both(uTurn[uA], qa); qb = both(uTurn[uB], qb);
    a = spin(uTurn[uA], a) + uMove[uA]; b = spin(uTurn[uB], b) + uMove[uB];
    vec3 na = spin(qa, vec3(0., 0., 1.)), nb = spin(qb, vec3(0., 0., 1.));

    // Lift off along the surface, swing round in a wide curve, come down onto the slot. What stands does not work that out.
    vec3 p = e < .5 ? a : b;
    if (air > 0.) {
      float lift = .5 + .9 * seed; float r = 1. - e;
      p = r * r * r * a + 3. * r * r * e * (a + na * lift) + 3. * r * e * e * (b + nb * lift * .8) + e * e * e * b;
      float swing = air * (.75 + .7 * seed2) * uSwing; p.xz = mat2(cos(swing), sin(swing), -sin(swing), cos(swing)) * p.xz;
      p += air * (.12 + .34 * seed2 * seed2) * vec3(sin(p.y * 2.6 + seed * 3.), sin(p.x * 2.1 + 1.7), .6 * sin(p.y * 1.8 + p.x * 1.3));
      // Half way, everything runs together in a stream that keeps turning as the page moves. Every way has its own stream.
      float along = float(gl_InstanceID) / uCount, loose1 = seed2 - .5;
      float ang = along * uArms.y + floor(seed * uArms.x) * 6.28318 / uArms.x + uStep * uArms.z + uArms.w, ring = uRoom.x + uRoom.y * along + loose1 * abs(loose1) * uRoom.w;
      vec3 stream = spin(uPlane, vec3(cos(ang) * ring, sin(ang) * ring, uRoom.z * (along - .5) + (chance(seed * 7.) - .5) * .24)) + uFrom;
      p = mix(p, stream, smoothstep(0., .85, air) * .93);
      #ifdef STRAIGHT
      p = mix(p + mix(na, nb, uHome) * loosed * (1. - loosed) * lift * 1.6, stream, loosed);
      #endif
    }
    vec4 q = both(about(normalize(vec3(seed - .5, seed2 - .5, .35)), 6.28318 * (seed > .6 ? 2. : 1.) * e), between(qa, qb, e));
    q = normalize(q);
    vec3 h = mix(ha, hb, e); h = mix(h, vec3(min((h.x + h.y + h.z) / 3., .022 + .036 * seed2 * seed2 * seed2)), min(1., air * 2.) * step(1e-6, h.x + h.y));
    // What lies under the skin stays small until the skin above it is in place.
    h = mix(h, mix(vec3(.03), hb, smoothstep(.88, 1., x)), core * smoothstep(0., .2, x));
    float round = mix(mix(boxA.w, boxB.w, e), .55, air * .5), tri = mix(aboutA.y, max(aboutB.y, core * fall(.9, .97, x)), smoothstep(.3, .7, e));
    #ifdef STRAIGHT
    // In the stream a block belongs to nothing: it has a size, a turn and a colour of its own.
    q = between(q, about(normalize(vec3(seed - .5, seed2 - .5, .35)), uTime * (.8 + seed) + seed2 * 6.), loosed);
    float seed3 = chance(seed * 31.), seed4 = chance(seed2 * 17.);
    h = mix(h, min(h, vec3(.03)), core * smoothstep(0., .12, loosed)); h = mix(h, vec3(.02 + .034 * seed3 * seed3 * seed3) * uBorn, loosed); round = mix(round, .55, loosed); tri *= 1. - loosed;
    shade = mix(shade, 1., loosed); shown = mix(shown, 1., loosed); glow *= 1. - loosed;
    #endif

    q = both(uScene, q); p = spin(uScene, p);
    vec3 v = p - vec3(0., 0., uFar);
    // The pointer opens a little space around itself.
    vec3 side = v - uRay * dot(v, uRay); float d = length(side), push = exp(-d * d * 9.) * uNudge;
    v += side / (d + .04) * push * mix(.11, .19, uShow[0]) + vec3(0., 0., push * .12 * seed);
    q = both(about(normalize(vec3(side.y, -side.x, .01) + 1e-4), push * (.5 + seed)), q);

    float drift = mix(step(3.5, aboutA.z) * step(aboutA.z, 4.5), step(3.5, aboutB.z) * step(aboutB.z, 4.5), e);
    h *= 1. - drift * words(projectionMatrix * vec4(v, 1.));

    vec3 out1 = spin(q, vec3(0., 0., 1.)), eye = normalize(-v);
    float r1 = round * min(h.x, min(h.y, h.z));
    vec3 l = position * (h - r1) + mix(normal, cut, uCut) * r1, n = normal;
    vShape = l / max(h, vec3(1e-5));
    float thin = (1. - vShape.y) * .5;
    l.x *= mix(1., thin, tri); n = normalize(vec3(n.x, n.y + abs(n.x) * .5 * tri, n.z)); vShape.x *= mix(1., thin, tri); l.y += tri * h.y * .33;
    n = normalize(n + vShape * uGloss * .5 * (1. - tri)); vNormal = spin(q, n); vec3 at = v + spin(q, l); vView = -at;
    gl_Position = projectionMatrix * vec4(at, 1.);

    // What no light reaches at all, like the end of the stem, stays black.
    float open1 = mix(1., smoothstep(0., .04, mix(aboutA.x, aboutB.x, e)), rest);
    // Blocks shade one another: sides that face a neighbour and undersides are darker while in place.
    float faces = dot(vNormal, out1);
    vOpen = mix(1., mix(aboutA.x, aboutB.x, e) * mix(mix(.2, .8, rod), 1., smoothstep(-.35, .8, faces)) * mix(smoothstep(-.3, .12, dot(out1, eye)), 1., rod * .8), rest * (1. - tri * .3) * (1. - drift));
    vOpen *= (smoothstep(-4.6, -.6, p.z) * .85 + .15) * shade * open1;
    vec4 paint = mix(inkA, inkB, e); vTri = tri; paint.rgb *= shade;
    #ifdef STRAIGHT
    paint = mix(paint, vec4(mix(uDust[seed > .5 ? 1 : 0], uDust[2], step(.84, seed4)) * (.45 + .8 * seed3), .1), loosed);
    #endif
    float heat = (smoothstep(0., .1, x) * (1. - smoothstep(.1, .42, x)) + smoothstep(.62, .92, x) * (1. - smoothstep(.92, 1., x))) * seed2 * seed2 * seed2 * shown;
    #ifdef STRAIGHT
    heat = mix(heat, .45 * seed4 * seed4 * seed4, loosed);
    #endif
    vec4 edge = edgeOf(uA, out1, p) * (1. - e) + edgeOf(uB, out1, p) * e;
    float rim = pow(1. - clamp(abs(dot(out1, eye)), 0., 1.), 2.2) * rest * mix(aboutA.x, aboutB.x, e) * shown;
    vColor = mix(paint.rgb, edge.rgb * .7, clamp(rim * edge.a, 0., .9));
    glow += paint.rgb * paint.w * 2.2 + uHot * heat * 1.5 + edge.rgb * rim * edge.a;
    for (int i = 0; i < 3; i++) if (uPulse[i].w > 0.) {
      float far1 = distance(p, uPulse[i].xyz) + (seed - .5) * .16, head = uPulse[i].w, gone = head - far1;
      float wave = gone > 0. ? exp(-gone * 5.5) : exp(-gone * gone * 90.);
      glow += mix(uPulseTone, vec3(1.5, .8, .4), wave * wave * .8) * wave * fall(1.2, 4.6, head) * step(.001, head) * 1.5 * (.3 + seed2) * shown * open1;
    }
    #ifdef MARKS
    // Every light warms the blocks around it: they take on its colour.
    float warm = min(1.3, (litBy(lampsBy.x) + litBy(lampsBy.y) + litBy(lampsBy.z) + litBy(lampsBy.w)) * rest * shown * max(uA == 4 ? 1. - e : 0., uB == 4 ? e : 0.)), open2 = mix(aboutA.x, aboutB.x, e);
    vColor = mix(vColor, uLamp * (.35 + .65 * open2), .75 * min(1., warm)); glow = mix(glow, uLamp * uLamp * .75 * open2 * open2, .8 * min(1., warm)) + uLamp * uLamp * .25 * open2 * warm;
    #endif
    vGlow = glow;
  }
`;
const blockFragment = /* glsl */`
  uniform vec3 uKey, uFill, uRim; uniform float uFade, uFront, uGloss;
  float fall(float a, float b, float x) { return 1. - smoothstep(a, b, x); }
  varying vec3 vNormal, vView, vColor, vGlow, vShape; varying float vTri, vOpen;
  void main() {
    vec3 n = normalize(vNormal), v = normalize(vView), k = normalize(vec3(-.42, .78, .62)), h = normalize(k + v), r = reflect(-v, n);
    float nv = max(dot(n, v), 0.), nh = max(dot(n, h), 0.), soft = max((dot(n, k) + .28) / 1.28, 0.);
    float window1 = smoothstep(.42, .6, r.y) * fall(.35, .75, abs(r.x + .15)) * mix(fall(.85, .98, r.y), smoothstep(-.5, 0., r.z), min(1., uGloss * 5.));
    float back = max(dot(n, normalize(vec3(.75, .15, -.55))), 0.);
    vec3 lit = uKey * soft * soft * 1.75 + uFill * (.55 + .45 * n.y) * .5 + uFront * (.3 + .7 * nv);
    // Loose blocks are like coloured glass: the less light, the deeper their own colour.
    vec3 c = vColor * lit * mix(vec3(1.), 1.45 * mix(vColor / (max(vColor.r, max(vColor.g, vColor.b)) + .001), vec3(1.), smoothstep(-.5, 1.1, lit.g)), uGloss);
    c += uKey * (pow(nh, 70.) * .95 + pow(nh, 9.) * .07 + window1 * (.14 + .3 * uGloss)) * (.35 + .65 * dot(vColor, vec3(.4)) + .15);
    c += uRim * (pow(1. - nv, 3.) * .5 + back * back * .9) * (.25 - .19 * uGloss + vColor * (1. + .3 * uGloss));
    c *= vOpen;
    float line = 1.;
    if (vTri > .01) {
      float in1 = min((vShape.y + 1.) * .5, (1. - vShape.y - 2. * abs(vShape.x)) * .5);
      line = mix(1., mix(.55, 1.5, 1. - smoothstep(.07, .2, in1)), vTri);
    }
    c = c * line + vGlow * line;
    float top = max(c.r, max(c.g, c.b)) + 1e-4;
    c = mix(c * (1. - exp(-top * 1.45)) / top, 1. - exp(-c * 1.45), .3);
    gl_FragColor = vec4(pow(c, vec3(.4545)) * uFade, 1.);
  }
`;

// Fine lines: threads that lead to the pointer among the loose blocks, and arcs of light between cities.
const lineVertex = /* glsl */`
  attribute vec4 from, to, tint;
  uniform vec2 uSize; uniform vec3 uPointer; uniform float uSpeed;
  varying float vAt, vSide; varying vec3 vTint; flat varying float vKind, vSeed;
  ${shared}${tools}
  vec3 along(float u) {
    int k = int(from.w); vec3 p;
    if (to.w > 0.) p = normalize(mix(from.xyz, to.xyz, u)) * ${globeSize.toFixed(2)} * (1.06 + to.w * 4. * u * (1. - u));
    else { vec3 wide = vec3(uSpread, 1., 1.); p = mix(from.xyz * wide, to.w < -1.5 ? to.xyz * wide : mix(to.xyz, uPointer, .8), u); }
    return spin(uScene, spin(uTurn[k], p) + uMove[k]) - vec3(0., 0., uFar);
  }
  void main() {
    vec4 a = projectionMatrix * vec4(along(position.x), 1.), b = projectionMatrix * vec4(along(position.x + .02), 1.);
    vec2 dir = normalize((b.xy / b.w - a.xy / a.w) * uSize + 1e-5), out1 = vec2(-dir.y, dir.x);
    a.xy += out1 * position.y * (to.w > 0. ? 4. : 1.7) * 2. / uSize * a.w;
    gl_Position = a; vAt = position.x; vSide = position.y; vTint = tint.rgb * uShow[int(from.w)]; vKind = to.w; vSeed = tint.w;
  }
`;
const lineFragment = /* glsl */`
  uniform float uFlow, uSpeed, uTime; varying float vAt, vSide; varying vec3 vTint; flat varying float vKind, vSeed;
  ${tools}
  // Which stretches of a slow line are there. Whole numbers only, so every pixel of a stretch agrees.
  float there(float cell, float turn) { return smoothstep(-.08, .08, mix(.42, 1.1, uSpeed) - chance(cell + floor(vSeed * 20. + .5) * 37. + turn * 11.)); }
  float broken(float turn) {
    float at = vAt * 26., cell = floor(at), f = fract(at);
    return mix(there(cell, turn), f < .5 ? there(cell - 1., turn) : there(cell + 1., turn), .5 * (f < .5 ? fall(0., .3, f) : smoothstep(.7, 1., f)));
  }
  void main() {
    float d = abs(vSide), a, hot = 0.;
    if (vKind <= 0.) a = fall(.2, 1., d) * smoothstep(0., .08, vAt) * fall(.5, .96, vAt) * (.34 + .14 * sin(uTime * .5 + vSeed * 9.));
    else {
      float seed = vSeed, on = smoothstep(seed - .12, seed + .02, uSpeed * .82 + .24), beat = uFlow * .8 + seed * 7.;
      float parts = mix(broken(floor(beat)), broken(floor(beat) + 1.), smoothstep(.55, 1., fract(beat)));
      float run = fract(uFlow * (.8 + seed * .5) + seed * 5.3), gone = fract(run - vAt), tail = exp(-gone * mix(16., 4.6, uSpeed)) * smoothstep(0., .02, gone);
      float more = fract(run + .5), gone2 = fract(more - vAt); tail += uSpeed * exp(-gone2 * 6.5) * smoothstep(0., .02, gone2);
      hot = on * uSpeed * fall(0., .9, d) * (exp(-gone * 34.) * smoothstep(0., .02, gone) + .7 * exp(-gone2 * 34.) * smoothstep(0., .02, gone2));
      float ends = smoothstep(0., .04, vAt) * fall(.96, 1., vAt);
      a = on * (fall(.1, .45, d) * mix(.2, .28, uSpeed) * parts + fall(0., 1., d) * tail * 1.5 * mix(.3 + .7 * parts, 1., uSpeed)) * mix(.4, 1., ends);
    }
    gl_FragColor = vec4(vTint * a + (vTint * .4 + .5 * length(vTint)) * hot, 0.);
  }
`;

// Soft light: drifting specks with short streaks, near ones out of focus, plus halos and pools of light.
const softVertex = /* glsl */`
  attribute vec4 spot, tint, kind; varying vec2 vUv, vHalf; varying vec3 vTint; varying float vBlur;
  uniform float uLights, uAspect, uFlow, uSpeed; ${shared}${tools}${words}
  void main() {
    vec3 v, c = tint.rgb * tint.a; float size = spot.w; int k = int(kind.x); vUv = position.xy; vBlur = 1.; vHalf = vec2(0.);
    if (kind.y < .5) {
      vec3 box = vec3(4.2 * max(1., uAspect * .72), 2.9, 1.), p = spot.xyz; float near = kind.w, pace = .05 + .1 * near + .06 * kind.z;
      vec2 go = vec2(-pace, uRush * (.25 + .5 * near));
      p.x -= uTime * pace; p.y += uPlace * (.7 + 1.6 * near) + .06 * sin(uTime * .4 + kind.z * 20.);
      p.xy = mod(p.xy + box.xy, box.xy * 2.) - box.xy;
      v = spin(uScene, p) - vec3(0., 0., uFar); c *= 1. - words(projectionMatrix * vec4(v, 1.));
      vec2 dir = normalize(go); float len = size * (1.6 + 3.2 * kind.z) * (1. + length(vec2(0., go.y)) * 2.2), wide = size, blur = size * (.35 + 3.4 * near * near);
      vec2 half1 = vec2(len, wide), ext = half1 + blur;
      vec2 q = position.xy * ext; v.xy += dir * q.x + vec2(-dir.y, dir.x) * q.y;
      vUv = q; vHalf = half1; vBlur = blur;
      c *= (.45 + .3 * sin(uTime * (.4 + kind.z) + kind.z * 30.)) * fall(box.x * .82, box.x, abs(p.x)) * mix(.45, 1., uShow[0]) / (1. + 1.4 * near + length(go) * .25);
    } else {
      vec3 p = spot.xyz, out1 = vec3(0.);
      if (kind.z >= 0.) c *= kind.z > 8.5 ? 1. - uLights : kind.z > 7.5 ? uLights : 1. - smoothstep(kind.z / 8., (kind.z + .85) / 8., 1. - uLights);
      if (k == 0) p.x *= uSpread;
      // Cards that lie on the ground, on the front wall or on the side wall; the others look at the camera.
      if (kind.y > 1.5) {
        vec2 q = position.xy * size;
        if (kind.y < 2.5) p += vec3(q.x, 0., q.y); else if (kind.y < 3.5) { p += vec3(q, 0.); out1 = vec3(0., 0., 1.); } else { p += vec3(0., q.y, -q.x); out1 = vec3(1., 0., 0.); }
      }
      if (kind.w > -.5) { p = spin(uTurn[k], p); out1 = spin(uScene, spin(uTurn[k], out1)); }
      p += uMove[k];
      if (kind.w > .5) {
        // A city lights up as a light arrives on the route it belongs to.
        float route = kind.w - 1., run = fract(uFlow * (.8 + route * .5) + route * 5.3), on = smoothstep(route - .12, route + .02, uSpeed * .82 + .24);
        c *= smoothstep(-.05, .3, spin(uScene, normalize(p)).z) * (1. + 3. * on * exp(-run * 7.) * smoothstep(0., .04, run));
      }
      v = (kind.w < -.5 ? p : spin(uScene, p)) - vec3(0., 0., uFar);
      if (kind.y < 1.5) v.xy += position.xy * size; else if (kind.y > 2.5) c *= smoothstep(.1, .5, dot(out1, normalize(-v)));
      c *= uShow[k]; vBlur = kind.w < -.5 ? -2. : -1.;
    }
    vTint = c; gl_Position = projectionMatrix * vec4(v, 1.);
  }
`;
const softFragment = /* glsl */`
  varying vec2 vUv, vHalf; varying vec3 vTint; varying float vBlur;
  void main() {
    float a;
    if (vBlur < 0.) { float d = min(1., dot(vUv, vUv)); a = (1. - d) * (1. - d) * exp(-d * 2.2); if (vBlur < -1.5) a *= smoothstep(.12, .32, d); }
    else { float r = min(vHalf.x, vHalf.y) * .8; vec2 q = abs(vUv) - vHalf + r; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; a = 1. - smoothstep(-vBlur, vBlur, d); }
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5) - .5;
    vec3 c = vTint * a;
    gl_FragColor = vec4(c + grain * .0039 * min(c * 400., 1.), 0.);
  }
`;

// A rounded box. position holds the corner each vertex belongs to and normal its direction, so the shader can make
// any size and any roundness, up to a ball. flat is the same corner cut with as few faces as possible.
function blockShape(fine) {
  const steps = [];
  for (const s of [-1, 1]) for (let i = 0; i <= fine; i++) steps.push([s, s < 0 ? fine - i : i]);
  const place = [], out = [], flat = [], index = [], side = steps.length;
  const turned = (axis, dir, a, b) => { const n = [0, 0, 0]; n[axis] = dir; n[(axis + 1) % 3] = a; n[(axis + 2) % 3] = b; const l = Math.hypot(...n); return n.map((v) => v / l); };
  for (let axis = 0; axis < 3; axis++) for (const dir of [-1, 1]) {
    const first = place.length / 3;
    for (const [sv, iv] of steps) for (const [su, iu] of steps) {
      const p = [0, 0, 0], a = iu / fine, b = iv / fine;
      p[axis] = dir; p[(axis + 1) % 3] = su; p[(axis + 2) % 3] = sv;
      place.push(...p); out.push(...turned(axis, dir, su * Math.tan(a * Math.PI / 4), sv * Math.tan(b * Math.PI / 4)));
      flat.push(...blend(blend(turned(axis, dir, 0, 0), turned(axis, dir, su, 0), a), blend(turned(axis, dir, 0, sv), turned(axis, dir, su, sv), a), b));
    }
    for (let j = 0; j < side - 1; j++) for (let i = 0; i < side - 1; i++) {
      const a = first + j * side + i, b = a + 1, c = a + side, d = c + 1;
      index.push(...(dir > 0 ? [a, b, d, a, d, c] : [a, d, b, a, c, d]));
    }
  }
  return { place: new BufferAttribute(new Float32Array(place), 3), out: new BufferAttribute(new Float32Array(out), 3), flat: new BufferAttribute(new Float32Array(flat), 3), index: new BufferAttribute(new Uint16Array(index), 1) };
}
function instanced(base, index, lists, count) {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', base); g.setIndex(index); g.instanceCount = count;
  for (const [name, rows] of Object.entries(lists)) g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(rows.flat()), 4));
  return g;
}
function makeLines() {
  const spots = [], index = [], n = 36, rnd = dice(3), from = [], to = [], tint = [];
  for (let i = 0; i <= n; i++) { spots.push(i / n, -1, 0, i / n, 1, 0); if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); }
  const starts = [[-2.3, -0.8, 0.6], [-1.35, 0.85, 0], [0.8, -0.1, 0], [0.4, -1.1, 0.5], [2.6, -1.4, -0.4], [3.3, 1.6, -1.2], [-3.8, 0.7, -1], [-5, 2.4, -1.5], [-5, 1.5, -2], [-5, 0.2, -1.6], [5, -2, -1.5], [4.6, 0.6, -2], [-0.6, -3, -1], [1.6, 3, -1.8]];
  for (const s of starts) { from.push([...s, 0]); to.push([rnd() - 0.5, rnd() * 0.8 - 0.4, -0.4, -1]); tint.push([...blend(light.soft, light.violet, 0.25), rnd()]); }
  for (let i = 0; i < 6; i++) { const y = rnd() * 5 - 2.5; from.push([-6, y, -2.4 + rnd(), 0]); to.push([6, y + rnd() * 5 - 2.5, -2 + rnd(), -2]); tint.push([...blend(light.soft, light.violet, 0.4).map((v) => v * 0.6), rnd()]); }
  routes.forEach(([a, b], i) => {
    const p = onGlobe(...cities[a], 1), q = onGlobe(...cities[b], 1), wide = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    from.push([...p, 2]); to.push([...q, 0.08 + 0.13 * wide]); tint.push([...blend(blend(light.rose, light.apricot, (i % 5) / 4), light.text, 0.12), i / routes.length]);
  });
  return instanced(new BufferAttribute(new Float32Array(spots), 3), index, { from, to, tint }, from.length);
}
function makeSoft(quality) {
  const spot = [], tint = [], kind = [], rnd = dice(8), count = Math.round(130 * mix(0.55, 1, quality));
  const put = (p, size, color, alpha, shape, type, lamp = -1, last = 0) => { spot.push([...p, size]); tint.push([...color, alpha]); kind.push([shape, type, lamp, last]); };
  for (let i = 0; i < count; i++) {
    const near = i < count * 0.09 ? 0.6 + rnd() * 0.4 : rnd() * 0.35, tone = [light.violet, light.violet, light.indigo, light.apricot, light.rose][Math.floor(rnd() * 5)];
    put([(rnd() * 2 - 1) * 9, (rnd() * 2 - 1) * 2.9, mix(-2.2, 2.4, near)], mix(0.008, 0.04, rnd() ** 3) + near * near * 0.035, blend(tone, light.text, 0.12), 1.5, 0, 0, rnd(), near);
  }
  // Behind each loose slab a glow of its own colour.
  [[light.apricot, 0.3], [light.rose, 0.2], [light.violet, 0.2], [light.violet, 0.2], [light.indigo, 0.55], [light.apricot, 0.24], [light.indigo, 0.4], [light.rose, 0.16]].forEach(([tone, a], i) => put([groups[i][0], groups[i][1], groups[i][2] - 0.7], i === 2 ? 1.9 : 1.55, tone, a, 0, 1));
  put([0, 0.1, -1.4], 3, light.indigo, 0.55, 1, 1); put([0.1, -0.86, 0.4], 2.9, light.indigo, 0.75, 1, 2); put([0, 0.2, -0.75], 1.5, light.violet, 0.3, 1, 1);
  // The globe's light lies straight behind it and is hollow, so none of it shines through the cracks.
  put([0, 0, -1.7], 2.75, light.violet, 1.7, 2, 1, -1, -1); put([0, 0, -1.7], 3.6, light.indigo, 0.9, 2, 1, -1, -1);
  cities.forEach((c, i) => {
    const last = routes.findIndex((r) => r[1] === i), route = last < 0 ? routes.findIndex((r) => r[0] === i) : last;
    put(onGlobe(...c, globeSize + 0.12), 0.16, light.apricot, 0.45, 2, 1, -1, 1 + route / routes.length);
  });
  put([0, 0, -1.8], 2.8, light.rose, 0.2, 3, 1, 8); put([0, -1.02, 0.3], 2.7, blend(light.rose, light.violet, 0.5), 0.14, 3, 2, 8); put([0, 0.1, -1.8], 2.6, light.indigo, 0.4, 3, 1, 9);
  lamps.forEach((l, i) => { const side = l.face === 'side', at = lampPlace(l, side ? 0.12 : 0.18); if (side) at[2] += 0.05;
    put(at, 0.32 + l.w, light.apricot, l.door ? 0.16 : 0.32, 3, l.face === 'front' ? 3 : 4, i); });
  put([0, 0.1, -1.3], 2.7, blend(light.violet, light.rose, 0.2), 0.3, 4, 1);
  // The brain's outline glows outwards: hot below and on one side, violet on the other.
  outline(26).forEach(({ p, x, y }) => {
    const side = clamp((-0.6 * x - 0.8 * y) * 0.5 + 0.5), tone = side < 0.45 ? blend(light.violet, light.rose, side / 0.45) : blend(light.rose, light.apricot, clamp((side - 0.4) / 0.2));
    put(p, 0.34, tone, mix(0.1, 0.3, side), 4, 1); put(p, 0.8, tone, mix(0.02, 0.085, side), 4, 1);
  });
  return instanced(new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3), [0, 1, 2, 0, 2, 3], { spot, tint, kind }, spot.length);
}

// Light for each thing: the main light, the light from below and behind, and the glow along its outline.
const moods = [
  { key: blend(light.text, light.violet, 0.08), fill: light.indigo, rim: light.violet, edge: light.violet, line: 0.012, front: 0.3 },
  { key: blend(light.text, light.indigo, 0.25), fill: light.indigo, rim: blend(light.indigo, light.violet, 0.4), edge: light.indigo, line: 0.1, front: 0.05 },
  { key: blend(light.text, light.violet, 0.2), fill: light.indigo, rim: blend(light.violet, light.rose, 0.4), edge: blend(light.violet, light.rose, 0.45), line: 0.7, front: 0.05 },
  { key: blend(light.text, light.apricot, 0.3).map((v) => v * 0.62), fill: blend(light.indigo, light.rose, 0.4), rim: blend(light.rose, light.apricot, 0.4), edge: light.rose, line: 0.03, front: 0 },
  { key: blend(light.text, light.violet, 0.12).map((v) => v * 0.85), fill: light.indigo, rim: light.rose, edge: ember, line: 1.5, front: 0.1 },
];
// The house by night: a little cool light from above and a thin violet outline.
const night = { key: blend(light.text, light.indigo, 0.6).map((v) => v * 0.2), fill: light.indigo.map((v) => v * 0.45), rim: blend(light.indigo, light.violet, 0.7), edge: new Vector4(...light.violet, 0.3) };

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), part = new Quaternion();
const lean = (q, x, y, z = 0) => q.setFromAxisAngle(X, x).multiply(part.setFromAxisAngle(Z, z)).multiply(part.setFromAxisAngle(Y, y));
const tint = (to, a, b, t) => to.set(mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t));

// The stream between two things. arms: how many, how far round each winds, how far it turns on the way, where it starts.
// room: inner radius, how much wider it gets, how deep it is, how loose. plane: which way it lies. from: its middle.
const stream = (arms, room, plane, from = [0, 0, 0], swing = 1) => ({ arms: new Vector4(...arms), room: new Vector4(...room), plane: lean(new Quaternion(), ...plane), from: new Vector3(...from), swing });
const streams = {
  // Two winding arms.
  '01': stream([2, 5.6, 3, -2.6], [0.6, 1.5, 0, 0.9], [0.9, 0, 0.32]),
  // A flat ring that becomes the middle of the globe.
  '12': stream([1, 6.28, 4.2, 0.4], [1.62, 0.12, 0, 1], [0.3 - Math.PI / 2, 0.32, 0], [0, 0, 0], 0.7),
  // One ribbon that climbs in two wide, open turns and settles down as the house.
  '23': stream([1, 9.4, -4.5, 4], [1, 0.35, -3, 0.15], [Math.PI / 2 - 0.5, 0, 0.1], [0, 0.18, 0], -1),
  // A tunnel that enters the brain from the front.
  '34': stream([2, 8.5, 3.6, 0], [0.45, 1, 4, 0.8], [0.22, 0.3, 0], [0, 0.1, 0.9], 0.5),
  // Long ways: a wide, thin sweep.
  far: stream([3, 3.6, -3.4, 0.6], [0.7, 1.6, 0.9, 0.9], [-0.95, 0, -0.45], [0, 0, 0], -0.8),
};
// Going straight, every thing is reached by the stream that was made for it, wherever the blocks come from.
const streamTo = [streams.far, streams['01'], streams['12'], streams['23'], streams['34']], turned = new Vector4();

// The way through the things. Short ways follow the list, long ones fly straight from one thing to another.
// It starts, turns and stops like something with weight: only the push behind it ever changes at once.
class Journey {
  constructor(at) { this.stand(at); }
  stand(at) { this.wanted = at; this.low = Math.min(LAST - 1, Math.floor(at)); this.high = this.low + 1; this.step = at - this.low; this.speed = this.push = 0; }
  left(end) { const off = Math.abs(this.wanted - end); return off <= 1.3 ? off : 1 + Math.abs(this.wanted - Math.round(this.wanted)); }
  move(dt) {
    const { low, high, step, wanted } = this;
    let gap;
    if (high - low === 1 && wanted >= low && wanted <= high) gap = wanted - low - step;
    else {
      // Leave by the nearer end, but rather not backwards.
      const keen = clamp(this.speed * 2, -0.4, 0.4), up = 1 - step + this.left(high), down = step + this.left(low);
      gap = up - keen + (wanted < low ? 0.5 : 0) <= down + keen + (wanted > high ? 0.5 : 0) ? up : -down;
    }
    // Close by it follows the page tightly, longer ways and turns take their time.
    const time = mix(0.32, 1, smooth(span(Math.abs(gap) + Math.max(0, -this.speed * Math.sign(gap)) * 0.17, 0.1, 1))) * (high - low > 1 ? 1.2 : 1)
      * mix(1, 0.74, smooth(span(-this.speed * Math.sign(gap), 0, 0.8)));
    this.push += (60 * gap / time ** 3 - 36 * this.speed / time ** 2 - 9 * this.push / time) * dt;
    this.speed += this.push * dt; this.step += this.speed * dt;
    if (gap > 0 && this.step >= 1 && this.left(high) > 1e-3) this.pass(high, this.step - 1, true);
    else if (gap < 0 && this.step <= 0 && this.left(low) > 1e-3) this.pass(low, -this.step, false);
  }
  // Through a finished thing and on to the next, at the same pace.
  pass(from, over, rising) {
    const off = this.wanted - from, to = Math.abs(off) <= 1.3 ? from + Math.sign(off) : Math.round(this.wanted), up = to > from;
    if (up !== rising) { this.speed = -this.speed; this.push = -this.push; }
    this.low = Math.min(from, to); this.high = Math.max(from, to); this.step = up ? over : 1 - over;
  }
}

const kept = new Map(); // What was built for to() once is kept, so the next time it stands at once.
const pulseStarts = [[-1.2, 0.1, 0.8], [0.9, -0.3, 0.9], [-0.2, 1, 0.5]];

// at: a number is a place on the way through all things, for go(). A name ('brain') is one thing, for to(): its blocks come
// flying out of the dark, and only then are the other things made. alone: there will never be another one.
// Whoever uses names and to() brings Straight from straight.js, and for lights in the brain mountMarks from marks.js.
export function mountBlocks(stage, el, { quality = 1, at = 0, alone = false, Straight = null, mountMarks = null } = {}) {
  if (!stage) return { go() {}, to() {}, near: () => 1, set() {}, pulse() {}, rest() {}, marks: { set() {}, begin() {}, at: () => null, where: () => null, toFront: () => null, spots: () => ({}) }, remove() {} };
  const count = Math.round(5000 * clamp(quality, 0.3, 1.2)), scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, 0.1, 40);
  const smoothOnes = blockShape(2), quickOnes = quality > 0.7 ? smoothOnes : blockShape(1), sets = [], pairs = [];
  let ground = null; // For each block of the brain, which lights shine on it.

  // Things are built in small bites between frames; one that is needed at once is finished at once.
  const work = [], fill = (i, value) => { sets[i] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, new InstancedBufferAttribute(v, 4)])); work[i] = null; };
  const bite = (i) => {
    const id = `${order[i]} ${count}`, old = kept.get(id);
    if (old) return fill(i, old);
    const { value, done } = (work[i] ??= shapeSteps(order[i], count)).next();
    if (done) { if (straight) kept.set(id, value); fill(i, value); }
  };
  const made = (i) => { while (!sets[i]) bite(i); return sets[i]; };
  const pair = (low, high, block) => {
    const id = low * 5 + high + (block === quickOnes ? 25 : 0);
    if (pairs[id]) return pairs[id];
    const g = new InstancedBufferGeometry(), a = made(low), b = made(high);
    g.setAttribute('position', block.place); g.setAttribute('normal', block.out); g.setAttribute('cut', block.flat); g.setIndex(block.index); g.instanceCount = count;
    for (const k of ['place', 'size', 'turn', 'paint', 'about']) { g.setAttribute(k + 'A', a[k]); g.setAttribute(k + 'B', b[k]); }
    if (ground && (low === 4 || high === 4)) g.setAttribute('lampsBy', ground);
    return pairs[id] = g;
  };

  const many = (n, make) => Array.from({ length: n }, make);
  const u = {
    uTurn: { value: many(5, () => new Quaternion()) }, uMove: { value: [[0, 0, 0], [0, 0.12, 0], [0, 0, 0], [0.05, 0.02, 0], [0.02, 0.2, 0]].map((v) => new Vector3(...v)) }, uShow: { value: [1, 0, 0, 0, 0] }, uSpot: { value: groups.map((v) => new Vector3(...v)) }, uSpread: { value: 1 },
    uArms: { value: null }, uRoom: { value: null }, uPlane: { value: null }, uFrom: { value: null }, uSwing: { value: 1 }, uFront: { value: 0 }, uGloss: { value: 0 }, uHand: { value: 0 }, uCut: { value: 0 }, uRimSide: { value: [new Vector3(...light.violet), new Vector3(...light.rose)] },
    uScene: { value: new Quaternion() }, uFar: { value: 7 }, uTime: { value: 0 }, uRush: { value: 0 }, uPlace: { value: 0 },
    uA: { value: 0 }, uB: { value: 1 }, uStep: { value: 0 }, uCount: { value: count }, uPage: { value: 0 }, uLights: { value: 1 }, uNudge: { value: 0 }, uRay: { value: new Vector3(0, 0, -1) },
    uPageAt: { value: new Vector3(pageAt[0], pageAt[1] - 0.72, pageAt[2] + 0.1) }, uPageMove: { value: new Vector3() }, uPageTurn: { value: new Quaternion() },
    uPulse: { value: many(3, () => new Vector4(0, 0, 0, 0)) }, uPulseTone: { value: new Vector3(...light.rose) }, uLamp: { value: new Vector3(...light.apricot) },
    uEdge: { value: moods.map((m) => new Vector4(...m.edge, m.line)) }, uHot: { value: new Vector3() },
    uKey: { value: new Vector3() }, uFill: { value: new Vector3() }, uRim: { value: new Vector3() },
    uFree: { value: 0 }, uBorn: { value: 1 }, uHome: { value: 1 }, uLit: { value: new Float32Array(spotCount) }, uDust: { value: [light.violet, blend(light.indigo, light.violet, 0.35), blend(light.apricot, light.rose, 0.35)].map((c) => new Vector3(...c)) },
    uSize: { value: [1, 1] }, uPointer: { value: new Vector3() }, uSpeed: { value: 0.5 }, uFade: { value: 1 }, uFlow: { value: 0 }, uAspect: { value: 1 },
    uBeside: { value: new Vector4() }, uMid: { value: [0, 0] }, uLines: { value: [0, 1] }, uStands: { value: 0 }, uWords: { value: 1 },
  };
  const over = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor };
  const first = Straight ? order.indexOf(at) : -1, has = (i) => Boolean(sets[i]);
  let way = first < 0 ? new Journey(at) : new Straight(first, has), straight = first >= 0, born = !straight;
  const paintBlocks = (defines) => new ShaderMaterial({ uniforms: u, vertexShader: blockVertex, fragmentShader: blockFragment, blending: NoBlending, ...(defines && { defines }) });
  const solid = new Mesh(straight ? new InstancedBufferGeometry() : pair(way.low, way.high, way.low ? quickOnes : smoothOnes), paintBlocks(straight && { STRAIGHT: 1 }));
  const lines = new Mesh(makeLines(), new ShaderMaterial({ uniforms: u, vertexShader: lineVertex, fragmentShader: lineFragment, side: 2, ...over }));
  const soft = new Mesh(makeSoft(quality), new ShaderMaterial({ uniforms: u, vertexShader: softVertex, fragmentShader: softFragment, side: 2, ...over }));
  [solid, lines, soft].forEach((m, i) => { m.frustumCulled = false; m.renderOrder = i; scene.add(m); });

  const rush = new Spring(0, { time: 0.45 }), tiltX = new Spring(0, { time: 0.9, bounce: 0.15 }), tiltY = new Spring(0, { time: 0.9, bounce: 0.15 });
  const handX = new Spring(0, { time: 0.4 }), handY = new Spring(0, { time: 0.4 }), nudge = new Spring(0, { time: 0.8, bounce: 0.1 }), hand = new Spring(0, { time: 1.2 }), fade = new Spring(1, { time: 0.5 });
  const dials = { page: new Spring(0, { time: 0.9, bounce: 0.12 }), speed: new Spring(0.5, { time: 1.2 }), lights: new Spring(1, { time: 0.6 }), x: new Spring(0, { time: 0.3 }), y: new Spring(0, { time: 0.8 }), zoom: new Spring(1, { time: 0.8 }),
    turn: new Spring(0, { time: 0.5 }), nod: new Spring(0, { time: 0.5 }), light: new Spring(1, { time: 0.9 }) };
  const springs = Object.values(dials);
  let flow = 0, clock = calm ? 6 : 0, sky = straight ? 0 : at, handAtX = 0, handAtY = 0, still = 1, turnPulse = 0, stopped = false, hidden = !straight;

  // Resting is allowed by rest() and comes after four quiet seconds: time in here runs slower and slower and stands still.
  const pace = new Spring(1, { time: 1.6 }), arrive = new Spring(born ? 1 : 0, { time: 0.9 });
  let mayRest = false, quiet = 0, resting = false, marks = null, bites = 0, heavy = false, before = 0;
  const stir = () => { quiet = 0; resting = false; };
  const spot = (box) => [clamp((((pointer.x + 1) / 2) * innerWidth - box.left) / box.width * 2 - 1, -1.3, 1.3), clamp(1 - (((1 - pointer.y) / 2) * innerHeight - box.top) / box.height * 2, -1.3, 1.3)];
  const settled = () => still > 1 && !marks?.busy && way.still !== false && arrive.still && fade.still && springs.every((s) => s.still) && !u.uPulse.value.some((p) => p.w);
  // The first thing is made in small bites too. Then its blocks come out of the stream.
  function begin() {
    // Two bites a picture, so that the page around it keeps moving smoothly.
    if (!has(way.wanted)) { if (bites++ < 2 || window.beekoManual) bite(way.wanted); return; }
    born = true; way.stand(way.wanted);
    if (calm) { fade.jump(0); arrive.jump(1); } else { way.gather(); arrive.to = 1; }
  }

  function move(dt, t, box, light = 1) {
    hidden = !straight && light < 0.003;
    if (hidden) {
      // Nobody sees the blocks: they go straight to where they are wanted, not past everything on the way. Half way
      // between two things they are loose, and either one builds itself from there. A whole thing never just appears.
      const place = calm ? Math.round(way.wanted) : way.wanted;
      if (Math.abs(place - way.low - way.step) > (place % 1 ? 0.2 : 0.6)) way.stand(place);
      for (const d of springs) d.jump(d.to);
    }
    if (!born) return begin();
    if (resting) { const [x, y] = spot(box); if (calm || !pointer.inside || Math.max(Math.abs(x), Math.abs(y)) > 1.1 || Math.hypot(x - handAtX, y - handAtY) < 1e-3) return; stir(); }
    if (mayRest || pace.value < 1) { // Also on the way back to full speed.
      quiet = mayRest && settled() ? quiet + dt : 0;
      pace.to = quiet > 4 ? 0 : 1; pace.tune(pace.to ? 0.5 : 1.6); pace.move(dt);
      if (!pace.to && pace.still) { pace.jump(0); resting = true; }
    }
    marks?.move(dt, way.near?.(4) ?? 0);
    dt *= clamp(pace.value);
    arrive.move(dt);
    for (const d of springs) d.move(dt);
    if (calm) {
      // No travel: fade out, change, fade in. Without a graphics card one picture can take seconds, so there it changes at once.
      const goal = Math.round(way.wanted), here = Math.round(way.low + way.step);
      fade.to = goal === here ? 1 : 0; if (heavy) fade.jump(fade.to); else fade.move(dt);
      if (goal !== here && fade.value < 0.02) way.stand(goal);
    } else {
      way.move(dt); clock += dt;
      rush.to = way.speed; rush.move(dt); sky += rush.value * dt;
    }
    flow += dt * mix(0.08, 1.05, dials.speed.value ** 2) * (calm ? 0 : 1);
    const [x, y] = spot(box);
    const live = pointer.inside && !calm, shift = Math.hypot(x - handAtX, y - handAtY);
    handAtX = x; handAtY = y;
    still = shift > 1e-4 ? 0 : still + dt;
    handX.to = live ? x : 0; handY.to = live ? y : 0; handX.move(dt); handY.move(dt);
    tiltX.to = live ? clamp(y, -1, 1) : 0; tiltY.to = live ? clamp(x, -1, 1) : 0; tiltX.move(dt); tiltY.move(dt);
    nudge.to = live && Math.abs(x) < 1.1 && Math.abs(y) < 1.1 ? mix(1, 0.3, smooth(span(still, 0.6, 2.4))) : 0; nudge.move(dt); hand.to = live ? 1 : 0; hand.move(dt);
    for (const p of u.uPulse.value) if (p.w > 0) p.w = p.w > 4.6 ? 0 : p.w + dt * 1.7;
    if (alone || !straight) return; // On the way through all things they are built further below, also while nobody looks.
    // Build what is still to come, the nearest first, one bite per step.
    if (!has(way.wanted)) return bite(way.wanted);
    for (let far = 0; far < 5; far++) { const i = (way.high + far) % 5; if (!sets[i]) { bite(i); break; } }
  }

  const v1 = new Vector3(), q1 = new Quaternion(), q2 = new Quaternion(), hot = moods.map((m) => blend(m.rim, light.apricot, 0.5)), houseEdge = u.uEdge.value[3], dayEdge = houseEdge.clone();
  function draw(renderer, box) {
    if (!born) return;
    if (straight && marks) lampsOn();
    const { low, high } = way, step = clamp(way.step), wide = box.width / box.height, t = clock, lights = clamp(dials.lights.value);
    // How far thing i is from standing complete: 0 there, below 0 still to come, above 0 leaving.
    const off = (i) => i === low ? step : i === high ? step - 1 : 1;
    // Phones draw every thing but the loose blocks with fewer faces. The corners change on the way there.
    const plain = low > 0 || step > 0.9995 || quickOnes === smoothOnes;
    solid.geometry = pair(low, high, plain ? quickOnes : smoothOnes);
    u.uA.value = low; u.uB.value = high; u.uStep.value = step; u.uTime.value = t; u.uPlace.value = sky; u.uFlow.value = flow; u.uAspect.value = wide; u.uFade.value = clamp(fade.value);
    u.uRush.value = rush.value; u.uPage.value = dials.page.value; u.uLights.value = lights; u.uSpeed.value = clamp(dials.speed.value); u.uNudge.value = nudge.value; u.uHand.value = clamp(hand.value);
    u.uSize.value[0] = box.width; u.uSize.value[1] = box.height; u.uSpread.value = wide > 1 ? Math.max(1, wide / 1.95) : mix(0.62, 1, smooth(span(wide, 0.5, 1)));
    const s1 = straight ? streamTo[way.trip] : high - low === 1 ? streams[`${low}${high}`] : streams.far;
    u.uArms.value = straight ? turned.copy(s1.arms).setW(s1.arms.w + s1.arms.z * (way.turned - step)) : s1.arms; u.uRoom.value = s1.room; u.uPlane.value = s1.plane; u.uFrom.value = s1.from; u.uSwing.value = s1.swing;
    // Each thing keeps turning a little as the page scrolls past it.
    const turns = u.uTurn.value, nod = dials.nod.value, side = dials.turn.value;
    lean(turns[0], 0.03, -0.1 + 0.35 * off(0));
    lean(turns[1], 0.4 + nod, -0.5 + 0.55 * off(1) + side);
    // The globe swings to and fro over its land and never shows the empty ocean. It is fastest in second 22, when most people get here,
    // or at the start for whoever goes straight.
    lean(turns[2], 0.3 + nod, -0.25 + 1.65 * Math.sin((t - (straight ? 1 : 22)) * 0.055) + 0.9 * off(2) + side, -0.32);
    lean(turns[3], 0.3 + nod, -0.66 + 0.6 * off(3) + side);
    lean(turns[4], 0.06 + nod, 0.34 + 0.5 * off(4) + side);
    for (let i = 0; i < 5; i++) u.uShow.value[i] = smooth(clamp(1 - Math.abs(off(i)) * (i ? 2.1 : 1.7))) * fade.value;
    // The lifted page turns to face the person, whatever way the laptop stands, and floats there.
    const page = u.uPageTurn.value, lifted = dials.page.value;
    q1.copy(turns[1]).invert();
    page.setFromAxisAngle(Y, 0.14 + 0.05 * lifted * Math.sin(t * 0.7)).multiply(q1).multiply(q2.setFromAxisAngle(X, Math.atan2(screen.n[1], screen.n[2]) - 0.08 + 0.03 * Math.sin(t * 0.9 + 1)));
    u.uPageMove.value.set(-0.12, 0.05 + 0.035 * Math.sin(t * 1.1), 1.25).applyQuaternion(q1);
    const a = moods[low], b = moods[high], s = smooth(step), dark = (1 - lights) * (low === 3 || high === 3 ? smooth(clamp(1 - Math.abs(off(3)) * 1.3)) : 0);
    tint(u.uKey.value, a.key, b.key, s).lerp(v1.fromArray(night.key), dark);
    tint(u.uFill.value, a.fill, b.fill, s).lerp(v1.fromArray(night.fill), dark);
    tint(u.uRim.value, a.rim, b.rim, s).lerp(v1.fromArray(night.rim), dark);
    houseEdge.copy(dayEdge).lerp(night.edge, 1 - lights);
    tint(u.uHot.value, hot[low], hot[high], s); u.uFront.value = mix(a.front, b.front, s); u.uGloss.value = low ? 0 : 1 - s;
    u.uCut.value = plain ? 0 : s;
    lean(u.uScene.value, -0.16 * tiltX.value + 0.02 * Math.sin(t * 0.5), 0.26 * tiltY.value + 0.045 * Math.sin(t * 0.37));

    // Loose blocks fill the window, however small the things have to be.
    const loose = low ? 0 : 1 - smooth(step), free = straight ? soften(t, loose) : loose, fit = Math.max(1, 1.12 / wide), zoom = Math.max(0.2, dials.zoom.value);
    const space = mix(fit, mix(1, fit, 0.35) * (straight ? 1.3 : 1), free) / (straight ? zoom : mix(zoom, Math.max(zoom, 0.9), free));
    const far = REACH / Math.sin(FOV * Math.PI / 360) * space;
    u.uFar.value = far; camera.aspect = wide; camera.far = far + 20; camera.updateProjectionMatrix();
    const e = camera.projectionMatrix.elements; e[8] = -dials.x.value * (1 - free); e[9] = -dials.y.value * (1 - free);
    // The words stand opposite the thing, in the lowest 440 points of the window, once it is there. The bar takes the
    // highest 90. While things travel there are no words, and the spare blocks fill the room.
    const aside = Math.hypot(e[8], e[9]) || 1, toX = e[8] / aside, toY = e[9] / aside, stands = low ? Math.max(step, 1 - step) : step;
    u.uBeside.value.set(toX, toY, smooth(span(aside, 0.2, 0.32)) * smooth(span(stands, 0.55, 0.85)), 1.3 * Math.hypot(toX * e[0], toY * e[5]) / far);
    u.uMid.value[0] = -e[8]; u.uMid.value[1] = -e[9]; u.uLines.value[0] = 880 / box.height - 1; u.uLines.value[1] = 1 - 180 / box.height; u.uStands.value = 1 - free;
    u.uWords.value = straight ? 0 : 1; // Who goes straight has no words over the picture.
    v1.set((handX.value + e[8]) / e[0], (handY.value + e[9]) / e[5], -1); u.uPointer.value.copy(v1).multiplyScalar(far); u.uPointer.value.z = -0.2; u.uRay.value.copy(v1).normalize();
    renderer.render(scene, camera);
  }

  // What the whole picture depends on, such as its light, glides from one pair of things to the next, and follows the
  // dial for the light. Whatever glows by itself stays as it is.
  const glides = [], since = { t: 0 }, tones = [u.uKey, u.uFill, u.uRim, u.uHot], brims = moods.map((m) => m.line);
  function soften(t, free) {
    const k = glides.length && !calm ? 1 - Math.exp(-11 * (t - since.t)) : 1, lamp = clamp(dials.light.value, 0, 1.5), come = clamp(arrive.value);
    const hugs = 1 - 0.9 * smooth(span(Math.hypot(dials.turn.value, dials.nod.value), 0.05, 0.4)); // The glow around the brain fits it only from the front.
    let n = 0;
    const glide = (v) => { glides[n] = glides.length > n ? mix(glides[n], v, k) : v; return glides[n++]; };
    since.t = t;
    for (const tone of tones) for (const c of ['x', 'y', 'z']) tone.value[c] = glide(tone.value[c]) * lamp;
    u.uFront.value = glide(u.uFront.value) * lamp; u.uGloss.value = glide(u.uGloss.value);
    // Below nothing, so that the drifting specks come up out of the dark as well.
    for (let i = 0; i < 5; i++) { const v = glide(u.uShow.value[i]) * (i ? lamp : 1) * (i === 4 ? hugs : 1); u.uShow.value[i] = i ? v * come : mix(-0.818, v, come); }
    houseEdge.w *= lamp; for (const i of [0, 1, 2, 4]) u.uEdge.value[i].w = brims[i] * lamp;
    u.uFree.value = clamp(way.free.value); u.uBorn.value = clamp(arrive.value); u.uHome.value = way.to === way.high ? 1 : 0;
    lines.visible = u.uShow.value[0] > 0.01 || u.uShow.value[2] > 0.01;
    return glide(free);
  }
  // From here on there are no neighbours any more: every thing can be reached from every other.
  function goStraight() {
    if (straight || !Straight) return;
    const { low, high, step } = way, old = solid.material;
    way = new Straight(Math.round(low + step), has); straight = true; hidden = false;
    if (step > 1e-3 && step < 1 - 1e-3) Object.assign(way, { from: low, to: high, trip: high, at: step });
    solid.material = paintBlocks({ STRAIGHT: 1 }); old.dispose();
  }
  function lampsOn() {
    if (!has(4) || ground) return;
    ground = marks.stand(sets[4]);
    for (const g of pairs) if (g && (g.attributes.placeA === sets[4].place || g.attributes.placeB === sets[4].place)) g.setAttribute('lampsBy', ground);
  }
  function startMarks() {
    goStraight();
    marks = mountMarks({ scene, uniforms: u, shared: shared + tools, block: quickOnes, pulse: ripple });
    solid.material.defines.MARKS = 1; solid.material.needsUpdate = true;
  }
  const seenFrom = () => { const { left, top, width, height } = el.getBoundingClientRect(); return { left, top, width, height, camera }; };

  // A wave of light that starts at a point and runs through everything. Three at a time.
  function ripple(from) {
    const waves = u.uPulse.value, wave = waves.find((p) => !(p.w > 0)) ?? waves.find((p) => p.w > 4.3);
    return wave?.set(...from, 0.02);
  }

  // Build what is still to come, a bite or two per picture, and not while Beeko gathers at the start. Somebody who jumps
  // far through the page needs it sooner.
  const stopClock = onDraw(() => { const at = performance.now(); heavy = !window.beekoManual && at - before > 200; before = at; });
  const stopBuild = onDraw((t) => {
    // A new picture allows new bites, also when nothing is drawn because nothing changes, as with reduced motion. Otherwise the first thing never got finished.
    if (straight) { bites = 0; if (born) stopBuild(); return; }
    if (t < 1.6 && way.wanted === at) return;
    const aim = Math.ceil(way.wanted), hurry = !sets[aim] || Math.abs(way.wanted - way.low - way.step) > 0.6;
    for (let n = quality * (hurry ? 8 : 2); n > 0; n--) {
      const i = [aim, way.low, way.high, 2, 3, 4, 0, 1].find((i) => !sets[i]);
      if (i === undefined) { stopBuild(); return; }
      bite(i);
    }
  });
  const leave = stage.add({
    el, move, draw, margin: 200, soon: !straight,
    state: () => [way.low, ...[way.step, fade.value, ...springs.map((s) => s.value)].map((v) => v.toFixed(3)), born, marks?.version].join(),
    rests: () => resting,
    warm: (make) => make(scene, camera),
  });
  return {
    // Without movement, a jump through the page arrives at a thing that stands there already.
    go(position) {
      const to = clamp(position, 0, LAST), jump = Math.round(to);
      if (!straight && calm && jump !== Math.round(way.low + way.step) && (hidden || Math.abs(to - way.wanted) > 0.9)) { way.stand(jump); fade.jump(1); }
      way.wanted = straight ? jump : to;
    },
    // Straight to one thing, whatever stands there now: 'loose', 'laptop', 'globe', 'house' or 'brain'.
    to(name) { const i = order.indexOf(name); if (i < 0) return; stir(); goStraight(); way.wanted = i; },
    // true: nothing is going on. After four quiet seconds it comes to a standstill and is not drawn any more, until something changes.
    rest(on = true) { mayRest = on; if (!on) { stir(); pace.tune(0.5).to = 1; } },
    // The lights in the brain. set([{ id, lit, spot?, was? }]) is the whole list each time: lit 1 glows, 0.1 is almost dark, 2 is bright.
    // was: the id it had before, when only its name changed. The first list is simply there, unless begin() was called: what is
    // new later flies in, what is missing goes dark and drops out.
    marks: {
      set(list) { if (!marks) startMarks(); stir(); marks.set(list); },
      begin() { if (!marks) startMarks(); marks.begin(); },
      at: (x, y) => (marks && born ? marks.at(x, y, seenFrom()) : null),
      where: (id) => (marks && born ? marks.where(id, seenFrom()) : null),
      // [turn, nod] for the dials, so that this one faces the person.
      toFront: (id) => marks?.toFront(id) ?? null,
      spots: () => marks?.spots() ?? {},
    },
    // How completely thing i stands right now, 0 to 1. 0 are the loose blocks, 1 the laptop, 2 the globe, 3 the house, 4 the brain.
    near(i) { if (straight) return born ? way.near(i) * clamp(fade.value) : 0; const off = i === way.low ? way.step : i === way.high ? 1 - way.step : 1; return clamp(1 - Math.abs(off)) * clamp(fade.value); },
    // What nobody sees yet is set at once, so the first picture is right and nothing slides into place.
    set(name, value) { if (dials[name]) { if (dials[name].to !== value) stir(); if (calm || hidden) dials[name].jump(value); else dials[name].to = value; } },
    pulse() {
      if (calm) return;
      stir();
      // Three at a time. One more takes the place of a wave that has all but faded, or waits for the next call.
      if (ripple(pulseStarts[turnPulse % 3])) turnPulse++;
    },
    remove() {
      if (stopped) return;
      stopped = true; leave(); stopClock(); stopBuild(); marks?.remove();
      for (const g of [...pairs, lines.geometry, soft.geometry]) g?.dispose();
      for (const m of [solid, lines, soft]) m.material.dispose();
      pairs.length = sets.length = 0; scene.clear();
    },
  };
}
