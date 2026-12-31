// screen_look and screen_do: what the AI gets to see of a program, and what it may do in it. Which system it is does not matter here. See Eyes in linux.js.
import { brief, listed, quoted } from '../checks.js';
import { isMoney } from '../browser/tools.js';
import { called } from '../name.js';
import { placeFor } from './places.js';
import { around } from './view.js';
import { COPIED, isCommand, judge, judgeKey, priceIn, readKey, STAYS } from './rules.js';

/** @typedef {import('../tools/index.js').Here} Here */
/** @typedef {import('../allow.js').Rule} Rule */
/** @typedef {import('./linux.js').Program} Program */
/** @typedef {import('./linux.js').Part} Part */

const MOST_LINES = 250, MOST_NEW = 60, MOST_FIELDS = 14, MOST_SAID = 6; // Lines of a window, of what changed in it, and fields and sentences on a card.
const MOST_WRITTEN = 3000; // Letters of a file on a card.
const TICKS = 4; // Turns of the wheel in one step, about half a window.
const SETTLE = [250, 350, 600]; // A window needs a moment to show what a step did.
const TELLS_NOTHING = 'This program does not tell what its buttons are. I cannot use it.';
/** Behind a lock nobody at the screen could see it or stop it. */
const lockedAt = (name) => `Not done. The screen of ${called(name)} is locked. I can still read what stands in a program there, but I click and type only while it is open, so that somebody there could stop me. The person has to unlock it first.`;
const TURNS = new Set(['switch', 'checkbox', 'choice', 'checkbox in a menu', 'choice in a menu']), TYPED = new Set(['field', 'number', 'slider']);

const sleep = (ms, signal) => new Promise((resolve, reject) => { const timer = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true }); });
const refuse = (text) => ({ level: 'refuse', text });
const flat = (text) => text.replace(/[\s\p{C}]+/gu, ' ').trim();
const one = (text, most) => { const line = flat(text); return line.length > most ? `${line.slice(0, most)}...` : line; };
/** The same for a card. There it says how much is missing. */
const cutText = (text, most) => { const line = flat(text); return line.length > most ? `${line.slice(0, most)} [... ${line.length - most} more characters]` : line; };
const plain = (text) => text.replace(/\r\n?/g, '\n');
const isAlert = (window, parts) => /^alert/.test(window.role) || (window.role === 'dialog' && !parts.some(({ kind, window: own }) => own === window && TYPED.has(kind)));

// ---- What the AI reads ----

/** One line of the list: [7] Dark mode (switch, off). */
function lineOf(part, number) {
  const { kind, name, says, value = '', on, off, secret, filled, selected, open, focused, least, most } = part;
  if (says) return [name, value].filter(Boolean).join(': ') || null;
  const states = [kind, on !== undefined && (on ? 'on' : 'off'), secret && filled !== undefined && (filled ? 'filled' : 'empty'), kind === 'field' && !value && !secret && 'empty', selected && 'selected', open && 'open', focused && TYPED.has(kind) && 'has the cursor', least !== undefined && least !== null && most > least && `${least} to ${most}`, off && 'cannot be used now'];
  return `[${number}] ${name || '(no name)'} (${states.filter(Boolean).join(', ')})${value && !secret ? `: ${value}` : ''}`;
}
/** Looks at a program and gives everything numbers. @param {Here} here @param {Program} app */
async function read(here, app) {
  const own = here.screen, eyes = await own.open(), { windows, parts, cut } = await eyes.look(app), numbers = new Map(), lines = [], usable = parts.filter(({ kind }) => kind);
  own.recall(here.run, app, windows, parts);
  if (!usable.length || !usable.some(({ name }) => name)) return { app, windows, parts, mute: true };
  if (usable.some(({ kind }) => kind === 'terminal')) return { app, windows, parts, why: `There is a terminal in ${app.name}, so I do not use it. Use run_command for that.` };
  const bank = windows.flatMap(({ pages = [] }) => pages).find((address) => { try { return isMoney(new URL(address).host); } catch { return false; } });
  if (bank) return { app, windows, parts, why: `${app.name} shows a page about money. I do not look at such pages. The person does this part.` };
  const order = [...windows].sort((a, b) => Number(b.isActive) - Number(a.isActive));
  for (const window of order) {
    lines.push({ text: `${/^(alert|dialog)/.test(window.role) ? 'Question' : 'Window'}${window.name ? ` "${window.name}"` : ''}${window.isActive ? ', in front' : ''}`, window: true });
    for (const part of parts) if (part.window === window) { const number = part.kind && own.numberOf(part), text = lineOf(part, number); if (number) numbers.set(number, part); if (text) lines.push({ text, number }); }
    if (window.scrolls) lines.push({ text: '(There may be more. Use scroll to see it.)' });
  }
  if (cut) lines.push({ text: '(This program shows more than I can read at once.)' });
  const seen = { app, windows, parts, numbers, lines };
  own.saw(here.run, seen);
  return seen;
}
const listOf = (lines, most) => [...lines.slice(0, most).map(({ text }) => text), lines.length > most && `(${lines.length - most} more lines. Give words to find what you need.)`].filter(Boolean).join('\n');
const outside = (app) => ({ outside: `the window of ${app.name}`, seen: app.name });

// ---- Which program ----

const plainName = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** The open program that is meant. @param {string} wanted @param {Here} here @returns {Promise<{ app: Program }|{ text: string }>} */
async function find(wanted, here) {
  const eyes = await here.screen.open(), all = await eyes.programs(), name = plainName(wanted), byName = (test) => all.filter((app) => [app.name, ...app.names].some((other) => test(plainName(other)))), front = (await eyes.front())?.pid;
  const fits = [byName((other) => other === name), name.length > 2 ? byName((other) => other.length > 2 && (other.includes(name) || name.includes(other))) : [], all.filter(({ windows }) => name && windows.some(({ title }) => plainName(title ?? '') === name))].find((some) => some.length) ?? [];
  if (!fits.length) {
    const open = names(all, here);
    return { text: `${quoted(wanted)} is not open. ${open.length ? `Open programs: ${open.join(', ')}.` : 'No program is open that I can use.'} Use open_item to open one.` };
  }
  const app = fits.find(({ pid }) => pid === front) ?? fits[0], why = here.screen.refusal(app);
  return why ? { text: `Not done. I do not use ${app.name}. ${why}` } : { app };
}
const names = (all, here) => [...new Set(all.filter((app) => !here.screen.refusal(app)).map(({ name }) => name))].slice(0, 30);

/** The card for a program. Its yes counts for 10 minutes. @param {Here} here @param {Program} app @param {string} first the first step @returns {Rule} */
function useCard(here, app, first, { goal, level = 'ask', same = '', found = {}, warning } = {}) {
  const me = here.store.agentName(), { looks } = here; // looks: a machine that joined and lets Beeko only look.
  return {
    level, same: `use ${app.id} ${same}`, found: { ...found, app, grant: true },
    card: { about: 'screen', title: `${looks ? 'Look at' : 'Use'} ${app.name} on ${called(here.name)}?`, exact: first, ...(goal && { said: goal }), ...(warning && { warning }),
      detail: looks ? `${me} may read what stands in ${app.name} for 10 minutes. It cannot click or type there.` : `${me} may click and type in ${app.name} for 10 minutes. It asks again before it sends, deletes or closes without saving. ${STAYS}` },
  };
}

// ---- screen_look ----

/** @type {import('../tools/index.js').ToolBody} */
export const screenLook = {
  name: 'screen_look', verb: 'reading', changes: false, seconds: 40,
  title: ({ app }) => (app ? `Looking at ${brief(app)}` : 'Looking at the screen'),
  async rule({ app: wanted }, here) {
    const own = here.screen, no = own.closedFor(here.run);
    if (no) return refuse(no);
    if (!wanted?.trim()) return { level: 'free' };
    const { app, text } = await find(wanted, here), late = own.closedFor(here.run);
    if (late ?? text) return refuse(late ?? text);
    return own.may(here.run, app) ? { level: 'free', found: { app } } : useCard(here, app, 'Look at its window');
  },
  async run({ words }, here) {
    const own = here.screen, { app, grant } = here.rule.found ?? {};
    if (!app) {
      const all = await (await own.open()).programs(), open = names(all, here), closed = [...new Set(all.filter((one) => own.refusal(one)).map(({ name }) => name))];
      return { ok: true, text: [open.length ? `Open programs: ${open.join(', ')}` : 'No program is open that I can use.', closed.length && `Also open, but not for me: ${closed.join(', ')}`].filter(Boolean).join('\n'), outside: 'the names of the open programs', seen: '', done: 'Looked at the open programs' };
    }
    if (grant) own.grant(here.run, app);
    const seen = await read(here, app), done = `Looked at ${app.name}`;
    if (seen.mute) return { ok: false, text: TELLS_NOTHING };
    if (seen.why) return { ok: false, text: seen.why };
    const wanted = words?.toLowerCase().match(/[\p{L}\p{N}]+/gu), lines = wanted ? seen.lines.filter(({ text, window }) => window || wanted.some((word) => text.toLowerCase().includes(word))) : seen.lines;
    if (wanted && !lines.some(({ window }) => !window)) return { ok: true, text: `Nothing in ${app.name} holds ${quoted(words)}. Look without words to see everything.`, done, ...outside(app) };
    return { ok: true, text: `${app.name}\n${listOf(lines, MOST_LINES)}`, done, ...outside(app) };
  },
};

// ---- screen_do ----

/** All that a part says. The list for the AI holds only the beginning of a long text. */
const wholeOf = async (part, eyes, text = part.value) => ((part.length ?? 0) > text.length || text.endsWith('...') ? await eyes?.textOf(part).catch(() => null) : null) || text;
/** What stands in the fields of a window, for a card: who gets something, and what. whole: the same with nothing left out. */
async function fieldsOf(window, parts, eyes) {
  const all = parts.filter((part) => part.window === window && part.kind && (part.secret ? part.filled : TURNS.has(part.kind) ? part.on : ['field', 'number', 'list'].includes(part.kind) && part.value));
  const values = await Promise.all(all.map(async (part) => (part.secret ? '(filled)' : part.on ? 'on' : wholeOf(part, eyes)))), lines = all.map(({ name }, at) => `${name || 'Field'}: ${cutText(values[at], 300)}`);
  return { whole: all.map(({ name }, at) => [name, values[at]]), lines: lines.slice(0, MOST_FIELDS).concat(lines.length > MOST_FIELDS ? [`and ${lines.length - MOST_FIELDS} more`] : []) };
}
const saying = (window, parts) => parts.filter((part) => part.window === window && part.says && (part.name || part.value)), wordsOf = ({ name, value }) => name || value;
/** What the person has to know about a step that asks again. whole: all that decides what the step does, also what is too long for the card. A yes counts only as long as that is the same. */
async function askAgain({ why, window, parts, app, text, file }, eyes, here) {
  const fields = await fieldsOf(window, parts, eyes), says = saying(window, parts), texts = says.map(wordsOf), far = (window.away ?? []).filter((part) => part.says).map(wordsOf).filter(Boolean), rows = parts.filter((part) => part.window === window && part.selected && part.kind === 'row'), named = await Promise.all(rows.map((part) => wholeOf(part, eyes, part.name ?? ''))), chosen = named.filter(Boolean), prices = [...texts, ...far].filter((words) => priceIn([words])), [price] = prices;
  const asked = isAlert(window, parts) && await Promise.all(says.map((part) => wholeOf(part, eyes, wordsOf(part)))), whole = JSON.stringify([fields.whole, asked, rows.map(({ id }, at) => [id, named[at]]), prices]);
  if (file) { const card = await askForFile(file, parts, here); return { ...card, whole: JSON.stringify([card.whole, whole]) }; }
  if (why === 'command') return { exact: text, whole, warning: `${app.name} may run this later, and nobody is asked then. Read all of it.` };
  // What is selected may have been selected without a card, so it always stands here.
  const lines = [...(chosen.length ? [`Selected: ${listed(chosen, 10)}`] : []), ...(asked ? asked.slice(0, MOST_SAID).concat(asked.length > MOST_SAID ? [`and ${asked.length - MOST_SAID} more`] : []) : []), ...(why === 'ends' && chosen.length ? [] : fields.lines)], warning = price && why !== 'ends' ? `A price stands in this window: ${one(price, 120)}` : undefined;
  const detail = { sends: 'It may send or change something outside this window.', ends: 'This may not come back.', heavy: 'This may not come back.', loses: 'What is not saved is lost.', leaves: `What is not saved in ${app.name} may be lost.`, enter: 'In some programs this sends what stands in the window.', price: undefined, answers: undefined, strange: `${app.name} does not say what this button does.`, unknown: 'Its words do not tell for sure what it does. It may not come back.', key: undefined }[why];
  return { exact: lines.map((line) => cutText(line, 500)).join('\n') || undefined, whole, detail, warning };
}

/**
 * Looks at the window as it is now and works out what this step is.
 * @param {{ action: string, on?: number, text?: string, goal: string }} args @param {Here} here
 * @returns {Promise<{ no: string } | { app: Program, window: any, part?: Part, parts: Part[], says: string, level: 'free'|'ask'|'serious', why?: string, text?: string, combo?: any, ticks?: number, title?: string }>}
 */
async function plan({ action, on, text = '' }, here) {
  const own = here.screen, last = own.seenBy(here.run), no = (words) => ({ no: `Not done. ${words}` });
  if (!last) return no('Look first: call screen_look with the name of the program.');
  const app = (await (await own.open()).programs()).find(({ id }) => id === last.app.id);
  if (!app) return no(`${last.app.name} is closed.`);
  const refused = own.refusal(app); // It may have become another program since then.
  if (refused) return no(`I do not use ${app.name}. ${refused}`);
  if (on && !last.numbers.has(on)) return no(`There is no [${on}] in the last list. Call screen_look again.`);
  const before = on && last.numbers.get(on), now = await read(here, app), { parts, windows } = now;
  if (now.mute) return no(TELLS_NOTHING);
  if (now.why) return no(now.why);
  const part = before ? now.numbers.get(on) : undefined, again = `Look at the list again.\n${listOf(now.lines, MOST_NEW)}`;
  if (before && !part) return no(`[${on}] ${before.name ? `${quoted(before.name)} ` : ''}is not there any more, or it has changed. ${again}`);
  if (part?.off) return no(`${quoted(part.name)} cannot be used now.`);
  const asks = windows.find((window) => window.isActive && (window.isModal || /^alert/.test(window.role))), // Qt does not say that its questions come first.
    active = asks ?? windows.find(({ isActive }) => isActive) ?? windows[0], window = part?.window ?? active;
  if (asks && window !== asks && !(window.role === 'window' && !window.name)) return no(`${app.name} asks something first. ${again}`);
  const inWindow = parts.filter((other) => other.window === window), price = priceIn([...(window.role === 'window' && !window.name ? parts : inWindow), ...window.away ?? []].filter(({ kind }) => !TYPED.has(kind)).flatMap(({ name, value }) => [name, value]).filter(Boolean)), base = { app, window, part, parts, price };
  /** What this step means for a file counts more than the word on the button. */
  const place = async (step, target, key) => {
    if (step.no) return step;
    const file = await placeFor({ app, window, parts, target, words: target?.name ?? '', key }, here);
    return !file ? step : file.no ? file : { ...step, level: step.level === 'serious' ? 'serious' : file.level, why: undefined, title: file.title, file };
  };
  const press = (target, does, verb) => {
    const judged = judge({ words: target.name, kind: target.kind, alert: isAlert(target.window, parts), price }), label = target.name ? `"${one(target.name, 80)}"` : `the ${target.kind} without a name`;
    if (judged.level === 'refuse') return no(judged.why === 'pastes' ? COPIED : `${label} buys something, pays or signs a contract. ${STAYS} Tell the person what to press.`);
    return { ...base, ...does, ...judged, says: verb ?? `Press ${label}`, title: `Press ${label} in ${app.name}?` };
  };

  if (action === 'click') {
    if (!part) return no('Say what to click: give on, the number from the list.');
    return place(press(part, {}, TYPED.has(part.kind) || part.secret ? `Go to ${quoted(part.name || part.kind)}` : undefined), part);
  }
  if (action === 'type') {
    const to = part ?? inWindow.find(({ focused, kind }) => focused && kind);
    if (!to) return no('Say where to type: give on, the number of the field.');
    if (to.secret) return no(`I do not type into ${quoted(to.name || 'this password field')}. Passwords, codes and keys are for the person alone.`);
    if (!TYPED.has(to.kind) && !(to.kind === 'row' && to.focused)) return no(`${quoted(to.name || to.kind)} is no field to type in.`);
    if (!text) return no('Say what to type: give text.');
    if (/[^\P{C}\n\t\u200d\ufe0f]/u.test(plain(text))) return no('The text holds signs that no keyboard has.');
    if ((to.kind === 'number' || to.kind === 'slider') && !(Number.isFinite(Number(text)) && text.trim())) return no(`${quoted(to.name)} takes a number.`);
    if (to.least !== undefined && to.least !== null && to.most > to.least && (Number(text) < to.least || Number(text) > to.most)) return no(`${quoted(to.name)} goes from ${to.least} to ${to.most}.`);
    if (!to.lines && /[\n\t]/.test(plain(text))) return no(`${quoted(to.name || 'This field')} has one line. Type it without line breaks.`);
    const label = quoted(to.name || 'the field'), step = { ...base, part: to, text: plain(text), level: 'free', says: `Type into ${label}: ${cutText(text, 300)}` };
    // Asked here and not at "Apply", because many programs take a setting as soon as it is typed.
    return isCommand(to.name ?? '', text, to.lines) ? { ...step, level: 'serious', why: 'command', title: `Type a command into ${label} in ${app.name}?` } : step;
  }
  if (action === 'scroll') {
    const up = /^\s*(up|oben|hoch)\b/i.test(text);
    return { ...base, level: 'free', ticks: up ? -TICKS : TICKS, says: `Scroll ${up ? 'up' : 'down'}` };
  }
  const combo = readKey(text), focused = inWindow.find((other) => other.focused && other.kind);
  if (typeof combo === 'string') return { no: combo };
  if (part && !part.focused) return no('A key goes to where the cursor is. Click the field first, or leave out on.');
  if (focused?.secret && !['Tab', 'Escape'].includes(combo.key)) return no(`The cursor is in ${quoted(focused.name || 'a password field')}. That is for the person alone.`);
  const inText = focused && ['field', 'number'].includes(focused.kind), judged = judgeKey(combo, { inText }), says = `Press ${combo.says}`, does = { combo, part: undefined };
  if (judged.level === 'refuse') return no(judged.why);
  if (window.role === 'file chooser' && combo.says === 'ctrl+l') return { ...base, ...does, level: 'free', says }; // Only shows the field for the path.
  if (judged.press) {
    if (inText && combo.key === 'Space') return no('Use type for a text.');
    const target = focused && !inText ? focused : combo.key === 'Enter' ? inWindow.find((other) => other.isDefault && !other.off) : null;
    if (target) { const step = press(target, does, `${says} (${target.name || target.kind})`); if (step.no || step.level !== 'free' || !inText) return place(step, target, combo.key); }
  }
  return place({ ...base, ...does, level: judged.level, why: judged.why, says, title: `${says} in ${app.name}?` }, null, combo.says.replace('cmd', 'ctrl'));
}
/** What has to be the same from the card to the step itself. */
const sameOf = ({ action, text }, { app, part, window }, whole = '') => JSON.stringify([app.id, action, part?.id, part?.name, window.name, text, whole]);
/** The card for a file: its whole path, and for a private place also the words that would be written there. */
async function askForFile({ exact, detail, warning, isPrivate, isOpening }, parts, here) {
  const written = isPrivate && !isOpening && parts.filter(({ kind, lines, secret }) => kind === 'field' && lines && !secret).sort((a, b) => (b.length ?? 0) - (a.length ?? 0))[0], text = written && (await here.screen.eyes?.textOf(written).catch(() => null) ?? written.value ?? '').trim();
  return { exact: [exact, text && (text.length > MOST_WRITTEN ? `${text.slice(0, MOST_WRITTEN)}\n(${text.length - MOST_WRITTEN} more letters. Look at them on the screen.)` : text)].filter(Boolean).join('\n\n'), whole: JSON.stringify([exact, text]), detail, warning };
}

/** What a step did, in words, from the window before and after it. shown: something in the window tells it. */
async function tell(step, here, before) {
  const { app, part, text, combo, ticks } = step, eyes = await here.screen.open(), name = part && quoted(part.name || part.kind), did = combo ? `Pressed ${combo.says}` : ticks ? `Scrolled ${ticks < 0 ? 'up' : 'down'}` : text !== undefined ? `Typed into ${name}` : TYPED.has(part.kind) || part.secret ? `Went to ${name}` : `Pressed ${name}`;
  let shown = true;
  const end = (ok, words, more) => ({ shown, result: { ok, text: words, done: did, ...outside(app), ...more } });
  if (!(await eyes.programs()).some(({ id }) => id === app.id)) return end(true, `${did}. ${app.name} is closed now.`);
  const after = await read(here, app), old = new Set(before.lines.map((line) => line.text));
  if (after.mute || after.why) return end(true, `${did}. ${after.why ?? `${app.name} does not tell what it shows now.`}`);
  const fresh = after.lines.filter((line) => !line.window && !old.has(line.text)), gone = before.windows.length > after.windows.length, now = part && [...after.numbers.values()].find(({ id }) => id === part.id);
  shown = gone || fresh.length > 0;
  const rest = `${gone ? '\nA window closed.' : ''}${fresh.length ? `\nNew in ${app.name}:\n${listOf(after.windows.length > before.windows.length ? after.lines : fresh, MOST_NEW)}` : gone ? '' : '\nNothing else changed in the window that I can see.'}`;
  if (text !== undefined) {
    const stands = now && (now.kind === 'number' || now.kind === 'slider' ? now.value : await eyes.textOf(now) ?? now.name), right = now && (now.kind === 'number' || now.kind === 'slider' ? Number(stands) === Number(text) : part.lines ? plain(stands).includes(text) : plain(stands) === text);
    if (!now) return end(true, `${did}, but the field is gone, so I cannot see what stands in it.${rest}`);
    if (!right) return end(false, `${name} now holds ${stands ? `"${one(stands, 400)}"` : 'nothing'}, and not what I typed. Nothing was typed again. Tell the person, or try another way.${rest}`);
    return end(true, `${did}. I read it back and it is right.${rest}`, { did: [[`${app.id} ${part.id}`, { app: app.id, part: part.id, name: part.name, in: app.name, value: stands }]] });
  }
  if (part && !combo && !ticks && (TYPED.has(part.kind) || part.secret)) { shown = Boolean(now?.focused); return end(shown, shown ? `The cursor is in ${name} now.${rest}` : `Not done. The cursor did not go to ${name}.${rest}`); }
  if (now && TURNS.has(part.kind) && !combo) {
    const says = `${quoted(part.name)} is ${now.on ? 'on' : 'off'} now`;
    if (now.on === part.on) return end(false, `${did}, but it is still ${now.on ? 'on' : 'off'}.${rest}`);
    return end(true, `${did}. ${says}.${rest}`, { done: `Turned ${now.on ? 'on' : 'off'} ${part.name}`, did: [[`${app.id} ${part.id}`, { app: app.id, part: part.id, name: part.name, in: app.name, on: now.on }]] });
  }
  return end(true, `${did}.${rest}`);
}

/** What the person sees on the card: the window as it is now, with a ring around what would be pressed. Without a picture the card is as good as before. */
async function pictureOf(eyes, app, part) {
  try { return await around(await eyes.picture?.(app), part && await eyes.placeOf?.(app, part)); } catch (error) { console.error('No picture for the card:', error.message); return undefined; }
}

/** @type {import('../tools/index.js').ToolBody} */
export const screenDo = {
  name: 'screen_do', verb: 'running', changes: true, seconds: 90, title: ({ goal }) => one(goal, 120),
  async rule(args, here) {
    const own = here.screen, closed = own.closedFor(here.run);
    if (closed) return refuse(closed);
    if (await (await own.open()).locked?.()) return refuse(lockedAt(here.name));
    const step = await plan(args, here), late = own.closedFor(here.run); // The person may have taken the mouse meanwhile.
    if (late ?? step.no) return refuse(late ?? step.no);
    const { app, part, level, says, title } = step, goal = one(args.goal, 200);
    if (level === 'free') return own.may(here.run, app) ? { level, found: { app } } : useCard(here, app, says, { goal, same: sameOf(args, step) });
    const { exact, whole, detail, warning } = await askAgain(step, own.eyes, here), same = sameOf(args, step, whole), found = { app, same };
    if (!own.may(here.run, app)) return useCard(here, app, [says, exact].filter(Boolean).join('\n'), { goal, level, same, found, warning: warning ?? detail });
    const picture = await pictureOf(own.eyes, app, part);
    return { level, same, found, card: { about: 'screen', title, ...(exact && { exact }), said: goal, ...(detail && { detail }), ...(warning && { warning }), ...(picture && { picture }) } };
  },
  run: (args, here) => here.screen.work(async () => {
    const own = here.screen, { app, grant } = here.rule.found, { run } = here, no = (text) => ({ ok: false, text });
    if (own.closedFor(run)) return no(own.closedFor(run));
    if (grant) own.grant(run, app);
    if (await (await own.open()).locked?.()) return no(lockedAt(here.name));
    const use = await own.begin(app, here);
    if (!use) return no(own.endedBy(run) ? `Not done. ${own.endedBy(run)}` : 'Not done. The person is using the mouse right now. Wait until they are done, or tell them what is left.');
    const signal = AbortSignal.any([here.signal, use.stop.signal]);
    let begun = false;
    try {
      const eyes = await own.open(), step = await plan(args, here), before = own.seenBy(run);
      if (step.no) return no(step.no);
      // Another step may have waited in front of this one, and choosing something needs no card.
      if (step.level !== 'free' && here.rule.found.same !== sameOf(args, step, (await askAgain(step, eyes, here)).whole)) return no(`Not done. The window changed while I got there. ${step.says} asks the person now. Look again.`);
      signal.throwIfAborted();
      if (!await eyes.isInFront(app, step.window)) {
        const front = await eyes.front();
        if (use.steps && front?.pid !== app.pid) { own.stop('window'); return no(`Stopped before "${step.says}". ${own.endedBy(run)}`); }
        if (!await eyes.raise(app, step.window)) return no(`Not done. I cannot bring ${app.name} to the front.`);
      }
      signal.throwIfAborted();
      begun = true;
      const how = { signal }, { part, text, combo, ticks, window, parts, says } = step, place = part && await eyes.placeOf?.(app, part).catch(() => null);
      own.view.mark({ says, place });
      const went = combo ? await eyes.key(app, combo) : ticks ? await eyes.scroll(app, { window, part, parts }, ticks, how) : text !== undefined ? await eyes.type(app, part, text, how) : await eyes.click(app, part, how);
      if (went === 'moved') own.stop('mouse');
      if (went === 'lost') own.stop('window');
      signal.throwIfAborted();
      if (went === 'changed') return no(`Not done. ${quoted(part.name || part.kind)} became something else in the moment before I pressed it. Look again, and tell the person when this happens twice.`);
      if (went === 'none') return no(`Not done. ${app.name} does not take this. ${ticks ? 'There is no place in this window where I can scroll.' : 'Try another way, or tell the person what to press.'}`);
      use.steps++;
      own.view.mark({ says, place, did: true });
      let last;
      for (const ms of SETTLE) {
        await sleep(ms, signal);
        last = await tell(step, here, before).catch(() => ({ result: { ok: false, text: `${says}: this went to ${app.name}, but it does not answer now, so I cannot see what came of it. Look again in a moment, and do not do it twice.` } }));
        if (last.result.ok && last.shown) break;
      }
      if (last.result.done) own.view.mark({ says: last.result.done, place, did: true });
      return last.result;
    } catch (error) {
      const ended = own.endedBy(run);
      if (!ended) throw error;
      return no(`Stopped. ${ended}${begun ? ' The last step may have happened in part.' : ''}`);
    }
  }),
  /** Whether it is still so before the answer ends. */
  async check(about, { app: id, part: wanted, name, in: program, on, value }, here) {
    const eyes = here.screen.eyes ?? await here.screen.open(), app = (await eyes.programs()).find((one) => one.id === id), says = `${name} in ${program}`;
    const part = app && (await eyes.look(app)).parts.find((one) => one.id === wanted);
    if (!part) return { ok: null, text: `${says} cannot be seen any more` };
    if (on !== undefined) return part.on === on ? { ok: true, text: `${says} is ${on ? 'on' : 'off'}` } : { ok: false, text: `${says} is ${part.on ? 'on' : 'off'}` };
    const stands = part.kind === 'number' || part.kind === 'slider' ? part.value : await eyes.textOf(part) ?? part.name;
    return stands === value ? { ok: true, text: `${says} holds what was typed` } : { ok: false, text: `${says} holds something else now` };
  },
};
