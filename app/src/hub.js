// What the app knows about the server, and everything it can ask of it.
// reduce() is pure: the same messages always give the same state. The actions below send messages and tell how it went.
import { fromBase64, MAX_TEXT, randomId, updateNote, VERSION } from '../../shared/protocol.js';
import { kept as keptTypes } from './abilities.js';
import { called } from './called.js';

/** @typedef {import('../../shared/protocol.js').ChatMessage} ChatMessage */
/** @typedef {import('../../shared/protocol.js').FromHub} FromHub */

/**
 * link      'none' (not paired) | 'connecting' | 'online' | 'offline' | 'denied' (this phone was removed)
 * why       while offline, what an answering computer gave as the reason: 'unknown' | 'old computer' | 'old app' | null
 * loaded    the first "ready" has arrived, so everything below is real
 * hubName   the name of the server, or '' when it has none. See called.js
 * ahead     so many milliseconds the clock of this phone is ahead of that of the server, whose moments stand in the messages
 * https     its address begins with https://. screen: it has one that Beeko can take a picture of
 * pair      the command that prints a new pairing code there, or '' while nobody has said it. folder: where it keeps what Beeko knows, in the same way
 * messages  the chat as the computer knows it, oldest first. more: there are older ones
 * kept      messages of this phone the computer has not confirmed yet: [{ id, text, at, voice?, mail?, event? }]
 * own       id of the message that says this phone was connected. The computer tells every phone, but this one knows
 * reply     id of the reply being written, or null. busy is true while there is one. status is its word
 * files     { [file id]: { have, last, error? } } how much of a file has arrived
 * memory    { facts, full } or null until it was asked for. phones, allowed and skills are lists, or null in the same way
 * changes   what Beeko or this phone just changed: [{ about: 'memory'|'job', id, how, text, when?, undo?, at, mine }], newest last
 * refused   the last thing the computer turned down: { id, error, about, text? }
 * settingsError  { about, error } or null
 * told      what other phones changed lately, newest first: [{ text, by, at }], or null until it was asked for
 */
export const empty = {
  link: 'none', why: null, loaded: false, ahead: 0, hubName: '', https: false, screen: true, pair: '', folder: '', version: null, update: '', settings: null,
  messages: [], more: false, kept: [], own: null, busy: false, reply: null, status: null,
  cards: [], jobs: [], upcoming: [], files: {}, memory: null, phones: null, told: null, allowed: null, skills: null,
  changes: [], refused: null, settingsError: null, abilities: [], last: {},
};

const put = (list, item) => (list.some((old) => old.id === item.id) ? list.map((old) => (old.id === item.id ? item : old)) : [...list, item]);
/** Changes one message. One that is not known stays unknown. */
function edit(state, id, change) {
  if (!state.messages.some((message) => message.id === id)) return state;
  return { ...state, messages: state.messages.map((message) => (message.id === id ? { ...message, ...change(message) } : message)) };
}
/** A computer may cut short what Beeko said before a step. Then the words that were read here stay as they were. */
const longer = (step, { text }) => (step.verb === 'thinking' && step.text && text.startsWith(step.text) ? { ...step, text } : step);
/** Cards of the chat come first, then the oldest. */
const inOrder = (cards) => [...cards].sort((a, b) => Number(!a.messageId) - Number(!b.messageId) || a.at - b.at);
/** mail, event: what the message is about. */
const sending = ({ id, text, voice, mail, event }) => ({ type: 'send', id, text, ...(voice && { voice }), ...(mail && { mail }), ...(event && { event }) });
const without = (kept, id) => (kept.some((item) => item.id === id) ? kept.filter((item) => item.id !== id) : kept);
const note = (state, change, { at = 0, mine = false }) => ({ ...state, changes: [...state.changes, { ...change, at, mine }].slice(-20) });

/** @param {typeof empty} state @param {FromHub} message @param {{ at?: number, mine?: boolean }} [when] mine: this phone had just asked for it */
export function reduce(state, message, when = {}) {
  switch (message.type) {
    case 'ready': {
      const { hubName, version, settings, history, busy, status, jobs, upcoming } = message;
      // Older messages that were already loaded stay, when the new list carries on from them.
      const joint = history.length ? state.messages.findIndex((old) => old.id === history[0].id) : -1;
      const known = new Set(history.map((item) => item.id));
      const reply = busy ? status?.id ?? history.findLast((item) => item.role === 'assistant')?.id ?? null : null;
      return {
        ...state, link: 'online', why: null, loaded: true, ahead: message.now && when.at ? when.at - message.now : 0, hubName, screen: message.screen !== false, pair: message.pair ?? '', folder: message.folder ?? '', version, update: updateNote(version), settings, busy, status, reply,
        messages: joint > 0 ? [...state.messages.slice(0, joint), ...history] : history, more: joint > 0 ? state.more : message.more,
        kept: state.kept.filter((item) => !known.has(item.id)), cards: inOrder(message.cards), jobs, upcoming, settingsError: null, abilities: message.abilities ?? [], last: { ...state.last, browserLive: undefined }, // Who has the browser follows at once. A server that was just started says nothing, and then nobody has it.
      };
    }
    case 'message': {
      const { message: fresh } = message;
      const next = { ...state, messages: put(state.messages, fresh), kept: without(state.kept, fresh.id) };
      // An empty one is a reply that starts. One with text was said by Beeko on its own, maybe during a reply.
      if (fresh.role !== 'assistant' || fresh.text || fresh.status) return next;
      return { ...next, busy: true, reply: fresh.id, status: { id: fresh.id, verb: 'thinking' } };
    }
    case 'delta': return edit(state, message.id, (old) => ({ text: old.text + message.text }));
    case 'aside': return edit(state, message.id, (old) => {
      const { step } = message;
      return { text: '', ...(step && { steps: put(old.steps ?? [], longer(step, old)) }) };
    });
    case 'status': {
      const { id, verb, text } = message;
      return { ...state, busy: true, reply: id, status: { id, verb, ...(text && { text }) } };
    }
    case 'step': return edit(state, message.id, (old) => ({ steps: put(old.steps ?? [], message.step) }));
    case 'plan': return edit(state, message.id, () => ({ plan: message.steps }));
    case 'used': return edit(state, message.id, () => ({ used: message.facts }));
    case 'check': return edit(state, message.id, () => ({ check: message.check }));
    case 'file': return edit(state, message.id, (old) => ({ files: put(old.files ?? [], message.file) }));
    case 'seen': {
      const ids = new Set(message.ids);
      return { ...state, messages: state.messages.map((old) => { if (!ids.has(old.id) || !old.state) return old; const { state: _, ...read } = old; return read; }) };
    }
    case 'done': {
      const { steps = [] } = state.messages.find((old) => old.id === message.message.id) ?? {}, said = message.message.steps?.map((step) => { const old = steps.find(({ id }) => id === step.id); return old ? longer(step, old) : step; });
      const next = { ...state, messages: put(state.messages, { ...message.message, ...(said && { steps: said }) }) };
      return state.reply && message.message.id !== state.reply ? next : { ...next, busy: false, reply: null, status: null };
    }
    case 'ask': return { ...state, cards: inOrder(put(state.cards, message.card)) };
    case 'asked': {
      const cards = state.cards.filter((card) => card.id !== message.id), { status } = state;
      // With the last answer the waiting is over. What Beeko does next comes a moment later.
      const goes = status?.verb === 'waiting' && cards.length < state.cards.length && !cards.some((card) => card.messageId === status.id);
      return { ...state, cards, ...(goes && { status: { id: status.id, verb: 'thinking' } }) };
    }
    case 'history': {
      const known = new Set(state.messages.map((old) => old.id));
      return { ...state, messages: [...message.messages.filter((old) => !known.has(old.id)), ...state.messages], more: message.more };
    }
    case 'filePart': {
      const { id, from, data, last = false, error } = message;
      return { ...state, files: { ...state.files, [id]: error ? { ...state.files[id], error } : { have: from + Math.floor((data?.length ?? 0) * 3 / 4), last } } };
    }
    case 'memory': {
      const next = { ...state, memory: { facts: message.facts, full: Boolean(message.full) } };
      return message.changed ? note(next, { about: 'memory', ...message.changed }, when) : next;
    }
    case 'jobs': {
      const next = { ...state, jobs: message.jobs, upcoming: message.upcoming }, { changed } = message;
      if (!changed) return next;
      const job = message.jobs.find((item) => item.id === changed.id), old = state.jobs.find((item) => item.id === changed.id);
      return note(next, { about: 'job', how: !job ? 'forgotten' : old ? 'changed' : 'saved', text: (job ?? old)?.name ?? '', ...((job ?? old)?.order && { order: true }), ...(job && { when: job.words }), ...changed }, when);
    }
    case 'moved': return note(state, { about: 'mail', ...message }, when);
    case 'phones': return { ...state, phones: message.phones, told: message.told ?? state.told };
    case 'told': { const { type: _, ...line } = message; return state.told ? { ...state, told: [line, ...state.told].slice(0, 20) } : state; }
    case 'allowed': return { ...state, allowed: message.entries };
    case 'skills': return { ...state, skills: message.skills };
    case 'settings': return { ...state, settings: message.settings, settingsError: null };
    case 'voice': return state.settings ? { ...state, settings: { ...state.settings, voice: message.voice } } : state; // Comes often while the voice file is on its way.
    case 'settingsError': return { ...state, settingsError: { about: message.about, error: message.error } };
    case 'cleared': return { ...state, messages: [], more: false, busy: false, reply: null, status: null, changes: [], cards: state.cards.filter((card) => card.job) };
    case 'refused': {
      const { id, error, about } = message, lost = state.kept.find((item) => item.id === id);
      return { ...state, kept: without(state.kept, id), refused: { id, error, ...(about && { about }), ...(lost && { text: lost.text }) } };
    }
    default: return keptTypes.has(message.type) ? { ...state, last: { ...state.last, [message.type]: message } } : state; // The others come from a newer server.
  }
}

/** The chat as it should be shown: with the messages of this phone that have not arrived yet at the end.
 *  Those have state 'sending', or 'kept' while the computer cannot be reached. */
export function conversation({ messages, kept, link, own }) {
  const known = own && messages.some(({ id }) => id === own) ? messages.filter(({ id }) => id !== own) : messages;
  return kept.length ? [...known, ...kept.map((item) => ({ ...item, role: 'user', state: link === 'online' ? 'sending' : 'kept' }))] : known;
}

const away = ({ hubName }) => `${called(hubName, { start: true })} is offline. Try again when it is back.`;
const CUT = 'The connection was lost, so this may not have worked. Try again.';

/** Also said by files.js. */
export const BROKEN = 'The file did not arrive whole. Try again.';

/** @typedef {{ ok: boolean, error?: string, [more: string]: any }} Result   error is written for the person. theirs: the server wrote it. */

/**
 * kind: 'web' | 'ios' | 'android'. keep(name, value) saves the messages that wait, so they survive a restart of the app.
 * can(): what this phone can do for Beeko, see device.js. unlock(): the server wants finger, face or PIN first. Resolves true once they were there
 * watch(fn)       calls fn(state, before) now and after every change. Returns a function that ends it, like all of these
 * follow(pick, fn) calls fn(value, before) now and whenever pick(state) gives another value
 * hear(type, fn)  every message of this type as it came in
 */
export function createHub({ kind = 'web', lang = globalThis.navigator?.language, keep = () => {}, can = () => [], unlock = async () => false } = {}) {
  let state = empty, connection = null;
  const watchers = new Set(), ears = new Set(), open = new Set();
  let loose = null; // The last message of the abilities that nobody waits for.
  const join = (set, item) => { set.add(item); return () => set.delete(item); };

  function change(next) {
    if (next === state) return;
    const before = state;
    state = next;
    if (state.kept !== before.kept) keep('kept', state.kept);
    for (const fn of [...watchers]) fn(state, before);
  }
  const set = (part) => change({ ...state, ...part });

  function link(now, why = null) {
    if (now === 'online') return; // "ready" follows at once and says it.
    set({ link: now, why: now === 'connecting' ? state.why : why });
    if (now !== 'connecting') for (const ask of [...open]) ask.end({ ok: false, error: CUT });
  }
  function hear(message) {
    const mine = [...open].some((ask) => ask.about?.includes(message.type));
    change(reduce(state, message, { at: Date.now(), mine }));
    for (const ear of [...ears]) if (ear.type === message.type) ear.fn(message, state);
    if (message.about === 'locked') return message.of === 'opened' ? undefined : void locked(message);
    for (const ask of [...open]) { const result = ask.test(message); if (result) ask.end(result === true ? { ok: true } : result); }
    if (message.type !== 'ready') return;
    let zone = 'UTC';
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || zone; } catch { /* An old browser. */ }
    raw({ type: 'phoneInfo', zone, ...(lang && { lang: lang.slice(0, 40) }), app: kind, version: VERSION, ...(state.abilities.length && { can: can() }) });
    for (const item of state.kept) raw(sending(item)); // The same id twice counts once.
  }
  const raw = (message) => connection?.send(message) ?? false;

  /** This phone is closed on the server. After finger, face or PIN the same messages go out once more, and only once. */
  async function locked({ of, error }) {
    const waits = [...open].filter((ask) => ask.type === of && !ask.again), single = loose?.type === of && loose, no = (ask) => ask.end({ ok: false, error });
    for (const ask of open) if (ask.type === of && ask.again) no(ask);
    if (single) loose = null;
    if (!waits.length && !single) return;
    for (const ask of waits) ask.again = true;
    const yes = await unlock().catch(() => false);
    for (const ask of waits) if (open.has(ask)) { if (yes) ask.send(); else no(ask); }
    if (yes && single) raw(single);
  }

  /** Sends a message and waits until test(answer) gives true or a Result. @returns {Promise<Result>} */
  function ask(message, about, test = () => true) {
    return new Promise((done) => {
      const mine = {
        about: [about].flat(), type: message.type, again: false,
        test(answer) {
          if (answer.type === 'refused' && message.id && answer.id === message.id) return { ok: false, error: answer.error, theirs: true }; // The words of the server and not of this app.
          return mine.about.includes(answer.type) ? test(answer) : null;
        },
        end(result) { open.delete(mine); done(result); },
        send() { if (!raw(message)) mine.end({ ok: false, error: away(state) }); },
      };
      open.add(mine);
      mine.send();
    });
  }
  const setting = (message, about, test = () => true) => ask(message, ['settings', 'settingsError'], (answer) => {
    if (answer.type === 'settingsError') return !answer.about || answer.about === about ? { ok: false, error: answer.error } : null;
    return test(answer.settings) || null;
  });

  return {
    get state() { return state; },
    watch(fn) { const off = join(watchers, fn); fn(state, state); return off; },
    follow(pick, fn) {
      let last = pick(state);
      const off = join(watchers, () => { const next = pick(state), before = last; if (next !== before) { last = next; fn(next, before); } });
      fn(last, undefined);
      return off;
    },
    hear: (type, fn) => join(ears, { type, fn }),
    /** The Connection itself, for sound. It stays the same one when it reconnects, but its soundKey changes. */
    line: () => connection,

    /** open: (onLink, onMessage) => Connection. kept: messages saved earlier. */
    connect(make, { kept = [], hubName = '', https = false, own = null } = {}) {
      connection?.close();
      change({ ...empty, kept, hubName, https, own, link: 'connecting' });
      connection = make(link, hear);
    },
    /** Looks for the message about this phone, whose name is given, right after it was connected. Returns its id. */
    own(name) {
      const mine = state.messages.findLast(({ phone }) => phone?.startsWith(name.trim().slice(0, 20)));
      if (mine) set({ own: mine.id });
      return mine?.id ?? null;
    },
    wake: () => connection?.wake?.(),
    /** Forgets this server in the app. The server itself is told by unpair(). */
    leave() { connection?.close(); connection = null; change(empty); },

    // ---- The chat ----
    /** Shows the message at once and sends it now or when the computer is back. heard: { id, upTo }, how far the person had heard an answer when they spoke. mail, event: what the message is about. @returns {{ ok: boolean, id?: string, error?: string }} */
    say(words, { voice = false, heard, mail, event } = {}) {
      const text = words.trim();
      if (!text) return { ok: false, error: 'That message was empty.' };
      if (text.length > MAX_TEXT) return { ok: false, error: 'That message is too long. Split it into smaller parts.' };
      const item = { id: randomId(), text, at: Date.now(), ...(voice && { voice }), ...(mail && { mail }), ...(event && { event }) };
      set({ kept: [...state.kept, item], refused: null });
      raw({ ...sending(item), ...(heard && { heard }) }); // heard goes out only once: later the server is past that answer.
      return { ok: true, id: item.id };
    },
    /** Takes back a message that has not been sent yet. */
    unsay: (id) => set({ kept: without(state.kept, id) }),
    stop: () => raw({ type: 'stop', ...(state.reply && { messageId: state.reply }) }),
    /** Loads earlier messages. */
    older: () => (state.more && state.messages.length ? ask({ type: 'older', before: state.messages[0].id }, 'history') : Promise.resolve({ ok: false })),
    clear: () => ask({ type: 'clear' }, 'cleared'),
    /** choice: 'once' | 'always' | 'no' for permission, or text for a question. The result has the outcome, which may come from another phone.
     *  more: only with 'no'. It counts at once, and a second no with a note may follow. proof: what this phone signed. did: what became of a link to another app. */
    answer: (id, { choice, text, note: why, more, proof, did } = {}) => ask({ type: 'answer', id, ...(choice && { choice }), ...(text !== undefined && { text }), ...(why && { note: why }), ...(more && { more }), ...(proof && { proof }), ...(did && { did }) }, 'asked', (answer) => (answer.id === id ? { ok: true, outcome: answer.outcome } : null)),
    /** One part of a file: { ok, bytes, last }. Ask again with from + bytes.length until last. */
    part: (id, from = 0) => ask({ type: 'getFile', id, from }, 'filePart', (answer) => {
      if (answer.id !== id || answer.from !== from) return null;
      if (answer.error) return { ok: false, error: answer.error };
      try { return { ok: true, bytes: fromBase64(answer.data), last: Boolean(answer.last) }; } catch { return { ok: false, error: BROKEN }; } // Without data, or with something else in its place.
    }),

    // ---- Memory, schedules, skills, permissions, phones ----
    loadMemory: () => ask({ type: 'getMemory' }, 'memory'),
    /** file: 'you' or 'memory'. */
    addFact: (file, text, when_) => ask({ type: 'addFact', id: randomId(), file, text, ...(when_ && { when: when_ }) }, 'memory'),
    editFact: (id, text, when_) => ask({ type: 'editFact', id, text, ...(when_ && { when: when_ }) }, 'memory'),
    forgetFact: (id) => ask({ type: 'editFact', id, text: '' }, 'memory'),
    undo: (id) => ask({ type: 'undo', id }, ['memory', 'jobs', 'moved']),
    switchJob: (id, on) => ask({ type: 'setJob', id, on }, 'jobs'),
    runJob: (id) => ask({ type: 'setJob', id, runNow: true }, 'jobs'),
    removeJob: (id) => ask({ type: 'setJob', id, remove: true }, 'jobs'),
    stopJob: (id) => raw({ type: 'stop', job: id }),
    shown: (jobs) => jobs.length > 0 && raw({ type: 'shown', jobs: jobs.slice(0, 40) }),
    loadSkills: () => ask({ type: 'getSkills' }, 'skills'),
    loadAllowed: () => ask({ type: 'getAllowed' }, 'allowed'),
    removeAllowed: (id) => ask({ type: 'removeAllowed', id }, 'allowed'),
    loadPhones: () => ask({ type: 'getPhones' }, 'phones'),
    removePhone: (id) => ask({ type: 'removePhone', id }, 'phones'),
    renamePhone: (id, name) => ask({ type: 'renamePhone', id, name }, 'phones'),
    /** For the pages of the abilities. want: sends a message and waits for an answer of this type, or for the reason why not. change: for what is answered with settings or settingsError. tell: only sends. */
    want: (message, type, test) => ask({ id: randomId(), ...message }, type, test),
    change: (message, type, about) => ask({ id: randomId(), ...message }, [type, 'settingsError'], (answer) => (answer.type !== 'settingsError' ? true : !answer.about || answer.about === about ? { ok: false, error: answer.error } : null)),
    tell(message) { loose = message; return raw(message); },
    /** Finger, face or PIN were here. The server answers only when it does not believe it: settingsError about 'locked' of 'opened'. */
    opened: (proof) => raw({ type: 'opened', proof }),
    /** Whether the app is open and in front. An older server would not know the word. */
    looking: (on) => state.abilities.length > 0 && raw({ type: 'looking', on }),
    /** Tells the computer to forget this phone. */
    unpair: () => raw({ type: 'unpair' }),

    // ---- Settings ----
    /** Checks the AI service and saves it. Without a key the saved one is used. */
    setModel: ({ baseUrl, model = '', key }) => setting({ type: 'setModel', baseUrl, model, ...(key && { key }) }, 'model', (settings) => settings.ready),
    removeHome: () => setting({ type: 'setHome', url: '', remove: true }, 'home', (settings) => !settings.home),
    /** { by: 'own', voice } | { by: 'phone' } | { by: 'service', service, key?, voice? } | { by: 'service', service, remove: true } */
    setVoice: (choice) => setting({ type: 'setVoice', ...choice }, 'voice'),
    /** what: 'load', which also goes on after a stop, 'stop', 'remove', or 'check' to measure the server again. */
    voiceFile: (what) => ask({ type: 'voiceFile', do: what }, 'voice'),
    /** Lets a voice of the service say one sentence: (voice, on) => stop, with on as in speaking.js, which plays the sound and so puts itself here. */
    trySay(_, on) { on?.onend?.(true); return () => {}; },
    /** The voices of the service whose key was saved: { ok, voices }. */
    loadVoices: () => ask({ type: 'getVoices' }, 'voices', ({ voices, error }) => (error ? { ok: false, error } : { ok: true, voices })),
    /** { thinking, quiet, checkIn, names } */
    setOptions: (options) => setting({ type: 'setOptions', ...options }, 'options'),
  };
}
