// One card as a sheet: what Beeko wants to do, letter for letter, and the buttons. cards.js decides which card is shown and when.
import { after, calm, clamp, now, onDraw, onMove, smooth, Spring } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { MAX, MAX_TEXT } from '../../shared/protocol.js';
import { isPhoneCard } from '../../shared/phone-card.js';
import { lastsOf, readYes, saysLasting, warnedOf } from '../../shared/yes.js';
import { pages, signs, verbs } from './abilities.js';
import { appLink, copyRow, pickContact, watchOpening } from './apps.js';
import { called, serverSays } from './called.js';
import { el } from './dom.js';
import { changeBox, direction, exactBox, factsBox, fieldsBox, inline, letterBox, many, read, remarks, requestOf, textBox } from './exact.js';
import { icon } from './icons.js';
import { offerFinger, setUp } from './lock.js';
import { button, field, inClockOf } from './parts.js';
import { createGuard, holdable, press, watchHands } from './press.js';
import { round } from './screens.js';
import { searchWays } from './search-ways.js';
import { able, learn, prepare, signFinger, signQuiet } from './sign.js';

export { learn, offerFinger };

// The titles are written by code on the server and always begin with what will be done.
const actions = [
  [/^Send .+ to your phone\?$/, 'Send'], [/^Run /, 'Run'], [/^Create /, 'Create'], [/^Change /, 'Apply change'], [/^Delete /, 'Delete'], [/^Open /, 'Open'], [/^Start /, 'Start'],
  [/^Read this /, 'Read'], [/^Unlock /, 'Unlock'], [/^Lock /, 'Lock'], [/^Turn on /, 'Turn on'], [/^Turn off /, 'Turn off'], [/^Take a picture /, 'Take picture'],
  [/^Set this reminder/, 'Set reminder'], [/^Forget this/, 'Forget'], [/^Remove this /, 'Remove'], [/^Restart /, 'Restart'], [/^Install the updates/, 'Install'],
  ...verbs,
];
/** What the main button says: the action's own word when it is clear, otherwise "Allow". */
export const actionOf = ({ title, serious }) => {
  const word = actions.find(([test]) => test.test(title))?.[1] ?? 'Allow';
  return serious ? `Hold to ${word[0].toLowerCase()}${word.slice(1)}` : word;
};
export const iconOf = ({ kind, about, title }) => (kind === 'question' ? 'chat' : about === 'home' && /^(Unlock|Lock|Open|Close) /.test(title) ? 'lock'
  : { file: 'file', command: 'server', home: 'bulb', web: 'link', screen: 'laptop', memory: 'brain', schedule: 'clock', ...signs }[about] ?? 'spark');
/** Does the phone ask for the finger, face or code before it says yes? */
export const needsLock = (card) => card.kind === 'allow' && (card.about === 'command' || Boolean(card.serious));

/** How a card ended that this phone did not answer: [title, text]. me: the name of the agent, server: that of the server. */
export function endingOf({ kind }, outcome, me, server = '') {
  if (outcome === 'expired') return kind === 'question' ? ['This question ran out.', `${me} goes on without an answer.`] : ['This ran out.', `Nothing was done. Ask ${me} again when you need it.`];
  if (outcome === 'closed') return ['This is no longer needed.', 'Nothing was done.'];
  if (outcome === 'answered') return ['Answered on another phone.', `${me} goes on.`];
  if (outcome === 'no') return ['Answered on another phone.', 'The answer was no. Nothing was done.'];
  if (outcome === 'change') return ['Changed on another phone.', 'It comes again with the new text.'];
  if (outcome) return ['Answered on another phone.', 'The answer was yes.'];
  return ['This is no longer waiting.', `It was settled while ${called(server)} was offline.`];
}
/** What a tool of another machine is about, for the sign and the box. The server could say anything. */
const FAR = { screen_do: 'screen', screen_look: 'screen', take_screenshot: 'screen', find_files: 'file', open_item: 'file', read_file: 'file', send_file: 'file', write_file: 'file', service: 'connection', trust: 'connection', forget: 'connection' };
const LASTING = 'It says "From now on without asking". Your yes would then count for good, and not only this time.';
/**
 * What a card shows, and in signs what each button signs. Nothing else is ever signed, so a yes is always for what stood here. Pure.
 * Title, exact text and machine of a signed card come out of the text that this phone signs. "Always allow" is there only when its text is the same yes with one more part, and then in the words of this app.
 * A text for another machine says so itself, and then nobody but that machine is believed: its warning is the last part of the text, what else it says stands in facts, each file that the command starts in a box of its own, and neither in the box of the command, and what the server adds stands apart, as its words. With must it is the same. An own machine
 * needs no line as long as there is no other one, and then the server sends none. server: the name of this server
 */
export function shownOf(card, server = '') {
  if (!card.sign) return card;
  const { id, at, expires, sign, serious, messageId } = card, yes = readYes(sign.text), base = { id, kind: 'allow', at, expires, ...(messageId && { messageId }) };
  if (!yes || (['trust', 'forget'].includes(yes.tool) && !isPhoneCard(yes))) return { ...base, sign, title: 'This cannot be read.', detail: 'It is not written the way Beeko signs things, so there is no yes for it. Nothing was done.', serious: false, unread: true };
  const lasts = lastsOf(sign.text, sign.always), { exact, warning } = yes.far ? warnedOf(yes.exact) : { exact: yes.exact };
  const signed = { title: yes.title, ...(exact && { exact }), signs: { once: sign.text, ...(lasts && { always: sign.always }) }, ...(lasts && { always: 'Always allow', lasts: lastingSays(lasts) }), ...(serious && { serious }) };
  if (yes.far || sign.must) {
    const warns = [warning, saysLasting(yes.exact) && LASTING].filter(Boolean).join(' '), added = [card.said, card.detail, card.warning].filter(Boolean);
    return { ...base, ...signed, sign: { ...sign, must: true }, about: FAR[yes.tool] ?? 'command', machine: yes.machine, ...(yes.facts && { facts: yes.facts }), ...(yes.files && { files: yes.files }), ...(warns && { warning: warns }), ...(added.length && { added }), ...(card.picture && { picture: card.picture }) };
  }
  const { always, exact: _, machine, options, ...plain } = card;
  return { ...plain, ...signed, ...((machine || yes.machine !== (server.trim() || 'your server')) && { machine: yes.machine }) };
}
/** What "Always allow" would mean, in one sentence, and nothing of the signed words left out. Pure. */
export const lastingSays = (what) => `"Always allow" means that this needs no yes any more: ${what.replace(/^Read, send/, 'read, send')}${/[.!?]$/.test(what) ? '' : '.'}`;
/** Why there can be no yes here for a card that has to be signed, or ''. no: another machine takes none from this phone, see trust.js on the server. 'page' and 'phone': see cannotSign() in sign.js. */
export const refusal = ({ sign }, { finger, cannot }) => (sign?.no ? sign.no : !sign?.must || sign.by !== 'finger' || finger || !cannot ? '' : cannot === 'page'
  ? 'This needs your fingerprint, face or PIN, and Beeko cannot ask for them on this page. Open this in the phone app, or set up a domain.'
  : 'This needs your fingerprint, face or PIN, and Beeko cannot ask for them on this device. Open this on your phone.');
/** The place that a yes of this phone opens, or undefined. */
export const leadsTo = ({ kind, title }) => (kind === 'allow' && pages.live && /^Take over the browser at /.test(title) ? 'live' : undefined);
const FACTS = { call: factsBox, order: factsBox, browser: factsBox, web: factsBox, mail: letterBox, message: textBox, calendar: letterBox, contacts: letterBox, connection: fieldsBox }; // Their exact text is written by code as "Label: words".
/** The other two buttons: what the no is called on this card, and whether "Edit" stands above it. On a skill that one is a no with words, and Beeko comes back with a new text. Where a card brings its words with it, the person changes them here. */
const isSkill = ({ title }) => /^Keep this as a skill/.test(title), canChange = (card) => Boolean(card.edit) || (isSkill(card) && !card.serious); // A serious one was written by somebody else, so it is kept as it is or left out.
const noOf = (card) => (/^Keep what /.test(card.title) || (isSkill(card) && card.serious) ? 'Skip' : 'Deny');
const asks = { finger: 'Your phone asks for your finger next.', face: 'Your phone looks for your face next.', code: 'Your phone asks for its code next.' };
const NO_LOCK = 'Not allowed yet. Your phone could not make sure that it is you.';
/** What somebody began to change on a card, by its id. A sheet that was pulled away gives it back. */
const drafts = new Map();
let count = 0;

/** Moves the text of a box to a place, on the same clock as everything else. */
function glide(node, to) {
  const way = new Spring(node.scrollTop, { time: calm ? 0.01 : 0.55 });
  way.to = clamp(to, 0, node.scrollHeight - node.clientHeight);
  const off = onMove((dt) => { way.move(dt); node.scrollTop = way.value; if (Math.abs(way.to - way.value) < 0.5) { node.scrollTop = way.to; off(); } });
  return off;
}

/** What another machine says around the box of a command: its own lines, and each file that Beeko wrote and the command starts, whole and in a box of its own. A path is marked like a command where a sign only looks like another. notes: what stands out. */
export function thereSays({ facts = [], files = [] }) {
  const boxes = files.map(({ path, text }) => ({ path, text, ...exactBox(text, { about: 'command', label: 'All of this file' }) })), exactly = (text) => inline(text, { prose: false });
  return {
    notes: new Set([...boxes.flatMap(({ notes }) => [...notes]), ...[...facts, ...files.map(({ path }) => path)].flatMap((text) => [...read(text).notes])]),
    facts: facts.map((one) => el('p.card-detail', { dir: 'ltr' }, exactly(one))),
    files: boxes.flatMap(({ path, text, box, size }) => [
      el('p.card-detail', { dir: 'ltr' }, 'This starts a file that Beeko wrote: ', el('b', {}, exactly(path))),
      text ? el('div.what', {}, el('i.tile', { 'aria-hidden': 'true' }, icon('file', 24)), box) : el('p.card-note', {}, 'The file is empty.'),
      size && el('p.card-note', {}, `${size}.`, el('span.card-scroll', {}, ' Scroll to see all of it.')),
    ]),
  };
}

/**
 * card      the card, which never changes in here. A changed one gets a new sheet
 * lock      what the phone asks for before a yes: 'finger' | 'face' | 'code' | null
 * changed   it replaces one that was open
 * next      it comes right after another one, so a finger may still be tapping there
 * left()    milliseconds until it runs out, or null
 * onleave(reason)   the sheet went away: 'answered', 'over', or what the person did: 'pull', 'shade', 'back', 'later'
 */
export function cardSheet(app, asked, { lock = null, changed = false, next = false, left = () => null, onleave }) {
  const card = shownOf(asked, app.hub.state.hubName);
  const { hub, orb, device } = app, question = card.kind === 'question', guard = createGuard(), offs = [], id = `card${++count}`;
  let stage = 'asking', sent = null, reply = null, hold = null, gone = false; // stage: 'asking' | 'why' (after "Deny", which counts already) | 'over'

  // ---- What it says ----
  const far = card.sign?.must === true; // Only what is signed counts, so all of it lies open.
  /** What the server adds to a card that another machine wrote. That machine never said it, and it is no part of what is signed. */
  const server = (words) => el('p.card-said', {}, el('span', {}, 'Your server says'), words.map((one) => el('q', { dir: direction(one) }, inline(one))));
  /** Why an answer did not go through. On such a card a sentence of the server is named as one too. */
  const told = ({ error, theirs }) => (far && theirs ? serverSays(error) : error);
  const place = el('span.card-count'), time = el('span.card-time');
  const above = el('p.card-whence', {}, card.job ? el('span', {}, `From your ${hub.state.jobs.find(({ id: one }) => one === card.job.id)?.order ? 'standing order' : 'schedule'} `, el('b', {}, inline(card.job.name))) : question ? el('span', {}, `${app.name} asks`) : null, time, place);
  const title = el(`h2${card.title.length > 110 ? '.card-much' : ''}`, { dir: question ? direction(card.title) : 'ltr' }, inline(card.title), card.title.length >= (question ? 500 : 200) && !/[?.!\]]$/.test(card.title) && el('b.exact-mark.exact-gap', {}, 'cut here'));
  const matter = el('div.card-matter', { id }, above, card.machine && el('p.card-machine', {}, icon('server', 18), el('span', {}, 'On ', el('b', {}, inline(card.machine)))), changed && el('p.warning', {}, icon('warn', 22), el('span', {}, 'This changed while it was open. Read it again.')), title);
  /** Sentences that code wrote about a time, in the clock of this phone. A command or a file may hold one that means something else. */
  const timely = (text) => (['schedule', 'calendar', 'order', 'call', 'message'].includes(card.about) ? inClockOf(text) : text);
  function body() {
    const notes = new Set(), exact = card.exact !== undefined && exactly(), change = card.change && changeBox(card.change), there = thereSays(card);
    for (const part of [exact, change, there]) if (part) part.notes.forEach((note) => notes.add(note));
    const said = remarks(notes), request = exact && !far && requestOf(card, exact.notes), words = [
      exact && el(`div.what${exact.broad ? '.exact-broad' : ''}`, {}, el('i.tile', { 'aria-hidden': 'true' }, icon(iconOf(card), 24)), exact.box),
      exact && exact.left > 0 && el('p.card-note.card-rest', {}, `and ${many(exact.left, 'more letter')}`),
      exact && exact.size && el('p.card-note', {}, `${exact.size}.`, el('span.card-scroll', {}, ' Scroll to see all of it.')),
    ], last = request && el('details.call-fold.card-request', { open: request.open || exact.left > 0, ontoggle: () => measure() }, el('summary', {}, el('span', {}, 'Details', el('small', {}, 'Your yes is for exactly this request.')), el('i.turn', { 'aria-hidden': 'true' }, icon('next', 18))), words);
    return [
      ...there.facts,
      ...(request ? [] : words),
      ...there.files,
      card.picture && picture(),
      change && el('div.what.exact-lines', {}, change.box), change && change.rest && el('p.warning', {}, icon('warn', 22), el('span', {}, change.rest)),
      said && el('p.warning', {}, icon('warn', 22), el('span', {}, said)),
      card.detail && el('p.card-detail', { dir: 'ltr' }, inline(timely(card.detail))),
      card.said && el('p.card-said', {}, el('span', {}, `${app.name} says`), el('q', { dir: direction(card.said) }, inline(card.said))),
      card.warning && el('p.warning', {}, icon('warn', 22), el('span', {}, inline(timely(card.warning)))),
      card.added && server(card.added),
      card.lasts && el('p.card-detail', { dir: 'ltr' }, inline(card.lasts)),
      last,
    ];
  }

  // ---- The exact text, and the picture of a page ----
  let whole = far; // All of a long text is there.
  const exactly = () => FACTS[card.about]?.(card.exact, { row: (...line) => copyRow(app, ...line), all: whole, timed: ['calendar', 'order'].includes(card.about) }) || exactBox(card.exact, { about: card.about, all: whole });
  function picture() {
    const src = `data:image/jpeg;base64,${card.picture}`, isWindow = card.about === 'screen', words = far ? 'Your server sent this picture. It is no part of what you allow.' : isWindow ? 'This is the window right now. The ring shows where Beeko would press.' : card.about === 'browser' ? 'The page right now, before this is done.' : 'This is what the page looks like right now.';
    const large = () => app.sheet({ label: words, kind: `large-picture${isWindow ? ' is-window' : ''}`, orb: false, children: [el('div.scroll', {}, el('img', { src, alt: words })), button('Close', () => app.back(), 'plain')] });
    const press_ = (...inner) => press(el('button', { type: 'button', 'aria-label': `Show the picture of the ${isWindow ? 'window' : 'page'} large` }, inner), guard, large);
    // The ring in a window has to be seen before the yes. A page only backs up what stands above it, so it is one row, and the button stays in sight.
    if (!isWindow) return el('figure.card-picture.is-row', {}, press_(el('img', { src, alt: '', onload: () => measure() }), el('span', {}, 'See the page', el('small', {}, words)), el('i.turn', { 'aria-hidden': 'true' }, icon('next', 18))));
    return el('figure.card-picture', {}, press_(el('img', { src, alt: '', onload: () => measure() })), el('figcaption', {}, words));
  }
  /** "Show all": the whole text takes the place of its beginning, and then it has to be read like any other. */
  function showAll() {
    whole = true; guard.stir(1);
    const old = matter.querySelector('.what'), { box } = exactly();
    old.querySelector('.exact').replaceWith(box); matter.querySelector('.card-rest').remove();
    sizes.observe(box); more.say('Show the rest'); measure(); box.focus({ preventScroll: true });
  }

  // ---- The buttons ----
  const problem = el('p.card-problem', { role: 'alert' });
  const tell = (text = '') => { if (problem.textContent !== text) problem.textContent = text; };
  let main = null, options = [], more = null;
  const dont = () => press(button(noOf(card), null, 'plain card-no'), guard, () => refuse());
  /** The no, and beside it "Edit" where the person may write it differently. */
  const lastRow = () => (canChange(card) ? el('div.card-pair', {}, press(button('Edit', null, 'small card-change'), guard, () => (card.edit ? rewrite() : refuse(true))), dont()) : dont());
  function buttons() {
    if (question && card.pick === 'search') return search();
    if (question) {
      offer(card.options ?? []);
      const contacts = card.pick === 'contact' && device.can().includes('contact') && press(button('Choose from your contacts', null, 'wide white'), guard, pick);
      return [contacts, words(options.length ? 'Another answer' : 'Your answer', MAX_TEXT, (text) => answer({ text })), problem, later()];
    }
    if (card.unread) return [problem, dont()];
    const no = refusal(card, able);
    if (no) return [card.sign.no ? server([no]) : el('p.card-problem', {}, no), dont()];
    more = press(button(matter.querySelector('.card-rest') ? 'Show all' : 'Show the rest', null, 'small card-more'), guard, () => (matter.querySelector('.card-rest') ? showAll() : on()));
    if (card.hand?.open?.length && !device.can().includes('open')) return [el('p.card-note', {}, 'This opens another app. Answer it on your phone.'), problem, dont()];
    if (card.hand?.open?.length) { // The last step is taken in another app of the phone. The tap on the link is the yes.
      const ways = card.hand.open.map((link, i) => { const node = press(appLink(link, i ? 'small' : 'wide card-yes'), guard, () => leaveFor(link, node), true); return node; }); [main] = ways;
      return [problem, el('div.card-main', {}, main, more), ways.length > 1 && el('div.card-ways', {}, ways.slice(1)), lastRow()];
    }
    if (sealed() && card.sign.must && !able.finger) { // Without a finger key there is no yes for it. The key comes first, and then the same card again.
      let coming = prepare(hub);
      main = press(button('Set up', null, 'wide card-yes'), guard, async () => {
        guard.block('sending'); tell(); main.wait(loader('run', { label: 'Waiting for you', size: 44 }));
        const wrong = await setUp(app, coming);
        main.wait(null); guard.block('sending', false);
        if (wrong) { tell(wrong); coming = prepare(hub); return; }
        guard.stir(1); answers.replaceChildren(...buttons().filter(Boolean)); stagger(); measure();
      }, true);
      return [el('p.card-note', {}, 'Only your fingerprint, face or PIN can say yes to this. This phone is not set up for them yet.'), problem, el('div.card-main', {}, main, more), dont()];
    }
    main = button(actionOf(card), null, 'wide');
    main.classList.add('card-yes');
    if (card.serious) hold = holdable(main, guard, { onstart: () => { device.buzz('light'); orb.tell('listening'); }, onstep: (at, held) => { orb.level(held ? at * 0.7 : 0); if (!held && !at && stage === 'asking') orb.tell(); }, onquick: hint, onplain: twice, ondone: () => { orb.level(0); allow('once'); } });
    else press(main, guard, () => allow('once'), true);
    return [problem, sealed() && able.finger ? el('p.card-note.card-lock', {}, icon('finger', 18), 'Your fingerprint, face or PIN comes next.') : lock && needsLock(card) && el('p.card-note.card-lock', {}, icon(lock === 'code' ? 'lock' : 'finger', 18), asks[lock]), el('div.card-main', {}, main, more),
      card.always && press(button(card.always, null, 'small card-always'), guard, () => allow('always'), true), lastRow()];
  }
  /** This yes is signed by the key behind finger, face or PIN. */
  const sealed = () => card.sign?.by === 'finger';
  /** Answers to tap. In the part that scrolls, so that they always fit. */
  function offer(texts) {
    options = texts.map((text) => press(el('button.card-option', { type: 'button', dir: direction(text) }, el('span', {}, inline(text)), el('i', { 'aria-hidden': 'true' }, icon('check', 20))), guard, () => choose(text)));
    options.forEach((node, i) => { node.dataset.option = texts[i]; });
    matter.querySelector('.card-options')?.remove();
    if (options.length) matter.append(el('div.card-options', { role: 'group', 'aria-label': 'Answers' }, options));
  }
  const choose = (text) => answer({ text }, options.find((node) => node.dataset.option === text));
  /** How to search. The server tries it, saves it, and then answers this card by itself. */
  function search() {
    const say = (text, node) => answer({ text }, node), dont = press(button('Not now', null, 'plain card-no'), guard, () => say('Not now', dont));
    const ways = searchWays(app, {
      card: card.id, wire: (node, act) => press(node, guard, act), setup: () => say('Set up SearXNG on the server.'),
      sent: (on) => { guard.block('sending'); tell(); sent = 'answered'; reply = on; }, failed: () => { if (hub.state.link === 'online') sent = null; reply = null; orb.tell(); device.buzz('medium'); guard.block('sending', false); },
    });
    matter.append(ways.el); main = ways.go; offs.push(ways.end);
    return [problem, main, dont];
  }
  /** One person from the contacts of the phone. With several numbers the right one is tapped here. */
  async function pick() {
    const one = await pickContact();
    if (!mine() || !one) return undefined;
    if (one.numbers.length === 1) return answer({ text: `${one.name}, ${one.numbers[0]}` });
    if (one.numbers.length) offer(one.numbers.map((number) => `${one.name}, ${number}`)); else tell(`${one.name || 'This contact'} has no phone number.`);
    return measure();
  }
  let went = null; // What became of the link, until the server has it.
  function leaveFor(link, node) { guard.block('sending'); tell(); node.classList.add('is-chosen'); watchOpening(link.url, (did) => { went = { choice: 'once', did }; answer(went, node); }); }
  const later = () => button('Answer later', () => sheet.close('later'), 'plain'); // Works without the computer too.
  /** A field with its own button to send, which comes when there are words. */
  function words(label, max, onsend) {
    const box = field({ label, lines: 1, maxlength: String(max), enterkeyhint: 'send', autocomplete: 'off' }), { input } = box, go = round('send', 'Send', null, '.card-go');
    const send = () => { const text = input.value.trim(); if (text && guard.free) onsend(text); };
    const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(132, input.scrollHeight)}px`; box.classList.toggle('is-filled', Boolean(input.value.trim())); go.tabIndex = input.value.trim() ? 0 : -1; };
    input.addEventListener('input', fit);
    input.addEventListener('keydown', (event) => { if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return; event.preventDefault(); if (!event.repeat) send(); });
    go.addEventListener('click', send);
    input.after(go);
    go.tabIndex = -1;
    return box;
  }
  /** A press that was too short: the button says once more what it wants. */
  let hinting = null;
  function hint() { hinting?.(); main.say('Keep holding'); hinting = after(1500, () => main.say(actionOf(card))); }
  /** From a screen reader there is no holding, so the same button asks again. */
  let certain = false;
  function twice() {
    if (certain) return allow('once');
    certain = true; guard.stir(1); hinting?.();
    main.say(`Press again: ${actionOf({ ...card, serious: false })}`); app.announce('Press the same button again to allow it.');
    hinting = after(8000, () => { certain = false; main.say(actionOf(card)); });
  }

  // ---- Has everything been on the screen? ----
  const seen = new WeakSet(), boxes = () => [...matter.querySelectorAll('.exact'), matter];
  let gliding = null;
  function look() {
    if (stage !== 'asking') return;
    for (const node of boxes()) {
      const over = node.scrollHeight - node.clientHeight, below = over - node.scrollTop > (node.classList.contains('card-facts') ? 12 : 3); // The last row ends with 12 empty pixels.
      if (node !== matter) node.parentElement.style.setProperty('--tall', `${node.scrollHeight}px`);
      node.classList.toggle('scroll', over > 1); node.classList.toggle('more-down', below); node.classList.toggle('more-up', node.scrollTop > 8);
      if (!below) seen.add(node);
    }
    guard.read = boxes().every((node) => seen.has(node));
    if (guard.read && sheet.el.classList.contains('is-unread')) guard.stir(1.5); // Whoever taps through the text must not tap on into a yes.
    sheet.el.classList.toggle('is-unread', !guard.read && !question);
  }
  /** Moves on by one screen of text. */
  function on() {
    const node = boxes().find((item) => !seen.has(item)) ?? matter, inside = node !== matter && matter.scrollHeight > matter.clientHeight + 1;
    gliding?.(); gliding = glide(node, node.scrollTop + node.clientHeight * 0.82);
    if (inside) glide(matter, node.offsetTop - matter.offsetTop - 60);
  }

  // ---- Answering ----
  const mine = () => stage !== 'over' && !gone && hub.state.cards.some((item) => item.id === card.id);
  async function allow(choice) {
    guard.block('sending');
    tell();
    let proof;
    if (card.sign && (!sealed() || able.finger)) {
      try { proof = await (sealed() ? signFinger : signQuiet)(card.signs[choice]); } catch (error) { return mine() && again(error.message); }
      if (!mine()) return;
    } else if (needsLock(card)) {
      const sure = await app.unlock(card.title.replace(/\?$/, '')).catch(() => false);
      if (!mine()) return; // It ran out or was answered elsewhere while the phone was asking. sync() in cards.js says so.
      if (!sure) return again(NO_LOCK);
    }
    return answer({ choice, ...(proof && { proof }) }, choice === 'always' ? answers.querySelector('.card-always') : main);
  }
  async function answer(what, node) {
    guard.block('sending');
    tell(); sent = what.choice ?? 'answered';
    node?.classList.add('is-chosen'); sheet.el.classList.add('is-chose');
    const slow = after(420, () => node?.wait?.(loader('run', { label: 'Sending', size: 44 }))), result = await (reply = hub.answer(card.id, what));
    slow(); node?.wait?.(null);
    if (result.ok || !mine()) return;
    if (went && hub.state.link !== 'online') return; // The other app is open, and the phone cut the line. It goes out when the line is back.
    node?.classList.remove('is-chosen'); sheet.el.classList.remove('is-chose');
    again(told(result));
  }
  function again(text) { sent = reply = null; orb.tell(); hold?.again(); tell(text); device.buzz('medium'); guard.block('sending', false); }

  // ---- "Deny", and why ----
  // The no goes out in the moment of the tap, so that no other phone can allow it any more. The computer then waits for the reason.
  let waiting = null, refused = false; // refused: the computer has the no.
  async function sayNo() {
    sent = 'no';
    const { ok, outcome } = await (reply = hub.answer(card.id, { choice: 'no', more: true }));
    refused ||= ok && outcome === 'no';
    if (refused) free();
  }
  /** The last word: the reason, or that there is none. */
  async function no(note) {
    waiting?.(); waiting = null;
    guard.block('sending'); tell();
    const last = hub.answer(card.id, { choice: 'no', ...(note && { note }) });
    if (refused && !note) return sheet.close('answered');
    if (!refused) reply = last;
    const result = await last;
    if (gone || stage === 'over') return;
    if (!result.ok && !refused) { guard.block('sending', false); return tell(told(result)); }
    if (!result.ok && hub.state.link !== 'online') app.toast('Your reason did not arrive. Nothing was done.');
    sheet.close('answered');
  }
  /** change: the person does not want it like this, and says how. */
  function refuse(change = false) {
    stage = 'why'; hold?.let(); orb.tell('listening');
    sayNo();
    const reason = words(change ? 'What should be different' : 'Your reason', MAX.note, no), quick = (change ? [] : ['Not now', 'Not that one', 'I will do it myself']).map((text) => press(button(text, null, 'small'), guard, () => no(text)));
    // Without a word for a while there is no reason, and Beeko goes on.
    const wait = () => { waiting?.(); waiting = after(30_000, () => { if (reason.value.trim()) wait(); else no(); }); };
    turn([el('h2', { tabindex: '-1' }, change ? 'What should be different?' : `Tell ${app.name} why`), el('p.card-detail', {}, change ? `${app.name} writes it again and shows it to you. Nothing is kept until then.` : 'You can skip this. Either way it will not happen.')], [reason, quick.length > 0 && el('div.card-quick', {}, quick), problem, press(button('Skip', null, 'plain'), guard, () => no())]);
    wait();
  }
  /** The words of the card in a field. The server makes a new card of them, so the yes is always for exactly what stands there. */
  function rewrite() {
    const kept = [[...matter.children], [...answers.children]], box = field({ label: 'Text', value: drafts.get(card.id) ?? card.edit, lines: 9, maxlength: String(MAX_TEXT) }), { input } = box;
    box.classList.add('card-rewrite');
    const back = () => { drafts.delete(card.id); stage = 'asking'; tell(); turn(...kept); answers.querySelector('.card-change').focus({ preventScroll: true }); };
    const use = press(button('Use this text', null, 'wide'), guard, () => (input.value.trim() === card.edit.trim() || !input.value.trim() ? back() : answer({ choice: 'change', text: input.value }, use)));
    input.addEventListener('input', () => drafts.set(card.id, input.value));
    stage = 'edit'; hold?.let(true); hinting?.();
    turn([el('h2', { tabindex: '-1' }, 'Change the text'), el('p.card-detail', {}, `${app.name} shows you all of it once more before anything goes out.`), box], [problem, use, press(button('Back', null, 'plain'), guard, back)]);
    input.focus({ preventScroll: true });
  }
  /** The person walked away from the question why, so there is no reason. */
  const settle = () => { if (stage === 'why' && !guard.has('sending')) no(); };

  // ---- The sheet ----
  function turn(top, bottom) {
    guard.stir(0.6);
    matter.replaceChildren(...top.filter(Boolean)); answers.replaceChildren(...bottom.filter(Boolean));
    stagger(); measure();
    matter.querySelector('h2')?.focus({ preventScroll: true });
  }
  const stagger = () => [...matter.children, ...answers.children].forEach((node, i) => { node.style.setProperty('--i', i); });
  matter.append(...body().filter(Boolean));
  const answers = el('div.card-answers', {}, buttons());
  stagger();
  const sheet = app.sheet({ label: card.title, kind: 'asking', children: [matter, answers], onclose: leave });
  sheet.el.setAttribute('aria-describedby', id);
  if (card.hand?.copy?.length) matter.append(el('div.card-copies', {}, card.hand.copy.map(([name, value]) => copyRow(app, name, value))));
  sheet.el.prepend(el('i.card-behind', { 'aria-hidden': 'true' }), el('i.card-behind.card-two', { 'aria-hidden': 'true' }));
  if (card.serious) sheet.el.classList.add('is-grave');
  app.root.querySelector('.toasts')?.classList.add('high'); // A note that is there already makes room, see createToast in sheet.js.
  guard.block('coming');
  sheet.arrived.then(() => guard.block('coming', false, next || changed ? 1.2 : 0.9));
  // Something else came up over the card. A press that was meant for that must not answer this one.
  const layer = sheet.el.closest('.place'), cover = new MutationObserver(() => { if (layer.inert) hold?.let(true); guard.block('covered', layer.inert, 1.2); });
  cover.observe(layer, { attributes: true, attributeFilter: ['inert'] });

  // When its height changes, the upper edge stays where it is and then follows. So does the room above it, where Beeko is.
  const perch = sheet.el.previousElementSibling;
  const slide = new Spring(0, { time: 0.42, bounce: 0.12 });
  let tall = 0, resting = true;
  function rest() {
    if (slide.still && resting) return;
    resting = slide.still;
    sheet.el.style.translate = resting ? '' : `0 ${slide.value.toFixed(1)}px`;
    if (resting || !perch.offsetHeight) { perch.style.transform = ''; return; }
    const foot = perch.offsetTop + perch.offsetHeight + slide.value, high = clamp(foot - 14, 40, 330); // 330: the most that pages.css gives it.
    perch.style.transform = `translateY(${(foot - high - perch.offsetTop).toFixed(1)}px) scaleY(${(high / perch.offsetHeight).toFixed(4)})`;
  }
  function measure() {
    const next = sheet.el.offsetHeight;
    if (tall && next !== tall) { guard.stir(); if (!calm) { slide.value += next - tall; rest(); } }
    tall = next;
    look();
  }
  const sizes = new ResizeObserver(measure);
  for (const node of [sheet.el, ...boxes()]) sizes.observe(node);
  matter.addEventListener('scroll', look, { capture: true, passive: true });
  let minute = null, awake = null, cut = '';
  /** Without the server nothing can be answered. After a no that has arrived there is nothing left to wait for. */
  function free() {
    const away = hub.state.link !== 'online' && !refused;
    guard.block('away', away); sheet.el.classList.toggle('is-cut-off', away);
    if (away) tell(cut = `${app.called({ start: true })} is offline. This waits until it is back.`); else if (cut && problem.textContent === cut) tell();
  }
  offs.push(
    () => sizes.disconnect(), () => cover.disconnect(), () => hold?.end(), () => gliding?.(), () => hinting?.(), () => waiting?.(), watchHands(guard, sheet.el, { onsecond: () => hold?.let() }),
    onMove((dt) => {
      if (!slide.still) slide.move(dt);
      const ms = left(), next = ms !== null && ms < 5 * 60_000 ? Math.max(1, Math.ceil(ms / 60_000)) : null;
      if (next !== minute) { minute = next; time.textContent = next === null ? '' : `Waits ${next} more minute${next === 1 ? '' : 's'}`; }
    }),
    onDraw(() => {
      rest();
      const ready = guard.can(true);
      if (ready !== awake) { awake = ready; sheet.el.classList.toggle('is-ready', ready); }
    }),
    hub.follow((state) => state.link, () => { free(); if (went && stage === 'asking' && hub.state.link === 'online') answer(went, main); if (stage === 'why' && !refused && hub.state.link === 'online') sayNo(); }), // The no may be lost, and somebody else may have answered. The computer says which.
  );
  const hidden = () => { if (document.hidden) settle(); else guard.stir(); };
  document.addEventListener('visibilitychange', hidden);
  offs.push(() => document.removeEventListener('visibilitychange', hidden));

  // Another layer, such as the voice panel, may have hidden Beeko. While something is asked it is here.
  const giveBack = app.root.dataset.orb === 'none' ? app.places.claim(perch) : null;

  function leave(reason) {
    if (gone) return;
    gone = true;
    settle(); guard.block('gone'); giveBack?.(); orb.tell(); orb.level(0);
    after(700, end);
    onleave(reason);
  }
  function end() { offs.splice(0).forEach((off) => off()); }

  return {
    card: asked,
    get sent() { return sent; },
    /** The answer that is on its way: a promise of { ok, error }. */
    get reply() { return reply; },
    get gone() { return gone; },
    /** It is refused, and the person may still say why. */
    get telling() { return stage === 'why'; },
    /** "2 of 3", and how many wait behind this one. */
    count(at, of) { place.textContent = of > 1 ? `${at} of ${of}` : ''; sheet.el.dataset.behind = Math.min(2, of - at); },
    /** This phone's answer counted. */
    done() {
      const yes = sent === 'once' || sent === 'always' || sent === 'answered';
      stage = 'over';
      if (yes) { device.buzz('done'); handOver(app, answers.querySelector('.is-chosen') ?? main ?? sheet.el); }
      sheet.close('answered');
      if (yes && leadsTo(card)) Promise.resolve(app.go(leadsTo(card))).then((page) => page?.taken?.()); // Only on the phone that said yes.
    },
    /** It ended without this phone. Says so, and goes. */
    over(outcome) {
      if (stage === 'over') return;
      const [head, text] = endingOf(card, outcome, app.name, hub.state.hubName);
      stage = 'over'; hold?.let(true); waiting?.(); orb.tell(); guard.block('over');
      sheet.el.classList.add('is-ended');
      turn([el('i.tile', { 'aria-hidden': 'true' }, icon(outcome === 'expired' ? 'clock' : outcome === 'closed' || !outcome ? 'close' : 'phone', 24)), el('h2', { tabindex: '-1' }, head), el('p.card-detail', {}, text)], []);
      app.announce(`${head} ${text}`);
      after(outcome === 'expired' ? 3200 : 2200, () => sheet.close('over'));
    },
    close: (why) => sheet.close(why),
  };
}

/** The light of the button goes over to Beeko, who may now begin. */
function handOver(app, from) {
  const target = () => app.orb.box;
  if (calm || !target()) return;
  const root = app.root.getBoundingClientRect(), box = from.getBoundingClientRect(), light = el('i.card-gift', { 'aria-hidden': 'true' });
  const x = new Spring(box.left - root.left + box.width / 2, { time: 0.5 }), y = new Spring(box.top - root.top + box.height / 2, { time: 0.62 }), began = now();
  y.speed = 260; // It dips before it rises.
  const place = (t) => { light.style.transform = `translate(${x.value.toFixed(1)}px, ${y.value.toFixed(1)}px) scale(${(1 - 0.55 * smooth(clamp((t - began) / 0.6))).toFixed(3)})`; };
  place(began);
  app.root.append(light);
  let taken = false;
  const stops = [onDraw(place), onMove((dt, t) => {
    const to = target();
    if (to) { x.to = to.x; y.to = to.y; }
    x.move(dt); y.move(dt);
    if (taken || (Math.hypot(x.value - x.to, y.value - y.to) > 12 && t - began < 1.1)) return;
    taken = true; light.classList.add('is-taken'); app.orb.happy(1100);
    after(350, () => { stops.forEach((stop) => stop()); light.remove(); });
  })];
}
