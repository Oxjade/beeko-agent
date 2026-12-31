// What the place "At work" shows for one reply: the four signs, the thing the blocks build, and the words.
// workOf() is pure, so the same reply always gives the same picture. Everything in it comes from something that happened.
import { called } from './called.js';
import { changes, isLost, outcome, planOf, seen, spentOn, spoken, TITLES, tookOf, wordOf } from './chat-steps.js';

/** @typedef {'not'|'now'|'wait'|'pause'|'cut'|'done'|'told'|'none'|'missed'|'part'|'unsure'|'stopped'|'failed'} SignState
 *  not yet, now, its turn but it waits for the person, its turn but the AI service is busy, its turn but the server is offline, done, it comes up, not needed, needed but not done,
 *  not all of it worked, not sure, stopped, did not work */

const WORDS = { thinking: 'Thinking', searching: 'Searching', reading: 'Reading', writing: 'Writing the answer', checking: 'Checking', sending: 'Sending', running: 'Working', waiting: 'Waiting a moment' };
const HOW = { not: 'not yet', now: 'now', wait: 'waiting for you', pause: 'waiting a moment', told: 'comes up here', cut: 'no connection', done: 'done', none: 'not needed', missed: 'not done', part: 'not all of it worked', unsure: 'not sure', stopped: 'stopped', failed: 'did not work' };
const FILE = /\.(txt|md|pdf|docx?|xlsx?|csv|pptx?|rtf|od[ts]|pages|numbers|key|jpe?g|png|gif|heic|webp|bmp|svg|mp[34]|mov|wav|zip|gz|tar|json|jsx?|tsx?|py|sh|html?|css|xml|log|ini|cfg|conf|ya?ml|toml|eml|ics|db|sqlite|epub|plist|bat|ps1|exe|dmg)$/i;
const SITE = /^(?:could not read|reading|read) (?:[\w-]+\.)+[a-z]{2,24}$/i;
const MEMORY = /\bin memory$|\bolder messages$|\ba fact$|\bskill\b|\bschedules?\b|^(setting|set) up\b|\breminder$/i;
const HOME = /\b(in )?the home$|\bthe lights$/i, SWITCH = /^(turning o(n|ff)|closing|stopping|locking|unlocking|playing|pausing|starting|changing) | is (on|off|open|closed|locked|unlocked|playing|paused)$/i;

/** Where a step happens: 'brain', 'laptop', 'globe' or 'house'. A server that says it itself is believed, otherwise the words tell. */
export function placeOf({ verb, text, where }) {
  const said = { mind: 'brain', computer: 'laptop', web: 'globe', home: 'house' }[where];
  if (said) return said;
  if (MEMORY.test(text)) return 'brain';
  if (/\b(internet|network)\b/i.test(text) || (verb === 'reading' && SITE.test(text) && !FILE.test(text))) return 'globe';
  if (HOME.test(text) || (verb === 'running' && SWITCH.test(text))) return 'house';
  return 'laptop';
}

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** "48 seconds", "3 minutes". */
export function lasted(ms) {
  const seconds = Math.max(1, Math.floor(ms / 1000)); // As the card counts them.
  if (seconds < 60) return many(seconds, 'second');
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? many(minutes, 'minute') : many(Math.round(minutes / 60), 'hour');
}

/**
 * @param {import('../../shared/protocol.js').ChatMessage} message
 * live     it is being written now.   status   the word of the server: { id, verb, text? }
 * asking   the card that waits for the person, or nothing.   name   what Beeko is called
 * away     the server cannot be reached, so nobody knows what goes on there.   server   its name
 * watched  it was written while this place was open
 */
export function workOf(message, { live = false, status = null, asking = null, name = 'Beeko', server = '', away = false, watched = false } = {}) {
  const { used = [], check = null, error } = message, plan = message.plan ?? [], steps = (message.steps ?? []).filter((step) => step.text && !spoken(step)), open = live && steps.findLast((step) => step.state === 'open' && step.verb !== 'waiting');
  away &&= live;
  const said = live && status?.id === message.id ? status : null, waiting = live && !away && Boolean(asking), pausing = live && !away && !asking && said?.verb === 'waiting'; // Not for the person: the AI service was busy, and Beeko tries it again.
  const how = live ? '' : outcome(message), ended = live ? null : ['stopped', 'error'].includes(how) ? how : 'done';
  // What the check finds missing is done at once. While that goes on, doing has its turn again.
  // The result of the check comes a moment before the end, and nothing else has its turn in between.
  const checking = live && Boolean(check) && !open, real = steps.filter((step) => step.verb !== 'waiting' && !step.helper); // What one helper did not find is a gap in the answer and no work that went wrong.
  const busy = Boolean(plan.length || steps.length || (said && !['thinking', 'waiting'].includes(said.verb)));
  const turn = !live ? '' : checking ? 'checks' : busy ? 'does' : 'plans', now = away ? 'cut' : waiting ? 'wait' : pausing ? 'pause' : 'now', places = planOf(message, live);
  const stands = (step) => (step.helper && step.verb === 'waiting' && step.state === 'open' ? 'todo' : seen(step)); // A helper that waits for its turn.
  const took = (step) => { const ms = tookOf(step, message.steps); return ms >= 1000 ? lasted(ms) : ''; };

  const refused = real.length > 0 && real.every((step) => seen(step) === 'refused');

  // ---- The signs ----
  const good = steps.filter((step) => step.state === 'done').length, bad = real.filter((step) => step.state === 'failed' && !step.later).length, went = refused ? 'missed' : bad ? (good ? 'part' : 'failed') : real.some((step) => step.state === 'stopped') ? 'stopped' : steps.length ? 'done' : 'none';
  const signs = [
    remembers(),
    plan.length ? { key: 'plans', state: 'done', count: plan.length, of: 'step', lines: plan.map((step, i) => ({ text: step.text, state: places[i], note: took(step) })) }
      : { key: 'plans', state: turn === 'plans' ? now : live ? 'not' : 'none', why: turn === 'plans' ? 'I am thinking about how to do this.' : live ? 'There is no plan so far.' : 'I did this without a plan.' },
    { key: 'does', count: good, of: 'thing', lines: steps.map((step) => ({ text: step.text, state: stands(step), note: step.helper?.doing ?? step.helper?.why ?? took(step) })),
      state: turn === 'does' ? now : live ? (turn === 'checks' ? went : 'not') : ended === 'stopped' ? 'stopped' : ended === 'error' ? (!good ? 'failed' : bad ? 'part' : 'stopped') : went, // What was cut off after something was done has not failed.
      why: steps.length ? '' : live ? (turn === 'does' ? 'I am writing the answer.' : 'I have not started yet.') : ended === 'stopped' ? 'You stopped me before I did anything.' : ended === 'error' ? 'I could not do anything.' : plan.length ? 'I noted nothing besides the plan.' : 'I only had to answer.' },
    checks(),
  ];
  function remembers() {
    if (used.length) return { key: 'remembers', state: 'told', say: `Remembers, ${used.length === 1 ? '1 thing comes' : `${used.length} things come`} up here`, count: used.length, lines: used.map(({ id, text }) => ({ id, text })) };
    if (live) return { key: 'remembers', state: 'not', how: 'nothing so far', why: 'Nothing you told me has come up so far.', more: true };
    if (!message.ended) return { key: 'remembers', state: 'none', how: 'not noted', why: 'I did not note whether I used something you told me.', more: true }; // From before Beeko took note of it.
    return { key: 'remembers', state: 'none', how: 'nothing noticed', why: 'Nothing you told me stood out here. I always keep in mind what is under About you.', more: true };
  }
  function checks() {
    const looked = (check?.looked ?? []).map((text, i) => ({ text, state: { true: 'done', false: 'failed' }[check.fine?.[i]] })), of = 'thing'; // Only what the server is sure about gets a mark.
    if (checking && check.state === 'open') return { key: 'checks', state: now, count: looked.length, of, lines: looked, why: check.text || 'I am comparing the result with what you asked.' };
    if (check && check.state !== 'open') {
      const state = check.state !== 'failed' ? 'done' : check.fine?.includes(false) ? 'failed' : 'unsure'; // That it could not be checked does not mean that something is wrong.
      return { key: 'checks', state, count: looked.length, of, lines: looked, why: check.text || (state === 'done' ? 'The result fits what you asked.' : 'I could not check this one.') };
    }
    const changed = plan.length || steps.some((step) => step.state === 'done' && changes(step));
    const nothing = !real.length ? `I only answered and changed nothing on ${called(server)}.` : real.some(changes) ? 'There was nothing to check.' : 'I only looked and changed nothing, so there was nothing to check.';
    const why = live ? 'I check when the work is done.' : ended === 'stopped' ? 'You stopped me before I could check.' : ended === 'error' ? 'I did not get that far.' : changed ? 'I did not check this one.' : nothing;
    return { key: 'checks', state: live ? 'not' : ended === 'done' && !changed ? 'none' : 'missed', why };
  }
  for (const sign of signs) {
    sign.word = sign.key[0].toUpperCase() + sign.key.slice(1);
    sign.count ??= 0; sign.lines ??= []; sign.why ??= '';
    sign.say ??= `${sign.word}, ${sign.how ?? HOW[sign.state]}${sign.count ? `, ${many(sign.count, sign.of)}` : ''}`;
  }

  // ---- The thing the blocks build ----
  const before = real.at(-1), busyWith = ['running', 'reading', 'searching', 'sending'].includes(said?.verb) && (said.text ? placeOf(said) : before ? placeOf(before) : 'laptop');
  const world = ended === 'stopped' || ended === 'error' ? 'loose'
    : ended ? (check || watched || !before ? 'brain' : placeOf(before)) // While it wrote it was in the brain, and there it stays.
      : checking ? 'brain' : open ? placeOf(open) : (waiting || pausing) && before ? placeOf(before) : busyWith || 'brain';
  const image = `${name} ${ended ? { done: 'has finished', none: refused ? 'did not do it' : 'could not do it', left: 'did not finish', stopped: 'has stopped', error: 'could not finish' }[how] ?? 'has finished' : away ? `cannot reach ${called(server)}` : waiting ? 'is waiting for you' : pausing ? 'is waiting a moment' : checking ? 'is checking the result'
    : { brain: 'is thinking', laptop: `is working on ${called(server)}`, globe: 'is looking at the internet', house: 'is working in your home' }[world]}`;

  // ---- The words ----
  const spent = spentOn(message) * 1000, time = spent ? lasted(spent) : '', did = plan.filter((step) => step.state === 'done').length;
  const news = ['fixed', 'failed'].includes(check?.state) ? signs[3].why : '', some = bad && good && how === 'part' && !(news && isLost(message)) ? `${bad} of ${real.length} things did not work.` : '';
  const line = ended === 'stopped' ? `You stopped this${time && ` after ${time}`}.` : ended === 'error' ? error || 'Something went wrong.'
    : how === 'none' ? (refused ? 'You said no, so I did not do it.' : bad ? 'That did not work.' : 'I did not do this.')
      : how === 'left' ? [`${did} of ${plan.length} steps done${time && ` in ${time}`}.`, news].filter(Boolean).join(' ')
        : ended ? [how === 'done' && `Done${time && ` in ${time}`}.`, some, news || (how === 'look' && 'I do not know how far this got.')].filter(Boolean).join(' ')
          : away ? `${called(server, { start: true })} is offline. This is how far I know.` : waiting ? asking.kind === 'browser' ? 'The browser waits for you' : `Waiting for your ${asking.kind === 'question' ? 'answer' : 'yes or no'}` : pausing ? WORDS.waiting
            : checking ? (check.text || 'Checking the result').replace(/\.$/, '') : said?.text || open?.text || WORDS[said?.verb ?? 'thinking'];
  // The time stands in the line, so the card counts.
  const looked = check?.state === 'failed' ? 0 : check?.looked?.length ?? 0, count = plan.length ? many(plan.length, 'step') : many(good, 'thing');
  const title = how === 'done' ? `${count} done${!looked ? '' : plan.length ? ' and checked' : `, ${looked} checked`}` : ended ? TITLES[how]
    : away ? TITLES.away : waiting ? 'Waiting for you' : pausing ? 'One moment' : checking ? 'Checking' : (said && wordOf(said)) ?? { writing: 'Writing', running: 'Working' }[said?.verb] ?? WORDS[said?.verb ?? 'thinking'];
  // Without a plan the card tells what was done so far. It never invents what is still to come.
  const card = plan.length ? { title, plan, steps: plan.map((step, i) => ({ id: `part ${i}`, text: step.text, state: places[i] })) } : steps.length || live ? { title, steps: steps.map((step) => (stands(step) === step.state ? step : { ...step, state: stands(step) })) } : null;

  return { ended, how, live, waiting, away, well: how === 'done' && check?.state !== 'failed', turn, signs, world, image, line, card, verb: away || waiting || pausing ? 'waiting' : checking ? 'checking' : said?.verb ?? 'thinking' };
}

/** What the person asked, for the headline: the message before the reply, or the schedule that made Beeko speak. */
export function jobOf(messages, id) {
  const at = messages.findIndex((message) => message.id === id), own = messages[at];
  return own?.from?.name ?? messages.slice(0, Math.max(0, at)).findLast((message) => message.role === 'user')?.text.trim() ?? '';
}
/** The beginning of a text that has room, whole sentences if they fill a good part of it. fits(words) says whether it has. It never ends in the middle of a thing, like after a number. */
export function shorten(text, fits) {
  if (fits(text)) return text;
  const ends = [...text.matchAll(/\s+/g)].map(({ index }) => index);
  let low = 0, high = ends.length;
  while (low < high) { const mid = (low + high) >> 1; if (fits(`${text.slice(0, ends[mid])}…`)) low = mid + 1; else high = mid; }
  if (!low) return text; // One endless word: the box cuts it.
  const most = text.slice(0, ends[low - 1]), whole = /^[^]*[.!?…](?=\s|$)/.exec(most)?.[0] ?? '';
  if (whole.length > most.length * 0.4) return whole;
  const words = most.split(' ');
  while (words.length > 2 && (words.at(-1).length < 4 || /\d/.test(words.at(-1)))) words.pop();
  return `${words.join(' ').replace(/[\s,;:.(–-]+$/, '')}…`;
}
/** An answer without its marks, for the two lines that lead back to the chat. What stood below each other gets a mark in between, so that it does not run together. */
export function plainWords(text) {
  let said = '', before = '';
  for (const line of text.replace(/```[^]*?(```|$)/g, '\n').split('\n')) {
    const [, head] = /^\s*(#{1,6}|>|[-*+]|\d{1,3}[.)])\s+/.exec(line) ?? [], kind = !line.trim() ? 'gap' : !head || head === '>' ? 'words' : head[0] === '#' ? 'title' : 'item';
    const plain = line.replace(/^\s*(#{1,6}|>|[-*+]|\d{1,3}[.)])(\s+|$)/, '').replace(/^[\s|:-]+$/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~|]/g, '').replace(/\s+/g, ' ').trim();
    if (plain) {
      const open = said && !/[.!?…:;,]["'”’)\]]*$/.test(said) && (kind !== 'words' || before !== 'words');
      said += `${open ? (kind === 'item' && before === 'item' ? ',' : '.') : ''}${said && ' '}${plain}`;
    }
    before = kind === 'gap' && before === 'item' ? before : kind;
  }
  return said;
}
