// Beeko: an orb woven from fine lines of light, with two white eyes.
// Three draw calls: the lines, the loose points they break into, and one sheet for the halo and the eyes.
import { BufferAttribute, BufferGeometry, Camera, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, Points, Scene, ShaderMaterial, Vector2, Vector3 } from 'three';
import { calm, clamp, dice, mix, smooth, span, Spring } from './motion.js';
import { pointer, softPointer } from './stage.js';
import { glow, rgb } from './theme.js';

const HISTORY = 40, HEARD_EVERY = 1 / 60, CELLS = 44;

// How each state carries itself. A spring follows every number, so any state can turn into any other.
const states = {
  idle:      { flow: 0.30, wind: 0.10, fold: 1.00, hue: 0.20, light: 1.00, run: 0.0, ripple: 0.3, pulse: 0.3, size: 1.00, lean: 0.00, open: 1.00, wide: 1.00, smile: 0 },
  listening: { flow: 0.40, wind: 0.14, fold: 0.86, hue: 0.30, light: 1.10, run: 0.0, ripple: 1.0, pulse: 0.2, size: 1.06, lean: 0.20, open: 1.14, wide: 1.12, smile: 0 },
  thinking:  { flow: 0.95, wind: 0.80, fold: 1.10, hue: 1.50, light: 1.00, run: 1.0, ripple: 0.1, pulse: 0.1, size: 0.98, lean: -0.08, open: 0.94, wide: 1.00, smile: 0 },
  speaking:  { flow: 0.55, wind: 0.22, fold: 0.95, hue: 0.45, light: 1.10, run: 0.1, ripple: 0.5, pulse: 1.0, size: 1.01, lean: 0.05, open: 1.00, wide: 1.00, smile: 0 },
  happy:     { flow: 0.60, wind: 0.30, fold: 0.90, hue: 0.60, light: 1.18, run: 0.2, ripple: 0.3, pulse: 0.4, size: 1.03, lean: 0.00, open: 1.00, wide: 1.00, smile: 1 },
  asleep:    { flow: 0.10, wind: 0.02, fold: 0.70, hue: 0.05, light: 0.34, run: 0.0, ripple: 0.0, pulse: 0.0, size: 0.97, lean: 0.12, open: 0.00, wide: 1.00, smile: 0 },
};

const common = /* glsl */`
precision highp float;
uniform vec2 uBox, uGaze, uMove;
uniform float uSize, uDot, uHue, uLight, uRibbon, uScatter, uClock, uSquash, uRim, uRimAt, uRimTail;
uniform vec3 uGlow[4];
const float TAU = 6.2831853;
vec3 lightAt(float x) {
  x = clamp(x, 0., 1.) * 3.;
  return x < 1. ? mix(uGlow[0], uGlow[1], x) : x < 2. ? mix(uGlow[1], uGlow[2], x - 1.) : mix(uGlow[2], uGlow[3], x - 2.);
}
// The light that runs round the rim on waking: a short bright head with a tail behind it.
float comet(float round) {
  float behind = fract((round - uRimAt) / TAU);
  return uRim * 1.5 * exp(-behind * uRimTail) * (1. - exp(-behind * behind * 900.));
}
float chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

const shape = common + /* glsl */`
uniform float uStrands, uFlow, uWind, uFold, uRun, uRunAt, uRipple, uPulse, uLean, uHeardAt, uLanding;
uniform float uHeard[${HISTORY}];
struct Spot { vec3 at; float lit; vec3 home; float x; float pale; };

mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// What was heard a little while ago, so sound travels over the lines instead of moving them all at once.
float heard(float ago) {
  float at = clamp(1. + ago * ${HISTORY - 3}. - uHeardAt, 0., ${HISTORY - 1}.);
  int i = int(at);
  float f = fract(at);
  return uHeard[i] * .5 * (1. - f) * (1. - f) + uHeard[min(i + 1, ${HISTORY - 1})] * (.5 + f - f * f) + uHeard[min(i + 2, ${HISTORY - 1})] * .5 * f * f;
}

// A point on the folded ball. s picks the strand from front to back, u runs along it.
Spot ball(float s, float u) {
  float round = TAU * u, down = 3.14159 * mix(.008, .992, s);
  vec3 p = vec3(sin(down) * cos(round), sin(down) * sin(round), cos(down));
  vec3 across = vec3(cos(down) * cos(round), cos(down) * sin(round), -sin(down));
  mat2 nod = turn(.34 + uLean - uGaze.y * .22), look = turn(-.3 - uGaze.x * .28);
  p.yz = nod * p.yz; across.yz = nod * across.yz;
  p.xz = look * p.xz; across.xz = look * across.xz;
  // The creases roll about the line of sight and reach only a little into the depth, so they always cut the outline.
  mat2 roll = turn(uWind);
  vec3 q = vec3(roll * p.xy, p.z), e = vec3(roll * across.xy, across.z);
  float one = 1.9 * q.x + .35 * q.y + .30 * q.z + uFlow, two = 1.05 * q.z - 1.2 * q.x - uFlow * .8 + 1.4;
  float field = 2.3 * q.y + .80 * sin(one) + .44 * sin(two);
  vec3 steep = vec3(0., 2.3, 0.) + .80 * cos(one) * vec3(1.9, .35, .30) + .44 * cos(two) * vec3(-1.2, 0., 1.05);
  float wave = sin(field * 2.);
  // Sound starts on the outline, where the light is, and runs inward to the front and the back.
  float loud = heard(p.z * p.z * .35);
  // A voice cuts deeper into the outline, not into the face.
  float fold = uFold * (1. + uPulse * loud * .5 * (1. - p.z * p.z));
  // The surface slides over itself, so lines bunch into bright edges. It slides across the lines only, never along
  // them, and the slide is measured against the slope: that is what keeps every turn a smooth curve.
  float slope = max(length(steep), 2.), facing = dot(steep, e) / slope;
  p = normalize(p + across * facing * smoothstep(.15, .8, abs(facing)) / slope * min(fold, 1.05) * .31 * smoothstep(0., .35, sin(down)) * sin(field * 4. + 3.3));
  // Sharp where it cuts the outline, a wide shallow valley where it crosses the face, so no line has to turn a corner.
  float face = p.z * p.z, blunt = mix(.012, .42, face), crease = pow(1. - (sqrt(wave * wave + blunt) - sqrt(blunt)), 3.5);
  float r = 1. - mix(.065, .17, pow(1. - face, 3.)) * fold * crease + .022 * fold * sin(field * 1.1 - uFlow * .6);
  r += uPulse * loud * (.10 * wave * wave * (1. - .6 * face) - .03);
  r += uRipple * loud * .035 * sin(down * 17. - uClock * 11.) * smoothstep(0., .5, sin(down));
  float lit = smoothstep(-.75, .85, sin(field * 1.9 + .9 + 1.4 * q.x));
  // Two pale patches low on the front of the ball.
  vec2 left = p.xy - vec2(-.36 + .06 * sin(uFlow * .7), -.42), right = p.xy - vec2(.44, -.34 + .06 * sin(uFlow * .5 + 1.));
  left = turn(.45) * left; right = turn(-.35) * right;
  float pale = (exp(-dot(left * left, vec2(7., 34.))) + .8 * exp(-dot(right * right, vec2(14., 40.)))) * step(0., p.z);
  return Spot(p * r, lit, p * r, 0., pale);
}

// The same strand rolled out into a woven band. Its two halves become two sheets that cross each other.
Spot band(float s, float u) {
  float set = floor(mod(s * uStrands, 4.) * .5);
  float x = abs(4. * u - 2.) - 1., side = (u < .5 ? 0. : 1.) + set * 2.;
  float many = mix(3.4, 7.4, smoothstep(340., 1500., uBox.x)), t = uClock;
  float loud = heard(sqrt(x * x + .012) * .5);
  // Tall and open, low and dense, middling, and small and quick.
  vec4 sheet = side < .5 ? vec4(1., 1., 0., 1.5) : side < 1.5 ? vec4(.36, .74, 2.1, 1.) : side < 2.5 ? vec4(.78, 1.22, 3.7, .7) : vec4(.56, 1.6, 5.2, 1.2);
  float a = x * many * sheet.y + sheet.z, open = pow(s, sheet.w);
  float one = sin(a + s * 1.3 + t * .55) * .78 + sin(a * 1.73 - t * .8 + s * .7) * .30;
  float two = sin(a * .62 + 2.2 - s * 1.1 - t * .42) * .50 + sin(a * 1.9 + t * .9 + s * 1.1) * (.16 + .4 * loud);
  float rest = min(uBox.y * .30, max(uSize * .62, uBox.x * .13)), tall = mix(rest, min(uBox.y * .44, rest * 1.8), clamp(loud * uRibbon, 0., 1.));
  float y = mix(two, one, open) * tall * sheet.x;
  float lit = .35 + .65 * smoothstep(-.6, .9, sin(a * 1.1 + s * 2.4 - t * .5));
  vec3 at = vec3(x * uBox.x * .56 / uSize, y / uSize, .4 * sin(a + s * 3.));
  return Spot(at, lit, at, x, open * smoothstep(.1, .95, abs(one)) * sheet.x);
}

float rolled(float s) { return smoothstep(0., 1., clamp(uRibbon * 1.35 - s * .35, 0., 1.)); }
Spot strandAt(float s, float u) {
  float k = rolled(s);
  if (k <= 0.) return ball(s, u);
  Spot b = band(s, u);
  if (k >= 1.) return b;
  Spot a = ball(s, u);
  return Spot(mix(a.at, b.at, k), mix(a.lit, b.lit, k), a.at, b.x, mix(a.pale, b.pale, k));
}
vec2 onScreen(vec3 p) {
  float near = 1. / (1. - p.z * .16 * (1. - uRibbon));
  return p.xy * vec2(1. - uSquash * .7, 1. + uSquash) * near * uSize + uMove;
}
// Strands let go one after another, a crumb at a time, so every bit of scatter changes the picture.
float letGo(float s, float u) {
  float crumb = mod(floor(u * ${CELLS}. + chance(vec2(s * 311., 7.))), ${CELLS}.);
  return .03 + .38 * abs(fract(u + s * 1.15 + .16) * 2. - 1.) + .28 * chance(vec2(crumb, s * 97.));
}
// 0 while a strand is whole, 1 when it is only drifting points.
float broken(float start) { return clamp((uScatter - start) / .20, 0., 1.); }

// A crumb glows for a moment as it lands in its place.
float landing(float gone) { return 1. + uLanding * .8 * smoothstep(0., .12, gone) * smoothstep(.7, .25, gone); }

vec3 lightOf(Spot spot, float s, float u) {
  float k = rolled(s), rim = clamp(length(spot.home.xy), 0., 1.03), edge = smoothstep(.3, 1., rim);
  float round = atan(spot.home.y, spot.home.x);
  float warm = sin(round * 1. - .5 - uHue) * .6 + sin(round * 2. + uHue * .7 + 1.) * .4;
  float hue = .06 + .58 * edge * edge + .34 * pow(edge, 14.) + .24 * warm * edge;
  float power = (.07 + .58 * edge * edge + .5 * pow(edge, 9.)) * mix(mix(.10, .34, pow(edge, 5.)), 1.12, spot.lit);
  power *= 1. + 1.7 * smoothstep(.45, 0., hue);
  power *= 1. + uRun * (2.2 * pow(.5 + .5 * cos(TAU * u + s * 11. - uRunAt), 8.) - .25);
  // Bright lines have no room to get brighter, so the rest of the ball dims and the head turns nearly white.
  float run = comet(round) * pow(edge, 4.);
  power *= 1. - .4 * uRim;
  vec3 light = pow(lightAt(hue), vec3(mix(1.45, 2., edge * edge))) * power * 1.3;
  // Pale stripes deep inside, where the ball is otherwise dark.
  light += mix(lightAt(hue + .3), vec3(.86, .82, .95), .6) * spot.pale * .95 * (1. - pow(edge, 4.)) * (1. - k);
  float head = run * run * run * (1. - k);
  light = mix(light * (1. + 1.5 * run), vec3(1.25, 1.17, 1.2), head);
  if (k > 0.) {
    float x = spot.x * 1.12;
    float tint = .36 + .20 * sin(x * 3. + s * 1.6 + uHue) + .12 * s;
    float thin = step(mod(floor(s * uStrands), 2.), .5);
    vec3 other = mix(pow(lightAt(tint), vec3(1.25)), vec3(.88, .86, 1.), .85 * spot.pale) * mix(mix(.10, .85, spot.lit * spot.lit), .80, spot.pale) * thin;
    light = mix(light, other, k) * mix(1., smoothstep(1.0, .93, abs(x)), smoothstep(0., .3, k));
  }
  // The innermost rings would read as a target, so they stay dark.
  light *= mix(smoothstep(.06, .52, sin(3.14159 * s)), 1., k);
  return light * uLight;
}
`;

const lineVertex = shape + /* glsl */`
in vec2 at;
in float strand;
out vec4 vLight;
out vec4 vAlong;
void main() {
  float s = strand, u = at.x;
  Spot spot = strandAt(s, u);
  vec2 here = onScreen(spot.at), dir = onScreen(strandAt(s, u + (u < .5 ? .0008 : -.0008)).at) - here;
  dir = dir / max(length(dir), 1e-5);
  float wide = max(uDot * 1.35, .85), half_ = (wide + uDot) * .5;
  here += vec2(-dir.y, dir.x) * at.y * half_ * (u < .5 ? 1. : -1.);
  gl_Position = vec4(here / uBox * 2., 0., 1.);
  float gone = broken(letGo(s, u));
  vLight = vec4(lightOf(spot, s, u) * landing(gone), wide / uDot);
  vAlong = vec4(at.y * half_ / uDot, u * ${CELLS}. + chance(vec2(s * 311., 7.)), .52 * (1. - smoothstep(0., .34, gone)), gone);
}
`;
const lineFragment = /* glsl */`
precision highp float;
in vec4 vLight;
in vec4 vAlong;
out vec4 color;
void main() {
  float cover = clamp((vLight.a + 1.) * .5 - abs(vAlong.x), 0., 1.);
  float off = abs(fract(vAlong.y) - .5);
  // A faint thread stays in the gaps for a while, so a cut never shows as a black hole.
  float crumb = clamp((vAlong.z - off) / max(fwidth(vAlong.y), .02) + .5, 0., 1.) * (1. - smoothstep(.22, .4, vAlong.w));
  cover *= max(crumb, .55 * (1. - smoothstep(.15, .75, vAlong.w)));
  color = vec4(vLight.rgb * cover, 0.);
  color.a = max(color.r, max(color.g, color.b));
}
`;

const pointVertex = shape + /* glsl */`
uniform float uShown, uSharp, uRush, uNear;
in vec2 cell;
in vec3 luck;
out vec3 vLight;
out vec4 vForm;
out float vSize;
// Where a loose point ends up: the closed strands open into wide, slowly turning streams that run off the edges.
vec2 streamAt(float s, float u) {
  float lane = s * 8., in_ = fract(lane) - .5;
  float r = (floor(lane) + .5 + in_ * (.45 + luck.x * .5)) / 8.;
  float a = TAU * u + uClock * mix(.075, .035, r) + 1.2 * r;
  vec2 v = (.045 + .58 * r + (luck.y - .5) * .07) * vec2(cos(a), sin(a));
  v += vec2(.085, .10) * sin(v.yx * vec2(9., 7.) + vec2(s * 2. + uClock * .05, 1.6 - uClock * .04));
  return v * uBox;
}
// Before the first light the points wait close by, in a soft cloud round the place where the ball will be.
vec2 cloudAt(float u) {
  float a = TAU * u + (luck.y - .5) * .6 + uClock * .2, room = min(uBox.x, uBox.y) * .49;
  return min(uSize * 2.1, room) * mix(.02, 1., pow(luck.x, .65)) * vec2(cos(a), sin(a));
}
vec2 pathAt(vec2 from, vec2 to, float go) {
  return uMove + turn(sin(go * 3.14159) * (luck.z - .3) * .8) * (mix(from, to, go) - uMove);
}
void main() {
  float s = cell.x, u = fract((cell.y + .5 - chance(vec2(s * 311., 7.))) / ${CELLS}.);
  float start = letGo(s, u), gone = broken(start), way = clamp((uScatter - start - .02) / (.98 - start), 0., 1.);
  float go = way * way * (3. - 2. * way);
  Spot spot = strandAt(s, u);
  vec2 from = onScreen(spot.at), to = mix(streamAt(s, u), cloudAt(u), uNear), path = pathAt(from, to, go);
  vec2 drift = mix(streamAt(s, u + .004) - streamAt(s, u), vec2(0.), uNear) * 1.1;
  vec2 speed = (pathAt(from, to, go + .01) - path) * 100. * 6. * way * (1. - way) / (.98 - start) * uRush * .045 + drift * go;
  float near = smoothstep(.94, 1., luck.z), big = clamp(sqrt(uBox.x * uBox.y) / 1140., .55, 1.25);
  path += go * near * uGaze * big * 34.;
  gl_Position = vec4(path / uBox * 2., 0., 1.);
  float wide = mix(1.5, max(mix(1.6, 2.7, luck.x) * big, 1.5) + near * mix(8., 20., luck.y) * big, go);
  float long_ = min(length(speed), mix(24., 14., uNear) * big) * (1. - near * .85);
  vec2 along = speed / max(length(speed), 1e-3) * long_ * .5;
  vSize = wide + long_ + uDot * 2.;
  gl_PointSize = vSize * uSharp;
  vec2 far = path / uBox * 2.;
  far *= far; far *= far;
  float border = mix(1., smoothstep(1., .55, mix(sqrt(sqrt(far.x + far.y)), length(path) / min(uBox.x, uBox.y) * 2., uNear)), go);
  vec3 loose = lightAt(.16 + .62 * s + .30 * sin(TAU * u + s * 5. + uHue * .3)) * mix(.6, 2.6, luck.y * luck.y) * mix(1., .34, near);
  loose = mix(loose, vec3(1., .95, .98), step(.93, luck.x) * .5);
  vec3 light = mix(lightOf(spot, s, u) * 2.4 * landing(gone), loose * uLight, go) / (1. + long_ / wide * .45);
  vLight = light * smoothstep(.0, .2, gone) * uShown * border;
  vForm = vec4(along * vec2(1., -1.), wide * .5, near * go);
}
`;
// A dot drawn out into a short streak along the way it is going. Near ones are soft, as if out of focus.
const pointFragment = /* glsl */`
precision highp float;
uniform float uDot;
in vec3 vLight;
in vec4 vForm;
in float vSize;
out vec4 color;
void main() {
  vec2 p = (gl_PointCoord - .5) * vSize;
  float reach = dot(vForm.xy, vForm.xy);
  p -= vForm.xy * clamp(dot(p, vForm.xy) / max(reach, 1e-4), -1., 1.);
  float r = length(p), cover = mix(clamp((vForm.z - r) / uDot + .5, 0., 1.), smoothstep(vForm.z, vForm.z * .35, r), vForm.w);
  color = vec4(vLight * cover, 0.);
  color.a = max(color.r, max(color.g, color.b));
}
`;

const sheetVertex = /* glsl */`
in vec2 at;
uniform vec2 uBox;
out vec2 vAt;
void main() { vAt = at * uBox * .5; gl_Position = vec4(at, 0., 1.); }
`;
const sheetFragment = common + /* glsl */`
uniform float uHalo, uWarm, uBright, uOpen, uWide, uSmile, uEyes, uDrawn;
in vec2 vAt;
out vec4 color;
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 turned(vec3 v) { v.yz = turn(-uGaze.y) * v.yz; v.xz = turn(-uGaze.x) * v.xz; return v; }

// How far a point is from one eye. The eye's place, slant and width come from a ball that turns with the gaze, but the
// eye itself is always a true rounded bar.
float eyeAt(vec2 p, float left) {
  float small = 1. - smoothstep(30., 170., uSize), apart = .258 * (1. + .12 * small) * left;
  vec3 middle = turned(vec3(sin(apart), 0., cos(apart)));
  vec2 up = turned(vec3(0., 1., 0.)).xy;
  float high = length(up);
  up /= high;
  vec2 on = p - middle.xy;
  on = vec2(on.x * up.y - on.y * up.x, dot(on, up)) / ((1. + .4 * small) * mix(1., .90, smoothstep(.1, .8, left * uGaze.x)));
  float narrow = max(middle.z / .967 / high, .64), open = max(uOpen, 0.);
  high = max(high, .86);
  vec2 big = vec2(mix(.135, .092, smoothstep(0., .45, open)) * uWide * narrow, mix(.024, .185 * high, open));
  // A smile first presses the eye flat, then bends the flat line into an arc.
  big = mix(big, vec2(.150 * narrow, .034), smoothstep(0., .5, uSmile));
  // They come and go as a line that is drawn out from its middle.
  big *= vec2(uDrawn, smoothstep(0., .4, uDrawn));
  if (uSmile <= .5) {
    vec2 d = abs(on) - big + min(big.x, big.y);
    return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - min(big.x, big.y);
  }
  float bend = max(smoothstep(.5, 1., uSmile), .02), wide = .125 / bend, reach = max(.150 * narrow * uDrawn - .034, 0.) / wide;
  vec2 bow = vec2(abs(on.x), on.y + wide - .055 * bend), tip = vec2(sin(reach), cos(reach));
  return (tip.y * bow.x > tip.x * bow.y ? length(bow - tip * wide) : abs(length(bow) - wide)) - .034;
}
void main() {
  vec2 p = (vAt - uMove) / uSize / vec2(1. - uSquash * .7, 1. + uSquash);
  vec2 round = vec2(p.x / mix(1., uBox.x / uSize * .5, uRibbon), p.y / mix(1., .62, uRibbon));
  float r = length(round), angle = atan(round.y, round.x);
  float warm = sin(angle - .5 - uHue) * .6 + sin(angle * 2. + uHue * .7 + 1.) * .4;
  float outside = exp(-max(r - .96, 0.) * 6.) * .28, inside = pow(min(r, 1.), 4.);
  float ball = r < .96 ? inside * .28 / .849 : outside;
  float lead = comet(angle);
  ball *= 1. - .3 * uRim;
  float soft = mix(ball, exp(-r * r * 2.6) * .16, smoothstep(0., .45, uRibbon));
  float border = smoothstep(1., .55, length(vAt / uBox * 2.));
  vec3 light = lightAt(mix(.34 + .26 * warm, .34 + .15 * sin(p.x + uHue), uRibbon)) * soft * uHalo * border;
  light += mix(lightAt(.55 + .2 * warm), vec3(1., .86, .9), .45 * lead) * lead * lead * exp(-abs(r - .98) * 7.) * .75 * uHalo * border * (1. - smoothstep(0., .3, uRibbon));
  soft += lead;
  // What is left of the glow when the ball has come apart, so the points float in light and not in nothing.
  vec2 out_ = vAt / uBox * 2.;
  float mist = exp(-dot(out_, out_) * 2.6) * smoothstep(.2, 1., uScatter) * uWarm;
  light += lightAt(.30 + .22 * sin(out_.x * 1.6 + uHue * .5) + .1 * out_.y) * mist * .13 * border;
  soft += mist;
  light += (chance(gl_FragCoord.xy) - .5) / 255. * step(.002, soft);

  float eye = 0., shade = 0.;
  if (uEyes > 0. && dot(p, p) < 1.1) {
    float away = min(eyeAt(p, -1.), eyeAt(p, 1.));
    float soften = max(length(vec2(dFdx(away), dFdy(away))), 1e-4);
    eye = clamp(.5 - away / min(soften, .2), 0., 1.) * uEyes;
    shade = exp(-max(away, 0.) * 7.) * .55 * uEyes * clamp(uOpen + uSmile, .3, 1.) * uDrawn;
  }
  float a = max(max(light.r, max(light.g, light.b)), shade);
  color = mix(vec4(max(light, 0.) * (1. - shade), a), vec4(vec3(.985, .975, 1.) * uBright, 1.), eye);
}
`;

function lineShape(strands, points) {
  const geometry = new InstancedBufferGeometry(), at = new Float32Array((points + 1) * 4), index = [];
  for (let i = 0; i <= points; i++) {
    at.set([i / points, -1, i / points, 1], i * 4);
    if (i < points) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  geometry.setAttribute('at', new BufferAttribute(at, 2));
  geometry.setAttribute('strand', new InstancedBufferAttribute(Float32Array.from({ length: strands }, (_, i) => (i + 0.5) / strands), 1));
  geometry.setIndex(index);
  geometry.instanceCount = strands;
  return geometry;
}
function pointShape(strands) {
  const roll = dice(7), cell = [], luck = [];
  for (let i = 0; i < strands; i++) for (let k = 0; k < CELLS; k++) { cell.push((i + 0.5) / strands, k); luck.push(roll(), roll(), roll()); }
  const geometry = new BufferGeometry();
  geometry.setAttribute('cell', new BufferAttribute(new Float32Array(cell), 2));
  geometry.setAttribute('luck', new BufferAttribute(new Float32Array(luck), 3));
  geometry.setDrawRange(0, cell.length / 2);
  return geometry;
}
function sheetShape() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('at', new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
  geometry.setDrawRange(0, 3);
  return geometry;
}

// Closes in 70 ms, rests, opens in 150 ms. Returns how shut the eye is.
const blinkAt = (t) => (t < 0 || t > 0.25 ? 0 : t < 0.07 ? smooth(t / 0.07) : t < 0.1 ? 1 : 1 - smooth((t - 0.1) / 0.15));
// Seconds: how long a replay takes to come apart, when the last point is home, when the eyes open, when they blink.
const APART = 0.55, HOME = 1.26, OPEN = 1.14, BLINK = 1.54;

export function mountOrb(stage, el, { quality = 1, eyes = true, size = 0.72, seed = 11 } = {}) {
  if (!stage) return { state() {}, level() {}, look() {}, ribbon() {}, scatter() {}, wake() {}, remove() {} };
  const u = {
    uBox: { value: new Vector2(1, 1) }, uMove: { value: new Vector2() }, uGaze: { value: new Vector2() },
    uGlow: { value: glow.map((hex) => new Vector3(...rgb(hex))) }, uHeard: { value: new Float32Array(HISTORY) },
  };
  for (const name of ['Size', 'Dot', 'Sharp', 'Flow', 'Wind', 'Fold', 'Hue', 'Light', 'Run', 'RunAt', 'Ripple', 'Pulse', 'Lean', 'Squash', 'Strands', 'Ribbon', 'Scatter', 'Rush', 'Near', 'Rim', 'RimAt', 'RimTail', 'Clock', 'HeardAt', 'Shown', 'Halo', 'Warm', 'Bright', 'Open', 'Wide', 'Smile', 'Eyes', 'Drawn', 'Landing']) u[`u${name}`] = { value: 0 };

  const paint = (vertexShader, fragmentShader, blendDst) => new ShaderMaterial({
    glslVersion: '300 es', uniforms: u, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, side: 2,
    blending: CustomBlending, blendSrc: OneFactor, blendDst,
  });
  const strands = u.uStrands.value = Math.round(mix(80, 128, quality));
  const lines = new Mesh(lineShape(strands, Math.round(mix(180, 260, quality))), paint(lineVertex, lineFragment, OneMinusSrcColorFactor));
  const points = new Points(pointShape(strands), paint(pointVertex, pointFragment, OneMinusSrcColorFactor));
  const sheet = new Mesh(sheetShape(), paint(sheetVertex, sheetFragment, OneMinusSrcAlphaFactor));
  const parts = [lines, points, sheet], scene = new Scene(), camera = new Camera();
  parts.forEach((part, i) => { part.frustumCulled = false; part.renderOrder = i; scene.add(part); });

  const roll = dice(seed), between = (a, b) => a + (b - a) * roll();
  const now = {}, keys = Object.keys(states.idle);
  for (const key of keys) now[key] = new Spring(states.idle[key], { time: 0.9 });
  now.size.tune(0.7, 0.2); now.lean.tune(0.8, 0.15);
  now.open.tune(0.32, 0.1); now.wide.tune(0.4, 0.2); now.smile.tune(0.42, 0.12);
  const gazeX = new Spring(0, { time: 0.42, bounce: 0.08 }), gazeY = new Spring(0, { time: 0.42, bounce: 0.08 });
  const loud = new Spring(0), ribbon = new Spring(0, { time: 1.1 }), scatter = new Spring(0, { time: 0.22 });
  const lids = new Spring(1, { time: 0.3 }), rim = new Spring(0, { time: 0.16 }), near = new Spring(0, { time: 0.6 });
  const squash = new Spring(0, { time: 0.44, bounce: 0.3 });
  const springs = [...keys.map((key) => now[key]), gazeX, gazeY, loud, ribbon, scatter, lids, rim, near, squash];

  let name = 'idle', clock = 0, flow = 24.7 + (seed - 11) * 2.1, wind = 2 + (seed - 11) * 0.7, hue = 0, runAt = 0, breath = 0, rimAt = 0;
  let glanceX = 0, glanceY = 0, glanceIn = 0.8, blinkIn = 1.6, blinkTime = 9, again = false;
  let told = false, toldX = 0, toldY = 0, seenX = 0, seenY = 0, still = 9, heardIn = 0;
  let crouch = 0, push = 0, height = 0, rise = 0, scatterTo = 0, loose = 0, rush = 0;
  // waking counts seconds and is null when nothing is going on. whole: the ball was there, so light only runs round it.
  let waking = null, whole = false, met = false;

  function chooseGlance() {
    if (name === 'thinking') {
      const side = glanceX > 0 && roll() < 0.6 ? -1 : 1;
      glanceX = side * between(0.36, 0.52); glanceY = between(0.40, 0.52);
      glanceIn = between(1.3, 2.4);
    } else if (name === 'speaking') {
      glanceX = between(-0.16, 0.16); glanceY = between(-0.06, 0.12);
      glanceIn = between(0.7, 1.9);
    } else if (name === 'listening') {
      glanceX = between(-0.07, 0.07); glanceY = between(-0.02, 0.08);
      glanceIn = between(1.2, 2.6);
    } else if (roll() < 0.4) {
      glanceX = between(-0.06, 0.06); glanceY = between(-0.05, 0.05);
      glanceIn = between(1.4, 3.2);
    } else {
      glanceX = (roll() < 0.5 ? -1 : 1) * between(0.22, 0.55); glanceY = between(-0.24, 0.28);
      glanceIn = between(0.9, 2.4);
      if (roll() < 0.3) blinkIn = Math.min(blinkIn, 0.06);
    }
  }
  function aim(dt, box) {
    if ((glanceIn -= dt) <= 0) chooseGlance();
    let x = glanceX, y = glanceY;
    if (name === 'asleep') { x = 0; y = -0.22; }
    else if (name === 'happy') { x = 0; y = 0.06; }
    else if (told) { x = toldX * 0.64; y = toldY * 0.55; }
    else if (pointer.inside && name !== 'thinking') {
      const px = (softPointer.x + 1) / 2 * innerWidth, py = (1 - softPointer.y) / 2 * innerHeight;
      if (Math.hypot(px - seenX, py - seenY) > 1.5) { still = 0; seenX = px; seenY = py; } else still += dt;
      const far = Math.max(box.width, box.height, 500) * 0.5, care = 1 - smooth(span(still, 2.5, 4.5));
      const tx = clamp((px - box.left - box.width / 2) / far, -1, 1), ty = clamp((box.top + box.height / 2 - py) / far, -1, 1);
      const much = name === 'idle' ? 1 : 0.45;
      x = mix(x, tx * 0.62 * much + x * 0.12, care); y = mix(y, ty * 0.5 * much + y * 0.12, care);
    }
    if (calm) { x = name === 'thinking' ? 0.4 : 0; y = name === 'thinking' ? 0.42 : name === 'asleep' ? -0.22 : 0; }
    // The gaze stays inside an oval: in a far corner the outer eye would slip off the ball.
    const over = Math.max(1, Math.hypot(x / 0.62, y / 0.52));
    gazeX.to = x / over; gazeY.to = y / over;
  }
  function blink(dt) {
    blinkTime += dt;
    if (calm || (waking !== null && waking < BLINK) || name === 'asleep' || name === 'happy') return;
    if ((blinkIn -= dt) > 0) return;
    blinkTime = 0;
    again = !again && roll() < 0.22;
    blinkIn = again ? 0.3 : between(1.9, 5.6);
  }
  // One bounce: it crouches with its foot still, pushes off, flies, lands softly. Lengths are in ball radii.
  function bounce(dt) {
    squash.to = 0;
    if (crouch > 0 && height === 0) {
      squash.to = -0.07;
      if ((crouch -= dt) <= 0) push = 0.075;
    } else if (push > 0) { push -= dt; rise += 10 * dt; height += rise * dt; }
    else if (height > 0) {
      rise -= 4.6 * dt; height += rise * dt;
      squash.to = 0.018 * Math.abs(rise);
      if (height <= 0) { squash.speed += rise * 0.38; height = rise = 0; }
    }
  }
  function awaken(dt) {
    if (waking === null) return 0;
    const before = waking;
    waking += dt;
    if (calm) { if (waking > 0.9) waking = null; return 0; }
    lids.to = !whole && waking < OPEN ? 0 : 1;
    rim.to = waking > 0.75 && waking < 1.42 ? 1 : 0;
    if (waking > 0.72) rimAt = Math.PI * (-0.5 - 2.2 * smooth(span(waking, 0.75, 1.75)));
    if (before < BLINK && waking >= BLINK) { blinkTime = 0; blinkIn = 3.2; }
    const gather = whole ? 0 : waking < 0 ? smooth(1 + waking / APART) : 1 - smooth(span(waking, 0, HOME));
    if (waking > 2) waking = null;
    return gather;
  }

  function move(dt, t, box) {
    if (!calm) clock += dt;
    // The ribbon spreads the sound over its whole width, so a sudden voice has to swell there or it shows as a corner.
    loud.tune(mix(loud.to > loud.value ? 0.09 : 0.18, 0.2, clamp(ribbon.value)));
    aim(dt, box); blink(dt);
    const gather = awaken(dt);
    // However far scatter jumps, coming together takes about a second and falling apart half of that, so a jump becomes
    // a burst and not a cut.
    scatter.to += clamp(scatterTo - scatter.to, -1.2 * dt, 2.4 * dt);
    for (let i = 0; i < springs.length; i++) springs[i].move(dt);
    bounce(dt);
    const was = loose;
    loose = Math.max(clamp(scatter.value), gather);
    rush = mix(rush, (loose - was) / dt, 0.2);
    near.to = !whole && waking !== null && waking < HOME ? 1 : 0;
    if (loose < 0.001) near.jump(near.to);
    const go = calm ? 0 : dt;
    flow += go * now.flow.value * (1 + loud.value * now.pulse.value * 1.2);
    wind += go * now.wind.value; hue += go * now.hue.value; runAt += go * 4.2; breath += go * (name === 'asleep' ? 1.1 : 1.7);
    if ((heardIn += dt) >= HEARD_EVERY) {
      heardIn -= HEARD_EVERY;
      const heard = u.uHeard.value;
      heard.copyWithin(1, 0, HISTORY - 1);
      heard[0] = clamp(loud.value);
    }
  }

  function draw(renderer, box) {
    const ratio = renderer.getPixelRatio();
    let apart = loose, rolled = ribbon.value, light = now.light.value, eyesIn = 1, drawn = 1, shown = 1, halo = 1;
    if (waking !== null && !whole) {
      if (calm) light *= halo = eyesIn = smooth(span(waking, 0, 0.8));
      else if (waking >= 0) {
        if (!met) shown = smooth(span(waking, 0, 0.35));
        drawn = smooth(span(waking, OPEN - 0.1, OPEN));
      }
    }
    if (calm) {
      light *= Math.abs(1 - 2 * clamp(rolled)) * (1 - clamp(apart)); halo *= 1 - clamp(apart);
      eyesIn *= 1 - clamp(Math.max(rolled, apart) * 2); rolled = rolled > 0.5 ? 1 : 0; apart = 0;
    }
    const away = Math.max(rolled, apart), stay = 1 - smooth(span(away, 0.02, 0.2));
    const radius = Math.min(box.width, box.height) * size * 0.5, breathing = calm ? 0 : Math.sin(breath) * 0.009;
    u.uBox.value.set(box.width, box.height);
    u.uMove.value.set(0, (height + squash.value + breathing * 0.6) * radius);
    u.uGaze.value.set(gazeX.value, gazeY.value);
    u.uSize.value = radius * (now.size.value + breathing); u.uDot.value = 1 / ratio; u.uSharp.value = ratio;
    u.uClock.value = clock; u.uFlow.value = flow; u.uWind.value = wind; u.uHue.value = hue;
    u.uFold.value = now.fold.value * (1 + breathing * 6);
    u.uRun.value = calm ? 0 : now.run.value; u.uRunAt.value = runAt;
    u.uLight.value = light * mix(0.5, 1, smooth(span(radius, 24, 210))) * (1 + 0.18 * loud.value);
    u.uHalo.value = halo * now.light.value * (1 - smooth(span(apart, 0.05, 0.6))) * (1 + 0.2 * loud.value);
    u.uWarm.value = light * (1 - near.value);
    u.uRipple.value = now.ripple.value; u.uPulse.value = now.pulse.value; u.uHeardAt.value = heardIn / HEARD_EVERY;
    u.uLean.value = now.lean.value; u.uSquash.value = squash.value;
    u.uRibbon.value = clamp(rolled); u.uScatter.value = apart; u.uRush.value = rush; u.uLanding.value = clamp(-rush * 5); u.uNear.value = near.value; u.uShown.value = shown;
    u.uRim.value = rim.value; u.uRimAt.value = rimAt; u.uRimTail.value = mix(9, 7, smooth(span(-rimAt, 1.6, 4.6)));
    u.uOpen.value = now.open.value * clamp(lids.value) * (1 - blinkAt(blinkTime)) * stay * stay; u.uWide.value = now.wide.value;
    u.uSmile.value = clamp(now.smile.value) * stay;
    u.uBright.value = clamp(0.3 + now.light.value * 0.75);
    drawn *= 1 - smooth(span(away, 0.18, 0.34));
    u.uDrawn.value = drawn; u.uEyes.value = eyes ? eyesIn * clamp(drawn * 12) : 0;
    points.visible = apart > 0.001;
    lines.visible = apart < 0.9;
    renderer.render(scene, camera);
    if (waking === null || waking > HOME) met = true;
  }

  const state = () => [waking, ...[loose, ...springs.map((s) => s.value), ...u.uHeard.value].map((v) => v.toFixed(3))].join();
  const leave = stage.add({ el, move, draw, state, warm: (make) => make(scene, camera) });
  return {
    state(next) {
      if (!states[next] || next === name) return;
      const wasAsleep = name === 'asleep';
      name = next; glanceIn = 0;
      for (const key of keys) now[key].to = states[next][key];
      if (wasAsleep) blinkIn = 0.55; else if (next !== 'happy') blinkIn = Math.max(blinkIn, 0.5);
      if (next === 'happy' && !calm) crouch = 0.13;
    },
    level(v) { loud.to = clamp(v); },
    // Where to look, from -1 to 1 on both axes. look() with nothing gives the eyes back to the pointer.
    look(x, y = 0) { told = x != null; if (told) { toldX = clamp(x, -1, 1); toldY = clamp(y, -1, 1); } },
    // Before the first picture it is a ribbon at once.
    ribbon(v, atOnce) { if (!atOnce && (met || waking !== null)) ribbon.to = clamp(v); else ribbon.jump(clamp(v)); },
    scatter(v) { scatterTo = clamp(v); },
    // Call it right after mounting. Once the orb is there, light only runs round it, unless replay is true: then it
    // comes apart first and gathers again. A gathering that has begun is always allowed to finish.
    wake(replay = false) {
      if (waking !== null) return;
      whole = met && (!replay || calm);
      waking = whole ? 0.72 : met ? -APART : 0;
      if (!met && !calm) { lids.jump(0); near.jump(1); loose = 1; }
      glanceIn = 2.4; glanceX = glanceY = 0;
    },
    remove() { leave(); for (const part of parts) { part.geometry.dispose(); part.material.dispose(); } },
  };
}
