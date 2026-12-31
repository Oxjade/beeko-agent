// One message in the chat, made of parts. arrange() says which parts there should be, and the glide moves them.
import { dotSign } from '../../look/signs.js';
import { after, now } from '../../look/motion.js';
import { reach } from './away.js';
import { allSteps, cardReady, foldLine, isLost, outcome, planCard, spentOn, split, spoken, stepRow, stepsOf, sum, watchButton, wordOf } from './chat-steps.js';
import { writer } from './chat-write.js';
import { el } from './dom.js';
import { fileCard } from './files.js';
import { icon } from './icons.js';
import { button, inClock } from './parts.js';
import { grow, settle } from './text.js';
import { canRead } from './who-speaks.js';

const LEAST = 0.5;   // Seconds a status word stays, so that it can be read.
const FADED = 1.2;   // Seconds after which a new word is surely there.
const LONG = 480;    // Characters of a message of your own that are shown before "Show all".

/** Keeps the parts of one line in step with a list of { key, make, from, below, by, into }. */
function partsOf(line, move) {
  const parts = new Map(), get = (key) => parts.get(key)?.el;
  return {
    get,
    /** into: where a part goes when it leaves now, if that is another place than the one it was made with. */
    set(wanted, into = {}) {
      const before = new Map(parts), keys = new Set(wanted.map(({ key }) => key));
      for (const want of wanted) {
        let part = parts.get(want.key);
        if (!part) { part = { el: want.make() }; parts.set(want.key, part); move.enter(part.el, { from: want.from && before.get(want.from)?.el, below: want.below, by: want.by }); }
        part.into = want.into;
      }
      for (const [key, part] of before) if (!keys.has(key)) { parts.delete(key); move.leave(part.el, { into: get(key in into ? into[key] : part.into) }); }
      let at = null; // Only what is out of place is touched. Whatever is moved in the page starts its animations again.
      for (const { key } of wanted) {
        const node = get(key), place = at ? at.nextElementSibling : line.firstElementChild;
        if (node !== place) line.insertBefore(node, place);
        at = node;
      }
    },
    end() { for (const { el: node } of parts.values()) node.end?.(); },
  };
}
/** What a tap on "Continue" says. last: nothing was said since. */
const goOn = (asked = '', last) => { const [line] = asked.trim().split('\n'); return last || !line ? 'Continue.' : `Continue with this: ${line.length > 90 ? `${line.slice(0, 90).replace(/\s\S*$/, '')}…` : line}`; };
/** The text of a reply. The server writes the times of its schedules as "08:00", and here they stand as the clock of the phone shows them. Only its own sentences are touched. */
export const saidAt = ({ text, from, opens }, how) => (from?.job === 'rounds' && !opens ? inClock(text, how) : from ? text.replace(/^Reminder from .{0,24}:\d\d, late|(get|again) at \d\d:\d\d\.$/, (part) => inClock(part, how)) : text);
/** What few messages have: the card of a morning brief, why it came, a link to another app, a call. That code is loaded when the first one is shown. load() gives the function that makes it. */
function later(load, chat, message, instead) {
  const box = el('div.itself');
  let end = null, over = false, news = null;
  const put = (node) => { if (over || !node) return; end = node.end; if (news) node.show?.(...news); chat.move.change(() => box.append(node)); };
  /** What changed. Only a part that lives on has a use for it. */
  box.show = (...all) => { news = all; box.firstChild?.show?.(...all); };
  box.end = () => { over = true; end?.(); };
  load().then((make) => put(make(chat, message)), () => put(instead?.()));
  return box;
}
const brief = async () => (await import('./chat-brief.js')).briefCard, found = async () => (await import('./chat-brief.js')).foundCard, why = async () => (await import('./chat-brief.js')).whyLine, links = async () => (await import('./apps.js')).waitingLinks, call = async () => (await import('./apps.js')).talkFold, sources = async () => (await import('./chat-sources.js')).sourcesFold, team = async () => (await import('./chat-helpers.js')).helpersCard;
const dayPart = (text) => ({ key: 'day', make: () => el('p.day', {}, text) });

/** What the person wrote. */
export function yourLine(chat, first) {
  const { app, move } = chat, line = el('div.msg.mine', { role: 'group', 'aria-label': 'You' }), parts = partsOf(line, move);
  let message = first, day = '', late = false, whole = first.text.length <= LONG && first.text.split('\n').length <= 10, off = null;
  const words = el('div.words', { dir: 'auto' });
  const start = () => { const some = message.text.split('\n').slice(0, 10).join('\n').slice(0, LONG), end = some.search(/\s\S*$/); return `${(end > LONG / 2 ? some.slice(0, end) : some).trimEnd()}…`; };
  const note = () => ({ waiting: `${app.name} will read this next`, kept: `Will send when ${app.called()} is back`, sending: late && 'Sending' })[message.state];

  function arrange() {
    words.textContent = whole ? message.text : start();
    const state = message.state, text = note();
    parts.set([
      day && dayPart(day),
      { key: 'words', make: () => words, by: 76 },
      !whole && { key: 'all', make: () => button('Show all', () => { whole = true; move.change(arrange); }, 'small soft-button') },
      text && { key: `note ${state}`, make: () => el('div.tail', {}, el('small', {}, text), state === 'kept' && button('Take back', takeBack, 'small soft-button')), by: 0 },
    ].filter(Boolean));
  }
  function takeBack() { app.hub.unsay(message.id); chat.fill(message.text); }
  function follow() { if (message.state === 'sending') off ??= after(900, () => { late = true; if (message.state === 'sending') move.change(arrange); }); }
  arrange(); follow();
  return {
    el: line, get message() { return message; },
    update(next, more) { message = next; day = more.day; arrange(); follow(); },
    end() { off?.(); },
  };
}

/** What Beeko says and does. */
export function beekoLine(chat, first, { live: started, day: firstDay }) {
  chat.fileCard = fileCard; // For thing.js, which is loaded later. An import there would put files.js into a part of its own.
  const { app, move } = chat, line = el('div.msg.its', { role: 'group', 'aria-label': app.name }), parts = partsOf(line, move);
  let message = first, day = firstDay, live = started, over = !started, last = false, rest = false, picked = false, away = false;
  let covered = 0, opened = false, folded = !started, plain = '', changes = [];
  const files = new Map();

  // ---- Words ----
  let words = el('div.words');
  // As the message is when somebody taps, because the server may say late that it holds something from outside.
  const options = { onlink: (address, more) => chat.follow(address, { ...more, outside: message.outside, live }), oncopy: (code, copy) => copied(code, copy) };
  let loose = null; // Until the words that faded in are put together again.
  const write = writer((text, done) => move.change(() => {
    if (!text) settle(words); // What is taken back stands still, so it only fades and does not write itself again.
    if (text) grow(words, text, { ...options, open: !done || Boolean(message.status || message.cut), fresh: (!over || live) && text.length - plain.length < 1500 }); // Where a reply was broken off, half signs stay away.
    if (text && !done && !chosen()) settle(words, FADED);
    plain = text;
    arrange();
    if (!text) words = el('div.words'); // What was taken back fades away as it was, and the next words start on a new page.
    if (done && live === false) finish();
  }));
  const chosen = () => words.contains(getSelection()?.anchorNode); // Someone marks words in it, so they stay as they are.
  const tidy = () => { loose?.(); loose = after(1400, () => { if (!chosen()) settle(words); }); };

  /** What it said before it did something: its own words, a little quieter. */
  const told = (step) => { const node = el('div.words.told'); grow(node, step.text, options); return node; };

  // ---- The status word, always for long enough to be read ----
  let sign = null, wanted = null, said = null, since = -1, turning = null;
  const row = el('div.now'), doing = el('span.doing'), watch = watchButton(() => see());
  row.end = () => { if (!over) return; sign?.remove(); sign = said = null; doing.replaceChildren(); }; // It fades with its words in it, and is empty afterwards.
  /** Opens the place "At work". What stands for the work here goes along, and comes back. */
  const see = () => app.go('work', { id: message.id, from: { box: () => (parts.get('plan') ?? parts.get('fold') ?? line).getBoundingClientRect(), has: () => Boolean(parts.get('plan')), lend: (...how) => parts.get('plan')?.lend(...how), back() { const card = parts.get('plan'); card?.back(); return Boolean(card); } } });
  function status({ verb, text = '' }) { wanted = { verb, text }; turn(); }
  function turn() {
    if (over || !wanted || (said && said.verb === wanted.verb && said.text === wanted.text)) return;
    const left = LEAST - (now() - since);
    if (left > 0 && said) { turning ??= after(left * 1000, () => { turning = null; turn(); }); return; }
    if (!sign) { sign = dotSign(wanted.verb, { word: wordOf(wanted), size: 40, enter: said !== null || move.on }); row.append(sign, doing, watch); } else sign.verb(wanted.verb, wordOf(wanted));
    if (said?.text !== wanted.text) {
      const old = doing.lastElementChild;
      if (old) { old.classList.add('old'); after(260, () => old.remove()); }
      if (wanted.text) doing.append(el('span', { dir: 'auto' }, wanted.text));
    }
    said = wanted; since = now();
    showPlan();
  }
  /** What leads to "At work" here: the card, the status word, or the line that says that the computer is away. */
  const ways = () => ['plan', 'now', 'away'].map((key) => parts.get(key)?.querySelector('.watch')).filter(Boolean);
  const holds = () => ways().includes(document.activeElement);
  /** What stands for the work here now, for whoever comes back from it with the keyboard. */
  const seat = () => parts.get('plan')?.querySelector('.watch') ?? parts.get('fold') ?? ways()[0];
  const showPlan = () => parts.get('plan')?.show(message, said?.verb, { over, away });
  /** Everything has been said. The status word makes room for what can be done with the reply. */
  function finish() {
    if (over || !write.done) return;
    const left = LEAST - (now() - since);
    if (left > 0) { turning?.(); turning = after(left * 1000, () => { turning = null; finish(); }); return; }
    turning?.(); turning = null;
    move.change(() => { const here = holds(); over = true; folded = true; arrange(); if (!row.isConnected) row.end(); if (here) seat()?.focus({ preventScroll: true }); }, { time: 0.5 });
    tidy();
    chat.settled(message);
  }

  // ---- Afterwards ----
  const does = el('div.acts'), below = el('div.now', {}, does);
  function actions() {
    if (does.childElementCount) return;
    const copy = el('button', { type: 'button', 'aria-label': 'Copy this reply', onclick: () => copied(message.text, copy) }, icon('copy', 20));
    const read = el('button', { type: 'button', 'aria-label': 'Read this reply aloud', onclick: () => chat.reader.toggle(message) }, icon('sound', 20));
    does.append(copy);
    if (!app.demo && canRead(app)) does.append(read);
    if (app.demo) import('./talk-demo.js').then(({ heardInDemo }) => { if (heardInDemo(message.text)) does.append(read); }).catch(() => {}); // Only what Beeko can say in the demo.
  }
  async function copied(text, copy) {
    if (!(await app.device.copy(text))) return void app.toast('Copying is not allowed here. Hold the text to select it.', { bad: true });
    app.announce('Copied'); app.device.buzz('light');
    const before = [...copy.childNodes], name = copy.getAttribute('aria-label');
    if (copy.classList.contains('ok')) return;
    copy.classList.add('ok');
    copy.replaceChildren(name ? icon('check', 20) : 'Copied');
    after(1600, () => { copy.classList.remove('ok'); copy.replaceChildren(...before); });
  }
  function note() {
    const { status: how, error, cut, about } = message;
    const text = how === 'stopped' ? 'You stopped this reply.' : how === 'error' || error ? error || 'Something went wrong.' : cut ? 'This got too long and ends here.' : '';
    if (!text) return null;
    const asked = chat.before(message), again = cut && !how ? rest && button('Continue', () => chat.say(goOn(asked, last)), 'small soft-button') : last && asked && button('Try again', () => chat.say(asked), 'small soft-button');
    return { key: `note ${how} ${Boolean(again)}`, from: 'now', make: () => el('div.tail', {}, how === 'error' && el('i', { 'aria-hidden': 'true' }, icon('warn', 18)), el('small', {}, text), about === 'model' && button('Open settings', () => app.go('settings'), 'small soft-button'), again) };
  }
  /** The computer looked at the result, and it is not right or not sure. That belongs below the answer, where nobody misses it. */
  function doubt() {
    const { check } = message, how = outcome(message);
    if (!check?.text || !(['wrong', 'look'].includes(how) || (how === 'part' && check.state === 'failed' && isLost(message)))) return null;
    const again = last && how === 'wrong' && (message.from || chat.before(message)) && button('Try again', () => chat.again(message), 'small soft-button');
    return { key: `doubt ${check.text} ${Boolean(again)}`, from: 'now', make: () => el('div.tail', {}, el('i', { 'aria-hidden': 'true' }, icon('warn', 18)), el('small', { dir: 'auto' }, check.text), again) };
  }

  // ---- The parts ----
  function arrange() {
    const plan = message.plan?.length ? message.plan : null, card = plan && !folded && cardReady();
    const list = stepsOf(message).filter((step) => !(step.state === 'failed' && over && message.error?.startsWith(step.text))); // The error says the same.
    const did = list.filter((step) => !spoken(step)), { said: stays, rows, covered: many } = split(list, { answering: over || write.begun, covered });
    covered = many;
    const some = !card && (plan || covered > 0 || (over && message.used?.length > 0)), whole = some && opened, shown = over && (last || picked) && message.text, put = card || (plan && !live);
    const lines = whole ? [] : put ? list.filter(spoken).slice(card ? -1 : -3) : [...stays, ...rows], turned = !plain && Boolean(parts.get('words')); // turned: the words on the page came before a step.
    // Where things go when they are put away. Steps do not travel through words that stay.
    const into = { ...Object.fromEntries(did.map(({ id }) => [`step ${id}`, stays.length ? null : 'fold'])), ...(turned && { words: `said ${list.findLast(spoken)?.id}` }) };
    if (shown) actions();
    parts.set([
      day && dayPart(day),
      message.from && { key: 'from', make: () => el('p.from', {}, icon('clock', 16), message.from.name) },
      card && { key: 'plan', into: 'fold', from: 'now', make: () => planCard(message, { onover: () => move.change(() => { const here = holds(); folded = true; arrange(); if (here) seat()?.focus({ preventScroll: true }); }, { time: 0.6 }), onopen: see, spent: spentOn(message) }) },
      some && { key: 'fold', from: plan ? 'plan' : !stays.length && did[0] && `step ${did[0].id}`, by: 0, make: () => foldLine(() => move.change(() => { opened = !opened; arrange(); })) },
      whole && { key: 'all', into: 'fold', from: 'fold', below: true, make: () => allSteps(message, { live, words: told }) },
      whole && over && { key: 'how', into: 'fold', from: 'fold', below: true, make: () => button('See how', see, 'small soft-button') },
      ...lines.map((step) => (spoken(step) ? { key: `said ${step.id}`, from: turned && 'words', by: 0, make: () => told(step) } : { key: `step ${step.id}`, from: 'now', make: () => stepRow(step) })),
      message.steps?.some((step) => step.helper) && { key: 'team', from: 'now', make: () => later(team, chat, message) },
      message.brief || message.found ? { key: 'brief', from: 'now', make: () => later(message.brief ? brief : found, chat, message, () => el('div.words', { style: 'white-space: pre-line' }, message.text)) } : plain && { key: 'words', from: 'now', into: 'now', make: () => words },
      over && message.sources?.length > 0 && { key: 'sources', from: 'now', by: 10, make: () => later(sources, chat, message) },
      over && message.talk && { key: 'talk', from: 'now', make: () => later(call, chat, message) },
      over && message.open && { key: 'open', from: 'now', make: () => later(links, chat, message) },
      ...(message.files ?? []).map((file) => ({ key: `file ${file.id}`, from: 'now', make: () => files.get(file.id) ?? fileCard(app, file, { change: move.change, ask: () => chat.say(`Please send me ${file.name} again.`) }) })),
      ...changes.map((change) => ({ key: `change ${change.undo}`, from: 'now', make: () => changed(app, change) })),
      over && (message.why || message.opens?.[0]) && { key: 'why', from: 'now', by: 10, make: () => later(why, chat, message) },
      over && doubt(),
      over && note(),
      away && !over && { key: 'away', from: 'now', make: () => el('div.tail', {}, el('i', { 'aria-hidden': 'true' }, icon('server', 18)), el('small', {}, reach.during(app.hub.state)), !card && watchButton(see)) },
      !over && !away && { key: 'now', from: 'away', into: 'acts', by: 10, make: () => row },
      shown && { key: 'acts', from: 'now', by: 10, make: () => below },
    ].filter(Boolean), into);
    if (some) { const words = sum(message, plan ? did : did.slice(0, covered), { live }); parts.get('fold').show(over && doubt() ? { ...words, more: '' } : words, opened); }
    if (card) showPlan();
    parts.get('team')?.show(message, live);
    row.classList.toggle('only-words', Boolean(card));
    more.hidden = !over || Boolean(shown) || !message.text;
  }

  // A tap on an older reply shows what can be done with it. With a keyboard or a screen reader there is a button for that.
  const pick = () => move.change(() => { picked = !picked; arrange(); });
  line.addEventListener('click', (event) => { if (over && !last && !event.target.closest('button, a, pre, .table') && !String(getSelection())) pick(); });
  const more = el('button.more.apart', { type: 'button', 'aria-label': 'Copy or read this reply', onclick: () => { pick(); does.firstElementChild?.focus(); } }, icon('down', 18));
  line.append(more);

  function update(next, how) {
    message = next; ({ day, last, rest, changes, away = false } = how);
    if (how.live) live = true; else if (live) { live = false; }
    if (!last) picked &&= over;
    if (live) over = false;
    write.set(saidAt(message), { final: !live, now: over });
    if (live && how.status) status(how.status);
    const here = holds();
    arrange();
    if (here && !holds()) seat()?.focus({ preventScroll: true }); // The status word makes way for another line while the computer is away.
    if (!live && !over) finish();
  }
  return {
    el: line, update, seat, get message() { return message; }, get writing() { return !over; },
    reading(on) { const read = does.lastElementChild; if (!does.childElementCount) return; read.classList.toggle('on', on); read.setAttribute('aria-label', on ? 'Stop reading' : 'Read this reply aloud'); read.replaceChildren(icon(on ? 'stop' : 'sound', 20)); },
    end() { write.stop(); turning?.(); loose?.(); sign?.remove(); parts.end(); },
  };
}

const SAYS = { memory: { saved: 'I will remember: ', changed: 'I changed what I remember: ', forgotten: 'I forgot: ', tidied: 'I tidied up what I remember. ' }, job: { saved: 'New schedule: ', changed: 'Changed schedule: ', forgotten: 'Removed schedule: ' },
  order: { saved: 'New standing order: ', changed: 'Changed standing order: ', forgotten: 'Removed standing order: ' } };
/** Something Beeko changed by itself in its memory or the schedules, with the way back. */
/** change.undone: the chat is made anew each time it is opened, and must not offer again what was taken back. */
function changed(app, change) {
  const { about, how, text, when, undo, undone } = change, words = el('span', { dir: 'auto' }, undone ? 'Undone.' : `${SAYS[change.order ? 'order' : about]?.[how] ?? ''}${text}${when ? `. ${inClock(when)}.` : ''}`);
  const back = button('Undo', async () => {
    back.disabled = true;
    const result = await app.hub.undo(undo);
    if (change.undone = result.ok) { words.textContent = 'Undone.'; back.remove(); app.announce('Undone'); } else { back.disabled = false; app.toast(result.error, { bad: true }); }
  }, 'small soft-button');
  return el('div.changed', {}, el('i', { 'aria-hidden': 'true' }, icon({ job: 'clock', mail: 'mail' }[about] ?? 'brain', 18)), words, !undone && back);
}
