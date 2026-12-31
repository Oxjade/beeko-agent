import { createStage } from '../../look/stage.js';
import { mountOrb } from '../../look/orb.js';
import { mountBlocks } from '../../look/blocks.js';
import { dotIcon, mountHands } from '../../look/hands.js';
import { dotSign, loader } from '../../look/signs.js';
import { thinkingSphere } from '../../look/spheres.js';
import { stepsCard } from '../../look/steps.js';
import { mountGrain } from '../../look/grain.js';
import { voicePhone } from '../../look/voice.js';
import { after, calm, clamp, easeInOut, easeOut, mix, now, onDraw, onMove, smooth, span, Spring, viewHeight } from '../../look/motion.js';
import { mountCopy } from './copy.js';
import { mountMenu } from './menu.js';
import { mountParts } from './parts.js';
import { mountPhones } from './phones.js';
import { history, script } from './talk.js';

const $ = (query, root = document) => root.querySelector(query), $$ = (query, root = document) => [...root.querySelectorAll(query)];
const page = document.documentElement, name = $('.wordmark').textContent;
// Upright phones and tablets, and phones on their side. site.css has the same two rules.
const small = matchMedia('(max-width: 40em), (max-width: 56.25em) and (orientation: portrait)'), low = matchMedia('(max-height: 30em) and (min-width: 40.06em)');
const tight = small.matches || low.matches, quality = tight ? 0.5 : 1;

// Everything on the page follows the scroll position, once per frame. This comes before the stage, so that words and
// light are drawn in the same frame.
onDraw(draw);
mountMenu();

const stage = createStage($('#world'), { ratio: tight ? 1.75 : Math.min(2, Math.sqrt(8.3e6 / (innerWidth * innerHeight))) });
const [grainLayer, orbLayer, blocksLayer, handsLayer] = [0, 1, 0, 0].map((v) => stage?.layer(v));
const orbSlot = $('#orb-slot'), blocksSlot = $('#blocks-slot'), handsSlot = $('#hands-slot'), shade = $('#shade');
if (stage) mountGrain(grainLayer, $('#grain-slot'));
const orb = mountOrb(orbLayer, orbSlot, { quality });
// A visitor who reloads further down finds the blocks where they belong, not on their way from the top.
const reached = (query) => $(query).getBoundingClientRect().top < innerHeight;
const blocks = mountBlocks(blocksLayer, $('#blocks-slot'), { quality, at: reached('#thinks') ? 4 : reached('#talk') ? 3 : 0 });
const hands = mountHands(handsLayer, $('#hands-slot'), { quality });
orb.wake();

// Headlines rise out of a hidden edge, line by line, and leave the same way.
for (const line of $$('h2 > span')) line.innerHTML = `<span class="rise">${line.innerHTML}</span>`;
const lines = (root) => $$('.rise', root);
const place = (line, hidden, side = 1) => { if (calm) line.style.opacity = (1 - hidden).toFixed(3); else line.style.transform = `translateY(${(side * hidden * 108).toFixed(2)}%)`; };
// They slide on a spring, so no letter stays cut in half where the scroll stops, and fade with the scroll, so they are
// never late. past says on which side of its scene the visitor is: that is the side they leave to and come from.
const words = (w, on, fade, past) => {
  const { seen } = w;
  if (seen.value < 0.01 || seen.value > 0.75) w.side = past ? -1 : 1;
  seen.tune(on ? 1.1 : 0.45).to = on ? 1 : 0;
  w.lines.forEach((line, i) => { place(line, 1 - easeOut(span(seen.value, i * 0.16, 0.6 + i * 0.16)), w.side); line.parentElement.style.opacity = fade.toFixed(3); });
  return smooth(span(seen.value, 0.4, 1)) * fade;
};
const show = (node, v) => { node.style.opacity = v.toFixed(3); };

// The three jobs. Each one travels in, plays out while you scroll, and leaves.
const verbs = [['searching', 'reading', 'sending'], ['checking', 'thinking', 'waiting'], ['thinking', 'sending', 'checking']];
const chapters = $$('.story article').map((node, i) => {
  const sign = dotSign(verbs[i][0]);
  $('[data-sign]', node).append(sign);
  return { node, sign, step: 0, lines: lines(node), seen: new Spring(0), rest: $$('p, .live', node), result: $('output', node) };
});
// The laptop's page comes out, the internet gets faster, and the lights go out downstairs.
const act = [(v) => blocks.set('page', smooth(span(v, 0.5, 0.78))), (v) => blocks.set('speed', smooth(span(v, 0.55, 0.85))), (v) => blocks.set('lights', 1 - 0.5 * smooth(span(v, 0.5, 0.8)))];

// The line under the talk says what is true at this moment: a demo is playing, or the white button plays it again.
const turns = $('.turns'), told = (over) => turns.classList.toggle('over', over);
const phone = voicePhone({ history, script, onDone: () => told(true) }), card = stepsCard({ tone: 'light', steps: [{ label: 'Reading your message', mood: 'reading' }, { label: 'Making a plan', mood: 'thinking' }, { label: 'Doing the work', mood: 'writing' }, { label: 'Checking the result', mood: 'checking' }] });
$('#phone').append(phone.el);
const wave = $('.bk-wave', phone.el), calling = () => wave.getAttribute('aria-expanded') === 'true';
let called = false;
phone.el.addEventListener('click', () => { called = calling(); }, true);
phone.el.addEventListener('click', ({ target }) => { if (called && !calling()) told(true); else if (wave.contains(target)) told(false); });
$('#card').append(card);
for (const spot of $$('[data-sphere]')) spot.append(thinkingSphere(Number(spot.dataset.sphere), { size: tight ? 34 : 44 }));
const marks = $$('[data-icon]').map((spot) => { const mark = dotIcon(spot.dataset.icon); spot.append(mark); return mark; });
for (const spot of $$('[data-loader]')) spot.append(loader(spot.dataset.loader, { label: spot.dataset.label, size: tight ? 64 : 84 }));
const row = $('#phones'), phones = mountPhones(row, name), parts = mountParts(stage);
mountCopy();

// Where the sections are. read() asks for all positions at once, before anything is written.
const zones = Object.fromEntries(['top', 'story', 'talk', 'thinks', 'app', 'hands', 'how', 'abilities', 'runs', 'security', 'pricing', 'compared', 'questions', 'end'].map((id) => [id, { node: $('#' + id) }]));
const { story, talk, thinks, app, hands: handsPart, how, abilities, runs, security, pricing, compared, questions, end } = zones, quiet = [how, abilities, runs, security, pricing, compared, questions];
for (const zone of [talk, thinks, app, handsPart, ...quiet, end]) Object.assign(zone, { lines: lines(zone.node), seen: new Spring(0, { time: 1.1 }) });
const topOf = (node) => node.getBoundingClientRect().top;
const heroLines = lines(zones.top.node), heroSide = $('.aside'), note = $('.note'), nav = $('.nav'), brand = $('.nav-brand'), endButton = $('.end .button');
const talkWords = $$('.talk p'), talkPin = $('.talk .pin'), appWords = $('.app .words'), appTexts = $$('.app .words p'), ways = $$('.ways li'), handsText = $('.hands .pin > p'), handsDots = $$('.dots li');
let y = 0, heroTops = heroLines.map(() => -1), endLow = 0, barLow = 0;
function measure(zone) {
  const box = zone.node.getBoundingClientRect();
  zone.top = box.top; zone.low = box.bottom; zone.run = Math.max(1, box.height - tall);
  zone.pin = clamp(-box.top / zone.run);
}
function read() {
  y = scrollY;
  Object.values(zones).forEach(measure);
  if (y < tall) heroTops = heroLines.map((line) => topOf(line.parentElement));
  parts.read(tall);
  barLow = Math.max(0, bar + topOf(brand) - brandTop);
  endLow = end.top < tall ? endButton.getBoundingClientRect().bottom : Infinity;
}

// Sizes that depend on the window. The height is the one with a phone's address bar showing, so scrolling never changes it.
let tall = viewHeight(), wide = 0, lead = 0, brainAt = {}, jobs = [], bar = 0, brandTop = 0, heroHigh = 0, orbHigh = 1, orbRoomUp = 0, sideGap = 0, orbDock = 0, spot = null, large = false, flat = false;
// Where the words of a box end on the right.
const textEnd = (node) => { const text = document.createRange(); text.selectNodeContents(node); return text.getBoundingClientRect().right; };
// The height of Beeko's place at the end of the page, so that its light ends 10 points above the words. It fills 0.72 of the shorter side.
const orbRoom = (room) => `${Math.max(120, (room - 10) / 0.86 <= wide ? (room - 10) / 0.86 : 2 * (room - 10 - 0.36 * wide)).toFixed(0)}px`;
function fit() {
  const slim = small.matches, close = slim || low.matches;
  tall = viewHeight(); wide = innerWidth;
  page.classList.toggle('short', tall <= 720);
  phone.el.classList.toggle('bk-fill', close);
  card.classList.toggle('bk-compact', close || tall <= 720);
  // Text that is made very large needs the room of the pictures. The scenes then scroll like any page, and also where a
  // phone cannot draw the pictures, because it would show their empty places. It is measured in
  // its full size: where it still fits with the pictures, site.css lets it stop growing a little earlier.
  // The page is much shorter while it is measured, so the visitor is put back to the same place.
  const stay = scrollY;
  page.style.overflowAnchor = 'none';
  page.classList.add('flat');
  large = slim && Math.max(...chapters.map(({ node }) => node.offsetHeight)) > tall - 300;
  flat = large || (slim && !stage);
  page.classList.toggle('large', large);
  page.classList.toggle('flat', flat);
  if (scrollY !== stay) scrollTo({ top: stay, behavior: 'instant' });
  $$('.stop').forEach((stop, i) => { stop.style.top = flat ? `${chapters[i].node.offsetTop - 100}px` : ''; });
  heroHigh = heroLines[0].offsetHeight;
  // Beeko stands between the bar and the first words. What is seen of it is 0.72 of its slot. On a wide window it stands
  // at 0.76 of the width, and moves aside or gets smaller there, because the headline scrolls up past it.
  // On a phone held sideways it stands between the name and the button of the bar, where nothing else is.
  const till = topOf(slim ? $('.hero h1') : heroSide) + scrollY - (slim ? 8 : 46), beside = $('.nav-burger').offsetWidth && (low.matches || (wide > 480 && till < 200));
  const from = beside ? 12 : low.matches ? 68 : 90, past = close ? 0 : Math.max(...heroLines.map(textEnd)) + 24;
  const seen = Math.max(beside ? 72 : 110, Math.min(till - from, slim ? wide * 0.8 : tall * 0.66, wide - past - 8)), size = seen / 0.72;
  orbSlot.style.setProperty('--orb-high', `${size.toFixed(1)}px`);
  orbSlot.style.setProperty('--orb-top', `${((from + till - size) / 2).toFixed(1)}px`);
  // How far it can rise until it reaches the bar. In the bar itself it stands still.
  orbHigh = beside ? Infinity : seen; orbRoomUp = Math.max(1, (from + till - seen) / 2 - nav.offsetHeight - 4); sideGap = topOf(heroSide) + scrollY - (from + till + seen) / 2;
  orbSlot.style.setProperty('--aside', `${clamp(past - 0.76 * wide + seen / 2, 0, Math.max(0, 0.24 * wide - seen / 2 - 8)).toFixed(0)}px`);
  const gaps = 2 * (parseFloat(getComputedStyle(row).columnGap) || 0);
  row.style.setProperty('--k', (slim ? Math.min(0.76, (tall - 116) / 844) : Math.min(low.matches ? Math.max(0.44, (tall - 99) / 620) : 0.84, (row.clientWidth - gaps - 28) / 1170)).toFixed(4));
  lead = appWords.offsetTop + appWords.offsetHeight;
  parts.fit();
  // A window that is not much wider than high leaves less room beside the words.
  const narrow = clamp(wide / tall / 1.6, 0.7, 1);
  // On a small screen the brain fills the room between the headline and the four spheres. On a wide one it stands beside
  // the card, and is only as big as the end of the headline allows.
  const pin = topOf($('.thinks .pin')), title = $('.thinks h2'), top = title.getBoundingClientRect().bottom - pin, room = topOf($('.ways')) - pin - top;
  const right = $('#card').getBoundingClientRect().left - 24, last = Math.max(...thinks.lines.map(textEnd));
  const touches = (size) => (Math.max(0, right - 0.363 * size - last) / (0.377 * size)) ** 2 + ((0.55 * tall - 0.1 * size - top) / (0.25 * size)) ** 2 < 1.1;
  let zoom = 0.76 * narrow;
  while (zoom > 0.5 && touches(zoom * tall)) zoom -= 0.02;
  brainAt = slim ? { x: 0, y: 1 - 2 * (top + room / 2 + 6) / $('#world').clientHeight, zoom: clamp((room - 20) / (0.53 * wide), 0.4, 1) }
    : low.matches ? (wide < 760 ? { x: -0.46, y: -0.2, zoom: 0.5 } : { x: -0.04, y: -0.04, zoom: 0.55 }) : { x: 2 * (right - 0.363 * zoom * tall) / wide - 1, y: -0.1, zoom };
  // The laptop, the globe and the house get the room their words leave free, and stand in the middle of it.
  bar = nav.offsetHeight; brandTop = brand.offsetTop;
  jobs = chapters.map((c, i) => {
    const high = c.node.offsetTop - bar;
    if (slim) return { x: 0, y: 1 - 2 * (bar + high / 2) / $('#world').clientHeight, zoom: clamp((high - 12) / ([0.72, 0.78, 0.84][i] * wide), 0.4, 1) };
    if (low.matches) return { x: i === 1 ? -0.5 : 0.5, y: -0.06, zoom: 0.8 };
    const from = i === 1 ? 16 : Math.max(...[...c.lines, $('p', c.node)].map(textEnd)) + 28, to = i === 1 ? c.node.offsetLeft - 16 : wide - 16;
    return { x: (from + to) / wide - 1, y: 0, zoom: Math.min(0.9, (to - from) / (0.9 * tall)) };
  });
  // At the end of the page Beeko ends above the last headline.
  orbSlot.style.setProperty('--end', orbRoom(tall - end.node.offsetHeight + $('.end h2').offsetTop - (slim && tall <= 720 ? 48 : 0)));
  // Where the upper edge of Beeko stands there.
  const place = orbSlot.dataset.at;
  orbSlot.dataset.at = 'end';
  orbDock = orbSlot.offsetTop + orbSlot.offsetHeight / 2 - 0.36 * Math.min(orbSlot.offsetHeight, orbSlot.offsetWidth);
  orbSlot.dataset.at = place ?? 'top';
  page.style.overflowAnchor = '';
}
// Turning a phone, or making the window larger, keeps the visitor at the same moment of the same section. A phone also says
// "resize" when its address bar slides away. That changes none of the sizes here, so nothing is measured again.
const moment = ({ top, run }) => (top > 0 ? -top / tall : -top <= run ? -top / run : 1 + (-top - run) / tall);
function resize() {
  if (innerWidth === wide && viewHeight() === tall) return;
  const kept = spot;
  fit();
  if (!kept) return;
  const { zone, at } = kept;
  measure(zone);
  scrollTo({ top: scrollY + zone.top + (at < 0 ? at * tall : at <= 1 ? at * zone.run : zone.run + (at - 1) * tall), behavior: 'instant' });
}
addEventListener('resize', resize);
document.fonts.ready.then(fit);

onMove((dt) => { for (const { seen } of [...Object.values(zones), ...chapters]) seen?.move(dt); });
let playing = '', joined = false, thought = 0, busy = null, dusk = 0, held = 0; // held: whose picture is on the screen, for those who want no movement

function draw() {
  read();
  const slim = small.matches, near = (zone, run) => 1 - span(zone.top, 0, tall * run);
  const nearTalk = near(talk, 0.75), nearThinks = near(thinks, 0.8), nearHands = near(handsPart, 1), nearEnd = 1 - span(end.low, tall, tall * 2.1);
  const leaving = span(y, tall * 0.06, tall * 0.95), inStory = slim ? span(y, tall * 0.08, tall * 0.5) : span(y, tall * 0.35, tall * 1.1), houseGone = 1 - span(talk.top, tall * 0.6, tall);
  const pastTalk = 1 - span(talk.low, tall * 0.35, tall * 1.05), pastThinks = 1 - span(thinks.low, tall * 0.5, tall), pastHands = 1 - span(handsPart.low, tall * 0.45, tall);
  // Words are gone before their scene lets go, so they never run into the bar at the top.
  const gone = (zone) => (flat ? 0 : span(zone.pin, 0.88, 1));
  // A picture that travels in and out with its section never runs into the words. It waits just inside the window, where
  // nobody sees it: a scene farther away stands still and would still be moving when the visitor comes back.
  const ride = (slot, zone, into = Math.max(0, zone.top)) => { slot.style.translate = `0 ${clamp(into + Math.min(0, zone.low - tall), -0.9 * tall, 0.9 * tall).toFixed(1)}px`; };
  const headline = (zone, close, from, ready = true) => words(zone, close > from && ready && (flat || zone.pin < 0.88), smooth(span(close, from - 0.08, Math.min(1, from + 0.2))) * (1 - smooth(gone(zone))), zone.pin > 0.5);

  // Beeko at the top, and again at the end of the page.
  // When the words come nearer it draws itself in: up to the bar, and smaller from there. Once they are gone it takes its
  // full size again and falls apart.
  const soft = Math.min(tall * 0.16, orbHigh * 0.42), draws = orbHigh < Infinity ? soft * (1 - Math.exp(-y / soft)) : 0, lift = draws * (1 - smooth(span(y, tall * 0.27, tall * 0.6))), rise = orbRoomUp * (1 - Math.exp(-lift / orbRoomUp));
  const closer = y - draws, ending = nearEnd > 0;
  // Each line of the first headline fades before it reaches Beeko or the bar.
  const edge = Math.min(slim ? Infinity : 150, heroTops[0] + y - 3) - (slim ? draws : 0);
  heroLines.forEach((line, i) => { line.parentElement.style.opacity = smooth(span(heroTops[i], edge - 0.7 * heroHigh, edge)).toFixed(3); });
  // The words beside it are gone before they touch it. On a phone they leave together with the headline above them, but very
  // large ones only when they reach it, so that the buttons below them can be read.
  const side = 1 - smooth(large ? span(closer, sideGap - 60, sideGap) : orbHigh === Infinity ? span(y, 4, Math.max(30, sideGap - 6)) : slim ? span(closer, heroHigh, heroHigh * 1.75) : span(closer, 2, 36));
  show(heroSide, side);
  heroSide.style.visibility = side > 0.004 ? 'visible' : 'hidden';
  if (ending !== (orbSlot.dataset.at === 'end')) orbSlot.dataset.at = ending ? 'end' : 'top';
  // At the end it comes up right below the last question, gathers on the way and stays above the last words.
  orbSlot.style.translate = `0 ${(ending ? Math.max(0, end.top - orbDock) : -rise).toFixed(1)}px`;
  orbSlot.style.scale = ending ? 1 : (1 - (lift - rise) / orbHigh).toFixed(4);
  orb.state(!ending ? 'idle' : end.low - innerHeight < tall * 0.03 ? 'happy' : nearEnd > 0.5 ? 'idle' : 'asleep');
  orb.scatter(ending ? 1 - smooth(span(nearEnd, 0.08, 0.5)) : span(leaving, 0, 0.8));
  const glow = ending ? (large ? 0 : smooth(span(nearEnd, 0, 0.12))) : 1 - smooth(span(leaving, 0.6, 1));
  if (stage) orbLayer.fade(glow); else show(orbSlot, ending ? (large ? 0 : span(nearEnd, 0.1, 0.4)) : 1 - span(leaving, 0, 0.5));
  words(end, nearEnd > (large ? 0.3 : 0.62), 1, false);

  // From loose blocks to the laptop, the globe and the house, and later the brain. Each picture is carried to its side
  // while there are no words, and the words wait until their picture stands.
  const at = story.pin * 3, chapter = Math.min(2, Math.floor(at)), u = at - chapter, brain = nearThinks > 0;
  if (calm) jobs.forEach((_, i) => { if (blocks.near(i + 1) > 0) held = i; });
  const cross = (dial) => calm ? jobs[held][dial] : mix(mix(jobs[0][dial], jobs[1][dial], easeInOut(span(at, 0.98, 1.15))), jobs[2][dial], easeInOut(span(at, 1.98, 2.15)));
  blocksLayer?.fade(flat ? 0 : brain ? smooth(span(nearThinks, 0.2, 0.9)) * smooth(span(thinks.low, tall * 0.25, tall * 0.7)) : smooth(inStory) * (1 - smooth(houseGone)));
  blocks.go(brain ? 3.5 + 0.5 * smooth(span(nearThinks + thinks.pin * 0.4, 0.25, 1.15)) : houseGone > 0 ? 3 + 0.5 * smooth(houseGone) : [0, 1, 2].reduce((sum, i) => sum + smooth(span(at, i - (i ? 0.12 : 0), i + 0.22)), 0));
  ride(blocksSlot, thinks, 0);
  const spotlight = brain ? brainAt : { x: cross('x'), y: cross('y'), zoom: cross('zoom') };
  for (const [dial, value] of Object.entries(spotlight)) blocks.set(dial, value);
  chapters.forEach((c, i) => {
    const v = i === chapter ? u : i < chapter ? 1 : 0, stands = blocks.near(i + 1);
    const leave = i === 2 ? span(houseGone, 0, 0.35) : span(at - i, 0.94, 1.04), shown = words(c, v > 0.13 && leave === 0 && stands > 0.65 && inStory > 0, smooth(span(v, 0.03, 0.13)) * (1 - smooth(leave)), v > 0.5), on = c.seen.value > 0.004 && leave < 1;
    c.node.classList.toggle('on', on);
    if (on !== c.on) { c.on = on; c.sign.rest(!on); }
    if (v > 0) act[i](v);
    if (!on) return;
    for (const node of c.rest) show(node, shown);
    const step = v < 0.52 ? 0 : v < 0.66 ? 1 : v < 0.8 ? 2 : 3;
    if (step !== c.step) { c.step = step; if (step === 3) c.sign.done(); else c.sign.verb(verbs[i][step]); }
    show(c.result, smooth(span(v, 0.76, 0.84)));
  });
  const noted = span(story.pin, 0.09, 0.12) * (1 - span(houseGone, 0, 0.4));
  show(note, noted);
  note.style.pointerEvents = noted > 0.3 ? '' : 'none';

  // Talking: the coloured field comes up behind the phone.
  const field = (1 - smooth(span(talk.top, tall * 0.3, tall * 0.97))) * (1 - smooth(pastTalk));
  grainLayer?.fade(field);
  show(shade, field);
  if (field !== dusk) { dusk = field; nav.style.setProperty('--dusk', field.toFixed(3)); }
  const talkOn = headline(talk, nearTalk, flat ? 0.2 : slim ? 0.1 : 0.25);
  // The phone melts away under the bar, so nothing dark has to lie on the coloured field. The bar slides away and comes
  // back, and the melting follows it.
  const up = flat ? -talk.top : tall - talk.low;
  talkPin.style.maskImage = up > 0 && talk.low > 0 ? `linear-gradient(rgb(0 0 0 / ${(1 - span(up, 0, 30)).toFixed(3)}) ${(up + barLow - 20).toFixed(1)}px, #000 ${(up + barLow + 24).toFixed(1)}px)` : '';
  for (const p of talkWords) show(p, talkOn);
  if (nearTalk > 0.55 && pastTalk < 0.4 && playing !== 'talk') { playing = 'talk'; told(false); phone.play(); }
  if ((nearTalk < 0.3 || pastTalk > 0.9) && playing === 'talk') { playing = ''; phone.stop(); }

  // Thinking: the card plays by itself, and never falls behind the scroll. Below its scene it is done, above it not begun.
  headline(thinks, nearThinks, flat ? 0.2 : 0.9, flat || blocks.near(4) > 0.65); // late, or it would cross the brain
  if (nearThinks > 0.6 && pastThinks < 0.3 && playing !== 'thinks') { playing = 'thinks'; if (thinks.pin < 0.5) card.play({ seconds: 2.6 }); else card.done(); }
  if (pastThinks === 1) card.done(); else if (!brain && card.dataset.state !== 'idle') card.reset();
  if ((nearThinks < 0.3 || pastThinks > 0.8) && playing === 'thinks') playing = '';
  if (playing === 'thinks') card.atLeast(Math.floor(span(thinks.pin, 0, 0.8) * 4));
  if (brain && now() - thought > 2.4) { thought = now(); blocks.pulse(); }
  ways.forEach((way, i) => show(way, smooth(span(nearThinks + thinks.pin, 0.95 + i * 0.05, 1.15 + i * 0.05))));

  // The app. On a small screen its phones pass one by one while the page stands still.
  const appOn = words(app, app.top < tall * 0.8, smooth(span(app.top, tall * 0.88, tall * 0.62)), false);
  for (const p of appTexts) show(p, appOn);
  phones.go(slim ? span(-app.top, lead, app.run) : null);

  // Connecting.
  const h = handsPart.pin, arrive = (i) => smooth(span(nearHands + h, 0.82 + i * 0.03, 1 + i * 0.03));
  const handsWords = headline(handsPart, nearHands, flat ? 0.2 : 0.75);
  ride(handsSlot, handsPart);
  handsLayer?.fade(flat ? 0 : smooth(span(nearHands, 0.3, 0.85)) * (1 - smooth(pastHands)));
  hands.reach(easeInOut(span(nearHands * 0.25 + h * 0.75, 0.12, 0.55)));
  if (!busy) { if (h > 0.55) join(true); else if (h < 0.38) join(false); }
  show(handsText, arrive(0) * handsWords);
  show(connect, arrive(1) * handsWords);
  connect.style.pointerEvents = arrive(1) * handsWords > 0.3 ? '' : 'none';
  handsDots.forEach((dot, i) => show(dot, arrive(i + 2)));
  // Somebody who jumped over this scene and scrolls back up finds its signs finished, not being drawn.
  if (handsPart.low < tall * 0.2) while (marks.length) marks.pop().stand();

  // The quiet parts after the show.
  for (const zone of quiet) words(zone, zone.top < tall * 0.8, 1, false);
  parts.draw();

  // The bar goes without its button while the same button stands on the screen.
  // On a phone on its side Beeko floats inside the bar at the top. Its button would lie on Beeko and its ground cut it off.
  const inBar = orbHigh === Infinity && y < tall * 0.45;
  nav.classList.toggle('quiet', side > 0.004 || endLow < tall || inBar);
  nav.classList.toggle('bare', inBar);

  const zone = Object.values(zones).filter((z) => z.top < tall * 0.4).pop();
  spot = zone && { zone, at: moment(zone) };
}

// The two hands meet by scrolling, or by pressing the button.
const connect = $('#connect');
function join(on) {
  if (joined === on) return;
  joined = on;
  if (on) hands.touch(); else hands.part();
}
connect.addEventListener('click', () => {
  if (busy) return;
  join(false);
  busy = loader('pixels', { label: 'Connecting', size: 54, bare: true });
  connect.append(busy);
  connect.classList.add('busy');
  after(calm ? 300 : 2300, () => { busy.done('Connected'); join(true); });
  after(6300, () => connect.classList.remove('busy'));
  after(6600, () => { busy.remove(); busy = null; });
});
// Someone who arrives with the Tab key gets the whole scene, not its first faint moment.
handsPart.node.addEventListener('focusin', (e) => {
  if (e.target.matches(':focus-visible') && (handsPart.pin < 0.3 || handsPart.pin > 0.85)) scrollTo({ top: scrollY + handsPart.top + handsPart.run / 2 });
});

fit();
draw();
page.classList.add('started');
// Smooth from now on. Before, the browser would glide through the whole page to the place it wants to restore.
addEventListener('load', () => after(200, () => page.classList.add('glides')));
