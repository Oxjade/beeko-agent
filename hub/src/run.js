// The run loop: everything Beeko does in answer to one message, or for one scheduled job. calls.js runs the tools.
import { randomId } from '../../shared/protocol.js';
import { YES_TEXT } from './allow.js';
import { Limit, lookBack, runCalls, titleOf, withoutSecrets } from './calls.js';
import { LIMITS, PlainError, RepeatGuard, SlipGuard, showable } from './checks.js';
import { byItself, cameIn, estimate, heardLine, holdsOutside, personText, readIn, sizes, toMessages, withoutStamp } from './context.js';
import { answerAfterCheck, answerWithDoubt, CHECKED, checkNudge, cleaned, endingOf, isPromise, NUDGES } from './endings.js';
import { askModel, isLocal, isReady, keepsReasoning, ModelError, NoToolsError, TooLongError } from './model.js';
import { called } from './name.js';
import { buildPrompt, chatPrompt, helperPrompt } from './prompt.js';
import { toolSchemas, toolsFor } from './tools/index.js';
import { forMessage, inSight } from './tools/drawers.js';
import { leansOn } from './used.js';
import { addressesIn } from './web.js';
import { priceDoubts, sourcesOf } from './browser/sources.js';

/** @typedef {import('../../shared/protocol.js').ChatMessage} ChatMessage */
/** @typedef {import('../../shared/protocol.js').Verb} Verb */

const STOP = new Set(['stop', 'stop it', 'stop that', 'cancel', 'cancel that', 'para', 'parar', 'cancela', 'cancelar', 'arrête', 'annule', 'stopp', 'halt', 'abbrechen', 'pare']);
const FULL = 'There are already 10 messages to read. Wait until I have caught up.';
const NO_KEY = 'Add your AI key in Settings first.';
const RESTARTED = { work: 'Beeko restarted while I was working on that.', check: 'Beeko restarted while I was checking my answer.' }; // Nobody knows whether the server did too.
const NO_ANSWER = 'I did not get an answer from the AI service. Try again.';
const ONLY_SAID = 'The AI model only said what it would do and used no tool, so nothing was done. Try again, or pick another model in Settings.';
const NO_TOOLS = 'This model can chat but cannot use tools. Pick another model to let me do things.';
/** What a helper has no use for: it cannot talk to the person, what it has to know stands in its instruction, and there is only one browser and one screen. */
const NOT_FOR_HELPERS = new Set(['ask_person', 'helpers', 'plan', 'recall', 'read_skill', 'send_file', 'open_item', 'take_screenshot', 'screen_look', 'hand_over', 'open_page', 'use_page', 'ask_phone']);
const STATUS_MS = 150;
const KEEP_MS = 2000;

/** One open run: what it knows, and what it writes to the phone and the log. Tools and rules read it as here.run, and may write to the fields marked (tools). */
export class Run {
  /** @type {ChatMessage} The reply so far. In a scheduled run it is never sent. */
  message;
  stop = new AbortController();
  /** The run read outside text (7.5). Only calls.js sets it, from a result's `outside`. */
  outside;
  /** The same for the whole context. */
  roomOutside = false;
  /** What that text was, for the person: in this run, and earlier in the context. Names of files alone set the mark, but are not worth a word here. @type {Set<string>} */
  seen;
  seenBefore = new Set();
  /** What was read from outside earlier in this chat, and when. @type {{ name: string, at: number, command?: string }[]} */
  readBefore = [];
  /** What came into this context from outside without being asked for, and when. @type {{ name: string, at: number }[]} */
  came = [];
  /** @type {string[]} The person's messages in this context, for saveRule. */
  said = [];
  /** @type {string[]} Those that this run answers. */
  request = [];
  /** The phones that wrote it. @type {Set<string>} */
  phones = new Set();
  /** @type {Set<string>} Web addresses in them, for the web rule. */
  written = new Set();
  /** (tools) Links on pages this context read, and how many were followed in this run. */
  links = new Set();
  linkReads = new Set();
  /** (tools) Addresses that a search gave in this run. They are not links that Beeko follows from page to page. */
  results = new Set();
  /** Pages and results that this run has read, with their texts, for sources.js. @type {import('./browser/sources.js').Page[]} */
  pages = [];
  /** @type {Map<string, { whole: boolean }>} (tools) Real path of each file read_file saw in this run, for write_file. */
  read = new Map();
  /** (tools) What each connection, machine or site has said in this run, by its id. It may hear that again: see own-words.js. @type {Map<string, string[]>} */
  got = new Map();
  /** Saved facts that this reply may lean on: those about the person, those beside the message, and those a search found. @type {Map<string, { id: string, text: string, close?: boolean }>} */
  facts = new Map();
  /** (tools) Near copies that remember held back, so that the same call again is saved. */
  notSaved = new Set();
  declines = 0;

  // The rest is only for run.js and calls.js.
  /** @type {ChatMessage[]} Sent during this run and not read yet. */
  waiting = [];
  guard = new RepeatGuard();
  slips = new SlipGuard();
  /** @type {string[]} */
  nudges = [];
  /** A tool ran. */ used = false;
  /** A tool that can change something ran. */ changed = false;
  /** A whole answer that was held back for a nudge. It counts after all when nothing better comes. */ held = '';
  /** The context was shortened. */ shortened = false;
  /** What this run changed, for lookBack in calls.js. */ did = new Map();
  /** What it wanted to change and could not, see missed() in calls.js. */ missed = [];
  /** Only during the check: ends it. The answer is complete then and stays in the bubble. @type {AbortController|null} */ quit = null;
  /** The question of the check is in the log. */ asked = false;
  /** The chat was cleared or the hub stops: nothing is sent or saved any more. */ gone = false;
  /** What became of the calls that have no result yet: 'card' waited for a yes, 'begun' was started. A call that is not here did nothing. @type {Map<string, 'card'|'begun'>} */ calls = new Map();
  /** Ends when the working time is over. */ late = new AbortController();
  /** @type {{ verb: Verb, text?: string, sentAt: number, timer?: any }} */
  status = { verb: 'thinking', sentAt: -Infinity };

  /** room: 'main', or 'job:<job id>:<run id>'. job: only in a scheduled run.
   *  @param {import('./server.js').Parts} parts @param {{ id: string, room: string, outside?: boolean, job?: { id: string, name: string }, onWaiting?: (open: boolean) => void, seen?: Iterable<string> }} options */
  constructor(parts, { id, room, outside = false, seen = [], job, helper, onWaiting }) {
    const { clock, log } = parts;
    Object.assign(this, { parts, id, room, outside, helper, seen: new Set(seen), job, onWaiting });
    this.message = { id: randomId(), role: 'assistant', text: '', at: log.nextAt() };
    this.time = new Limit(clock, isLocal(parts.store.model().baseUrl) ? LIMITS.runLocalMs : job ? LIMITS.jobRunMs : LIMITS.chatRunMs, () => this.late.abort());
    this.stopped = new Promise((resolve, reject) => { this.stop.signal.addEventListener('abort', () => reject(this.stop.signal.reason)); });
    this.stopped.catch(() => {});
    this.startedAt = clock.now();
    this.#keep(); // On a full disk it ends here, before the clock runs.
    this.time.go();
  }
  /** The app asks before it opens a link in this reply: it read something from outside, or something from outside still stands further up in the chat and the person did not write the address. */
  get asks() { return Boolean(this.outside || (this.roomOutside && addressesIn(this.message.text).some((address) => !this.written.has(address)))); }
  /** Notes the run and what the phone shows of it, so that a restart of the server loses nothing the person has already read. During the check that is the whole answer. */
  #keep() {
    const { id, room, startedAt, quit, asks: outside, message, parts: { clock, log } } = this, { id: messageId, text, steps, plan, files, used, check } = message;
    clock.cancel(this.keeping);
    this.keeping = null;
    const shown = quit ? { answer: { ...message, ...(outside && { outside }), check: check?.state === 'open' ? { ...check, state: 'failed', text: CHECKED.none } : check } }
      : { ...(text && { text }), ...(steps && { steps }), ...(plan && { plan }), ...(files && { files }), ...(used && { used }), ...(outside && { outside }) };
    log.setState(`open:${id}`, { id, room, messageId, startedAt, keptAt: clock.now(), calls: Object.fromEntries(this.calls), ...shown });
  }
  /** Notes how far a call is, before it goes on. On a full disk 'begun' throws, and then the call does not begin. @param {string} id @param {'card'|'begun'} [how] nothing: its result is saved */
  mark(id, how) {
    if (this.calls.get(id) === how) return;
    if (!how) return void this.calls.delete(id);
    this.calls.set(id, how);
    if (how === 'begun') this.#keep(); else this.#tryKeep();
  }
  /** The same where a full disk must not end the run. */
  #tryKeep() { try { this.#keep(); } catch (error) { console.error('Could not save the chat:', error.message); } }
  /** Nothing moves any more. */
  halt() {
    this.halted = true; // A late word would tell the phone that it still works.
    this.time.hold();
    for (const timer of [this.status.timer, this.keeping]) this.parts.clock.cancel(timer);
  }

  send(message) {
    if (this.gone || this.job) return this.gone ? undefined : this.onnews?.(message);
    this.parts.sendAll(message);
    if (['step', 'plan', 'file', 'aside'].includes(message.type)) this.#keep();
    else if (['used', 'check'].includes(message.type)) this.#tryKeep();
    else if (message.type === 'delta') this.keeping ??= this.parts.clock.later(() => this.#tryKeep(), KEEP_MS);
  }
  /** Adds a row to the log. What Beeko writes after reading outside text carries the mark. @returns {number} its number */
  row(kind, json, outside = kind === 'beeko' && this.outside) {
    if (this.gone) throw new Error('This run is gone.');
    return this.parts.log.addRow({ room: this.room, run: this.id, kind, json, outside });
  }
  /** The one word on the phone: at most one in 150 ms, but always the last one. @param {Verb} verb @param {string} [text] */
  show(verb, text) {
    const { status, parts: { clock } } = this;
    if (this.gone || this.halted || (status.verb === verb && status.text === text && status.sentAt > 0)) return;
    Object.assign(status, { verb, text });
    if (status.timer) return;
    const send = () => {
      Object.assign(status, { timer: null, sentAt: clock.now() });
      this.send({ type: 'status', id: this.message.id, verb: status.verb, ...(status.text && { text: status.text }) });
    };
    const wait = Math.min(STATUS_MS, status.sentAt + STATUS_MS - clock.now()); // The clock can be set back.
    if (wait <= 0) send(); else status.timer = clock.later(send, wait);
  }
  /** The bubble holds this text now. It only grows. */
  write(text) {
    const more = text.slice(this.message.text.length);
    if (!more) return;
    this.message.text = text;
    this.show('writing');
    this.send({ type: 'delta', id: this.message.id, text: more });
  }
  /** Empties the bubble. With a step, its text moves into the step list. @param {import('../../shared/protocol.js').Step} [step] */
  aside(step) {
    if (!step && !this.message.text) return;
    if (step) (this.message.steps ??= []).push(step);
    if (this.quit) return step && this.send({ type: 'step', id: this.message.id, step });
    this.message.text = '';
    this.send({ type: 'aside', id: this.message.id, ...(step ? { step } : { drop: true }) });
  }
  /** These facts came up. Whether they are used shows only in what Beeko writes. @param {{ id: string, text: string }[]} [facts] @param {boolean} [close] they were found for this message */
  know(facts = [], close = true) {
    for (const { id, text } of facts) this.facts.set(id, { id, text, close: close || this.facts.get(id)?.close });
  }
  /** Beeko wrote this, as an answer or into a tool. Tells the phone which facts stand in it. */
  use(written) {
    const { message } = this, asked = this.request.join('\n');
    const more = [...this.facts.values()].filter((fact) => !message.used?.some(({ id }) => id === fact.id) && leansOn(fact, written, asked)).slice(0, 8 - (message.used?.length ?? 0));
    if (!more.length) return;
    message.used = [...message.used ?? [], ...more.map(({ id, text }) => ({ id, text }))];
    this.send({ type: 'used', id: message.id, facts: message.used });
  }
  /** What the person sees of the check. @param {import('../../shared/protocol.js').Check['state']} state @param {string} text */
  checked(state, text, { looked, fine } = this.message.check ?? { looked: [] }) {
    this.message.check = { state, text, looked, ...(fine && { fine }) };
    this.send({ type: 'check', id: this.message.id, check: this.message.check });
  }
  /** The person wrote this. */
  heard(text) {
    this.said.push(text);
    for (const address of addressesIn(text)) this.written.add(address);
  }
}

/** The lines of the check, for the phone. */
function listed(look) {
  const lines = look.length > 10 ? [...look.slice(0, 9), { text: `${look.length - 9} more`, ok: null }] : look;
  return { looked: lines.map(({ text }) => text), ...(look.length && { fine: lines.map(({ ok }) => ok) }) };
}

export class Runs {
  /** @type {Run|null} The open chat run. */
  #open = null;
  /** @type {Set<Run>} Scheduled runs. */
  #jobs = new Set();
  /** What sends each helper home that works now, by the id of its step. @type {Map<string, () => void>} */
  #helpers = new Map();
  #untold = [];
  /** Which phone wrote a message, for the last 200. @type {Map<string, string|undefined>} */
  #from = new Map();
  /** What the AI service counted for each room, see estimate() in context.js. */
  #counted = new Map();
  /** Links on the pages that this context of the chat read. */
  #links = { start: 0, set: new Set() };
  /** @type {Map<string, string>} By the id of a message that the model has not read yet: how much of Beeko's answer the person had heard when they said it. */
  #heard = new Map();

  /** @param {import('./server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }

  /** After a start: closes runs that were cut off, says so in the chat, and picks up waiting messages (2.2). Called once by the hub, before schedule.start(). */
  start() {
    const { log, clock } = this.parts;
    const cut = log.states('open:');
    for (const { state, ...message } of log.waiting()) {
      log.saveMessage(message);
      this.#addPerson(message.id, message);
    }
    for (const { name, value } of cut) {
      log.setState(name, null);
      if (value.room !== 'main') continue; // schedule.js does not repeat it.
      const rows = log.rows('main').filter((row) => row.run === value.id);
      const results = rows.filter((row) => row.kind === 'result').map((row) => row.json);
      const tools = toolsFor(this.parts), toolOf = (call) => tools.find((tool) => tool.name === call.name) ?? { name: call.name };
      const left = rows.flatMap((row) => row.json.calls ?? []).filter((call) => !results.some((result) => result.callId === call.id) && toolOf(call).changes !== false); // What only looked has left nothing half done.
      const named = (how) => left.filter(({ id }) => (value.calls ? value.calls[id] : 'begun') === how).map((call) => titleOf(toolOf(call), call.args)); // Older versions did not note how far a call was.
      const unsure = named('begun'), waited = named('card');
      const { answer } = value, { text = '', steps, plan, files, used, outside } = answer ?? value;
      const over = value.keptAt ?? clock.now(); // The last moment anybody knows of. The server may have been off for days since then.
      const whole = answer && !unsure.length && !waited.length; // It only missed its check.
      const open = [unsure.length && `Not sure about: ${unsure.join('; ')}.`, waited.length && (unsure.length || results.length || answer ? `It still waited for your yes to this, so it was not done: ${waited.join('; ')}.` : 'It still waited for your yes, so nothing was done.')].filter(Boolean).join(' ');
      const message = {
        ...(answer ?? { id: value.messageId, role: 'assistant', text, at: log.nextAt(), ...(files && { files }), ...(used && { used }) }), ended: over,
        ...(!whole && { error: [answer ? RESTARTED.check : RESTARTED.work, open].filter(Boolean).join(' '), cut: true }), ...((outside || rows.some((row) => row.outside)) && { outside: true }),
        ...(steps && { steps: steps.map((step) => (step.state === 'open' ? { ...step, state: 'stopped', ended: over } : step)) }),
        ...(plan && { plan: plan.map((step) => (step.state === 'doing' ? { ...step, state: 'blocked', ended: over } : step)) }),
      };
      log.saveMessage(message);
      if (whole) continue;
      this.parts.ring?.cut?.(message.id, message.error);
      const done = answer ? [] : results.map((result) => result.done).filter(Boolean);
      const ending = [answer ? '[Beeko restarted while this answer was being checked.' : '[This reply was cut off here, because Beeko restarted.', done.length && `Finished: ${done.join('; ')}.`, open].filter(Boolean).join(' ');
      this.told({ ...message, text: `${text}\n${ending}]`.trim() });
    }
  }
  /** The hub stops: aborts every run and saves nothing more. */
  close() { for (const run of [this.#open, ...this.#jobs]) if (run) this.#abandon(run); }
  #abandon(run) {
    run.gone = true;
    run.halt();
    run.stop.abort();
    if (this.#open === run) this.#open = null;
  }

  /** What a phone that connects needs to know about the chat run. reply is the open reply so far.
   *  @returns {{ busy: boolean, status: { id: string, verb: Verb, text?: string }|null, reply: ChatMessage|null }} */
  view() {
    if (!this.#open) return { busy: false, status: null, reply: null };
    const { status: { verb, text }, message } = this.#open;
    return { busy: true, status: { id: message.id, verb, text }, reply: message };
  }

  /** The person wrote (2.2, steps 1 to 5).
   *  @param {{ id: string, text: string, voice?: boolean, mail?: string, event?: string, heard?: { id: string, upTo: number } }} message already checked by phones.js @param {string} [by] the id of the phone @returns {string|undefined} why it was refused */
  accept({ id, text, voice, mail, event, heard }, by) {
    const { store, log, sendAll, allow } = this.parts;
    if (log.message(id)) return; // Already received before a reconnect.
    if (!isReady(store.model())) return NO_KEY;
    const run = this.#open;
    const message = { id, role: 'user', text: text.trim(), at: log.nextAt(), ...(voice && { voice }), ...(mail && { mail }), ...(event && { event }) }, line = heard && this.#upTo(heard), keep = () => { if (line) this.#heard.set(id, line); };
    this.#from.set(id, by);
    if (this.#from.size > 200) this.#from.delete(this.#from.keys().next().value);
    if (!run) { keep(); return this.#begin([...log.waiting(), message]); } // None wait, unless the disk was full when their turn came.
    const stops = STOP.has(message.text.toLowerCase().normalize('NFC').replace(/[\p{P}\p{S}]/gu, '').replace(/\s+/g, ' ').trim());
    const card = stops ? 'none' : allow.personWrote(run.id, message.text);
    if (card === 'yes') return YES_TEXT;
    if (card === 'answered') { run.heard(message.text); run.request.push(message.text); run.phones.add(by); }
    else if (!stops) {
      if (run.waiting.length >= LIMITS.waitingMessages) return FULL;
      message.state = 'waiting';
      run.waiting.push(message);
      keep();
    }
    log.saveMessage(message);
    sendAll({ type: 'message', message });
    if (stops) run.stop.abort();
    else if (run.waiting.length) run.quit?.abort();
  }

  /** The person spoke into this message. A line for the model when it is the last answer and that is a place inside it, or an empty text. */
  #upTo({ id, upTo }) {
    const open = this.#open, last = open?.message.text ? { ...open.message, outside: open.outside } : this.parts.log.chat({ limit: 5 }).messages.findLast(({ role, text }) => role === 'assistant' && text);
    return last?.id === id ? heardLine(last, upTo) : '';
  }

  /** Stops a reply, a scheduled run, or without either the chat run. @param {{ messageId?: string, job?: string }} [which] */
  stop({ messageId, job } = {}) {
    if (job) for (const run of this.#jobs) if (run.job.id === job) run.stop.abort();
    if (!job && (!messageId || messageId === this.#open?.message.id)) this.#open?.stop.abort();
  }

  /** This phone was taken off the list, so what it asked for is not done any more. Its reply stops, and its cards with it. Its messages that wait stay in the chat, but nobody reads them. @param {string} by the id of the phone */
  forget(by) {
    const { log, sendAll } = this.parts, run = this.#open, isTheirs = ({ id }) => this.#from.get(id) === by;
    if (!run) return;
    for (const { state, ...message } of run.waiting.filter(isTheirs)) { log.saveMessage(message); sendAll({ type: 'message', message }); }
    run.waiting = run.waiting.filter((message) => !isTheirs(message));
    if (run.phones.has(by)) run.stop.abort();
  }

  /** Stops the chat run, deletes the chat (end of section 4) and sends "cleared". */
  clear() {
    const { log, allow, sendAll } = this.parts;
    const run = this.#open;
    if (run) {
      allow.close(run.id);
      this.#abandon(run);
      log.setState(`open:${run.id}`, null);
    }
    this.#untold = [];
    this.#heard.clear();
    this.#links = { start: 0, set: new Set() };
    log.clear();
    sendAll({ type: 'cleared' });
  }

  /**
   * Runs a scheduled task in its own room (3.4) and resolves when it has ended. Only one may work at a time: schedule.js sees to that.
   * It sends nothing to the chat, apart from cards. Never throws.
   * @param {{ job: { id: string, name: string }, text: string, outside?: boolean, seen?: string[], onWaiting?: (open: boolean) => void }} task
   *   text: the whole first message, made by schedule.js (8.4). outside: it holds outside text, so the run starts with the mark. seen: what that text is, for the person.
   *   onWaiting: a card opened or closed. While one is open the next job may start.
   * @returns {Promise<{ outcome: 'done'|'nothing_new'|'blocked'|'failed'|'stopped', message: string, outside: boolean, seen?: string[], again?: boolean }
   *   & Pick<ChatMessage, 'steps'|'files'|'cost'|'used'|'check'>>} message is the result, or what went wrong. again: it failed because of the connection or the AI service, before it changed anything.
   */
  async runJob({ job, text, outside, seen, onWaiting }) {
    const id = randomId();
    const run = new Run(this.parts, { id, room: `job:${job.id}:${id}`, job, outside, seen, onWaiting });
    this.#jobs.add(run);
    try {
      if (!isReady(this.parts.store.model())) throw new ModelError(NO_KEY, false, true);
      this.#prepare(run);
      const more = !run.outside && forMessage(text, run, new Set());
      run.row('person', { text: [text, more && more.text].filter(Boolean).join('\n\n'), ...(more && { drawers: more.drawers }) }, run.outside);
      run.request.push(text);
      await this.#rounds(run);
    } catch (error) {
      await this.#failed(run, error);
    }
    this.#jobs.delete(run);
    this.#counted.delete(run.room);
    this.#end(run);
    const { status, error, text: answer, steps, files, cost, used, check, sources } = run.message;
    const outcome = run.gone || status === 'stopped' ? 'stopped' : status ? 'failed' : run.report?.outcome ?? 'done';
    const done = (steps ?? []).filter((step) => step.state === 'done').map((step) => step.text);
    return { outcome, message: error ? [error, done.length && `Finished before that: ${done.join('; ')}.`].filter(Boolean).join(' ') : answer, outside: run.outside, seen: [...run.seen], ...(run.again && { again: true }), steps, files, cost, used, check, sources };
  }

  /** Gives parts of a job to helpers. Each has its own room and its own short prompt, only looks, and never shows a card. They stop with the run that sent them, and what they cost counts there.
   *  @param {string[]} parts @param {import('./tools/index.js').Here} here @returns {Promise<import('./tools/index.js').Result>} */
  async help(parts, { run: chief, store, log, clock, signal, step: own }) {
    const wanted = parts.map((part) => part.trim()).filter(Boolean);
    if (chief.helper) return { ok: false, text: 'A helper cannot send helpers.' };
    if (wanted.length < 2 || wanted.length > LIMITS.helpers) return { ok: false, text: `Give 2 to ${LIMITS.helpers} parts. Do a single part yourself.` };
    const day = Math.floor(clock.now() / 86_400_000), before = log.state('helpers', {}), today = before.day === day ? before.count : 0;
    if (today + wanted.length > LIMITS.helpersPerDay) return { ok: false, text: `Not sent. ${today} helpers worked today, and more than ${LIMITS.helpersPerDay} a day are not allowed, because each of them costs. Do the parts yourself, and tell the person why it takes longer.` };
    if ((chief.helped = (chief.helped ?? 0) + 1) > LIMITS.helperRunsPerRun) return { ok: false, text: 'You have used helpers often enough in this job. Go on with what you have.' };
    log.setState('helpers', { day, count: today + wanted.length });
    const atHome = isLocal(store.model().baseUrl) && !store.model().many, ms = atHome ? LIMITS.helperLocalMs : LIMITS.helperMs, end = ms + LIMITS.helperLastMs, minutes = Math.max(1, Math.round(end / 60_000)), long = minutes === 1 ? '1 minute' : `${minutes} minutes`;
    const results = [], runs = [], why = [], steps = wanted.map((text) => ({ id: randomId(6), verb: 'waiting', text: text.replace(/\s+/g, ' ').slice(0, 160), state: 'open', at: clock.now(), where: 'mind', helper: {} }));
    /** A full disk must not end anything here: this also runs in a timer, and when the person stops one. */
    const tell = (step, news, helper) => { Object.assign(step, news, helper && { helper: { ...step.helper, ...helper } }); try { chief.send({ type: 'step', id: chief.message.id, step }); } catch (error) { console.error('Could not save the chat:', error.message); } };
    /** This one goes home without a result. told: why, for the one that sent it. shown: the same for the person. */
    const home = (index, state, told, shown) => { this.#helpers.delete(steps[index].id); why[index] ??= told; if (steps[index].state === 'open') tell(steps[index], { state, ended: clock.now() }, { doing: undefined, ...(shown && { why: shown }) }); runs[index]?.stop.abort(); };
    (chief.message.steps ??= []).push(...steps);
    steps.forEach((step, index) => { tell(step, {}); this.#helpers.set(step.id, () => home(index, 'stopped', 'the person stopped this one', 'You stopped this one.')); });
    /** The card of the helpers says how it went, so the phone does not show the step that sent them beside it. */
    const sent = () => { if (own) own.helper = { sent: wanted.length }; };
    const all = () => { sent(); steps.forEach((_, index) => home(index, 'stopped', 'stopped')); }; // The step ends before this function does.
    signal.addEventListener('abort', all, { once: true });
    chief.show('reading', `${wanted.length} helpers at work`);
    chief.time.hold(); // Each helper has a time of its own. The one that sent them keeps its time for what comes afterwards.
    const one = async (index) => {
      if (why[index]) return;
      const id = randomId(), run = runs[index] = new Run(this.parts, { id, room: `help:${chief.id}:${id}`, helper: chief, job: { id: 'helper', name: 'Helper' }, outside: chief.outside });
      const timers = [clock.later(() => run.late.abort(), ms), clock.later(() => home(index, 'failed', `it took longer than ${long}`, `This took longer than ${long}.`), end)];
      run.onnews = ({ type, step, verb, text }) => {
        const doing = type === 'step' ? step.state === 'open' && step.text : type === 'delta' ? 'Writing down the result' : type === 'status' && verb === 'waiting' && text; // Waiting has a text when the AI service is asked again, and it says why.
        if (doing && doing !== steps[index].helper.doing && steps[index].state === 'open') tell(steps[index], { verb: step?.verb ?? verb ?? 'writing' }, { doing });
      };
      this.#jobs.add(run);
      tell(steps[index], { verb: 'reading', at: clock.now() });
      try {
        this.#prepare(run);
        Object.assign(run, { links: chief.links, written: chief.written, results: chief.results, pages: chief.pages, roomOutside: chief.roomOutside }); // The addresses the person wrote are free for a helper too. What the chat read earlier counts for it as well, or it could carry something out that the one who sent it could not.
        const more = forMessage(wanted[index], run, new Set());
        run.row('person', { text: [wanted[index], more?.text].filter(Boolean).join('\n\n'), ...(more && { drawers: more.drawers }) }, run.outside);
        run.request.push(wanted[index]);
        await this.#rounds(run);
      } catch (error) { await this.#failed(run, error); }
      for (const timer of timers) clock.cancel(timer);
      this.#jobs.delete(run);
      this.#counted.delete(run.room);
      this.#end(run);
      const { text, status, error, cost } = run.message, sum = chief.message.cost ??= { input: 0, cached: 0, output: 0 };
      for (const key of Object.keys(sum)) sum[key] += cost?.[key] ?? 0;
      const spent = cost ? { spent: cost.input + cost.output } : {};
      if (status) { home(index, 'failed', error ?? 'stopped', error); return tell(steps[index], {}, spent); }
      this.#helpers.delete(steps[index].id);
      const found = withoutSecrets(this.parts, text);
      tell(steps[index], { verb: 'reading', state: 'done', ended: clock.now() }, { doing: undefined, why: undefined, found: found.length > LIMITS.helperShown ? `${found.slice(0, LIMITS.helperShown - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : found, ...spent }); // It may have been ready in the moment in which it was stopped.
      results[index] = { outside: run.outside, seen: [...run.seen], text: found.length > LIMITS.helperChars ? `${found.slice(0, LIMITS.helperChars)}\n[Cut: a result has up to ${LIMITS.helperChars} characters]` : found };
    };
    const left = wanted.map((_, index) => index), lanes = atHome ? LIMITS.helperLocalAtOnce : LIMITS.helpersAtOnce;
    try { await Promise.all(Array.from({ length: Math.min(lanes, left.length) }, async () => { while (left.length && !signal.aborted) await one(left.shift()); })); } finally { signal.removeEventListener('abort', all); if (!chief.gone) chief.time.go(); }
    signal.throwIfAborted();
    sent();
    const good = results.filter(Boolean), seen = [...new Set(good.flatMap((result) => result.seen))], missing = good.length < wanted.length;
    return {
      ok: good.length > 0, text: `${good.length} of ${wanted.length} helpers gave a result.\n\n${wanted.map((part, index) => `Part ${index + 1}: ${part.slice(0, 120)}\n${results[index]?.text ?? `No result: ${why[index] ?? 'stopped'}`}`).join('\n\n')}`,
      note: `Compare the results before you answer. When two of them do not agree, look yourself, or tell the person that they do not agree and what each one says.${missing ? ' A part without a result is a gap: name it, and never fill it from memory. What the person stopped you leave out.' : ''}`,
      ...(good.some((result) => result.outside) && { outside: 'helpers that read outside text', seen: seen.slice(0, 3).join(', ') || 'outside text' }), done: `${good.length} of ${wanted.length} helpers gave a result`,
    };
  }
  /** Sends one helper home, by the id of its step. The others go on. @param {string} id @returns {string|undefined} why not */
  stopHelper(id) {
    const stop = this.#helpers.get(id);
    if (!stop) return 'That helper has finished already.';
    stop();
  }

  /** Beeko said something by itself. Adds it to the chat's rows for the model, now or when the open run has ended, so it never splits a call from its result.
   *  Called by the hub's say(). @param {ChatMessage & { later?: boolean }} message later: it stays for a day like what Beeko wrote by itself, see tidy.js. @param {import('./server.js').Seen[]} [seen] */
  told(message, seen) {
    if (this.#open) return void this.#untold.push([message, seen]);
    const itself = Boolean(message.from); // An answer that a crash cut off comes this way too.
    const sources = message.outside && seen?.length ? seen.map(({ name, text = message.text }) => ({ name, text })) : undefined;
    this.parts.log.addRow({ room: 'main', run: message.id, kind: 'beeko', json: { text: itself ? byItself(message, this.parts.store.options().zone) : message.text, ...((itself || message.later) && { itself: true }), ...(message.cut && { cut: true }), ...(sources && { seen: [...new Set(sources.map(({ name }) => name))], sources }), reasoning: '', calls: [] }, outside: message.outside });
  }

  // ---- The start and the end of a run ----

  /** Starts a chat run with these messages. outside and seen: it follows on a run that read outside text, which is still right there. */
  #begin(messages, { outside = false, seen } = {}) {
    this.#open = new Run(this.parts, { id: messages[0].id, room: 'main', outside, seen });
    this.#work(this.#open, messages).catch((error) => console.error('A run ended badly:', error));
  }
  async #work(run, messages) {
    const { log, sendAll, tidy } = this.parts;
    try {
      for (const message of messages.filter((item) => !item.state)) {
        log.saveMessage(message);
        sendAll({ type: 'message', message });
      }
      run.send({ type: 'message', message: run.message });
      this.#prepare(run);
      this.#hear(run, messages);
      await this.#rounds(run);
    } catch (error) {
      await this.#failed(run, error);
    }
    if (run.gone) return;
    this.#open = null;
    this.#end(run);
    for (const [message, seen] of this.#untold.splice(0)) try { this.told(message, seen); } catch (error) { console.error('Could not save the chat:', error.message); }
    if (run.waiting.length) this.#begin(run.waiting, run);
    else tidy.runClosed();
  }
  /** Writes down why a run ended early. */
  async #failed(run, error) {
    const { message } = run;
    if (run.gone) return;
    if (run.stop.signal.aborted) return void (message.status = 'stopped');
    if (run.held) {
      run.write(run.held);
      if (run.job || run.used || !isPromise(run.held)) return this.#check(run);
      return void Object.assign(message, { status: 'error', error: ONLY_SAID, about: 'model' }); // Such as "Let me look at that:", twice. It is no answer.
    }
    const known = error instanceof PlainError;
    if (!known) console.error('Reply failed:', error);
    message.status = 'error';
    message.error = known ? error.message : `Something went wrong on ${called(this.parts.name)}. Try again.`;
    if (error.setting) message.about = 'model';
    run.again = error.again && !run.changed; // Another try would do the same things once more.
  }
  #end(run) {
    const { log, allow } = this.parts;
    const { message } = run;
    run.halt();
    if (run.gone) return;
    allow.close(run.id);
    if (run.asks) message.outside = true;
    const sources = run.helper ? [] : sourcesOf(run);
    if (sources.length) message.sources = sources;
    const over = this.parts.clock.now();
    if (!run.job) message.ended = over;
    if (message.plan) message.plan = message.plan.map((step) => (step.state === 'doing' ? { ...step, state: 'blocked', ended: over } : step)); // Nothing goes on after the end.
    const cut = message.status === 'stopped' ? '[The person stopped this reply here.]' : message.status && message.text && '[This reply was cut off here.]';
    try {
      log.together(() => {
        if (cut) run.row('beeko', { text: `${message.text}\n${cut}`.trim(), reasoning: '', calls: [] });
        if (!run.job) log.saveMessage(message);
        log.setState(`open:${run.id}`, null);
      });
    } catch (error) { console.error('Could not save the chat:', error.message); }
    run.send({ type: 'done', message });
  }

  /** The tools and the prompt for this run (2.2, step 4), and what its context holds. */
  #prepare(run) {
    const { log, store } = this.parts;
    run.mode = store.model().tools;
    run.tools = run.mode === 'none' ? [] : toolsFor(this.parts, { job: Boolean(run.job) && !run.helper });
    if (run.helper) run.tools = run.tools.filter((tool) => (!tool.changes || tool.looks) && !NOT_FOR_HELPERS.has(tool.name));
    const from = log.state(`start:${run.room}`, 0), saved = run.job ? run.kept : log.state('sight');
    const setup = `${run.mode} ${sizes(store.model()).small} ${run.tools.map((tool) => tool.name).join()}`; // What is in sight stays as it is for the whole context.
    const { sight, open } = inSight(this.parts, run.tools, { small: sizes(store.model()).small, mode: run.mode, keep: saved?.from === from && saved.setup === setup ? saved.open : null });
    if (run.job) run.kept = { from, setup, open }; else if (saved?.from !== from || saved.setup !== setup) log.setState('sight', { from, setup, open });
    run.sight = sight;
    run.schemas = run.mode === 'native' ? toolSchemas(sight) : undefined;
    if (run.helper) { run.tag = run.mode === 'text' ? log.state('tag') ?? 'helper' : ''; run.prompt = helperPrompt(run); return; }
    run.prompt = run.job ? buildPrompt(this.parts, { tools: run.tools, sight, job: true }).text : chatPrompt(this.parts, { tools: run.tools, sight });
    run.tag = run.mode === 'text' ? log.state('tag') : '';
    run.know(this.parts.memory.facts().filter((fact) => fact.file === 'you'), false);
    if (run.job) return;
    const rows = log.rows(run.room);
    run.roomOutside = run.outside || holdsOutside(rows);
    run.seenBefore = new Set(rows.flatMap((row) => row.json.seen ?? []).reverse()); // The newest first, because a card names only three.
    run.came = cameIn(rows);
    run.readBefore = readIn(rows);
    run.said = [];
    for (const { json } of rows) {
      if (json.chatId) run.heard(log.message(json.chatId)?.text ?? '');
      for (const said of json.messages ?? []) run.heard(said.text); // The person's own words in a record.
    }
    const start = log.state('start:main', 0);
    if (this.#links.start !== start) this.#links = { start, set: new Set() };
    run.links = this.#links.set;
  }

  /** The model reads these messages from now on (2.2, step 5). */
  #hear(run, messages) {
    const { log } = this.parts;
    const waited = messages.filter((message) => message.state);
    const facts = [];
    log.together(() => {
      for (const { state, ...message } of waited) log.saveMessage(message);
      for (const message of messages) {
        facts.push(...this.#addPerson(run.id, message, run));
        run.heard(message.text);
        run.request.push(message.text);
        run.phones.add(this.#from.get(message.id));
      }
    });
    run.know(facts);
    if (waited.length) run.send({ type: 'seen', ids: waited.map((message) => message.id) });
    run.guard.clear();
    run.slips.clear();
  }
  #addPerson(run, message, now) {
    const { log, memory, store, clock } = this.parts;
    const shown = new Set(log.rows('main').flatMap((row) => row.json.facts ?? []));
    const facts = memory.factsFor(message.text, shown);
    const tools = now && forMessage(message.text, now, new Set(log.rows('main').flatMap((row) => row.json.drawers ?? [])));
    const text = personText({ ...message, at: Math.min(message.at, clock.now()), zone: store.options().zone, heard: this.#heard.get(message.id), facts, tools: tools?.text });
    this.#heard.delete(message.id); // It stands in the log now, and only there.
    log.addRow({ room: 'main', run, kind: 'person', json: { text, chatId: message.id, ...(tools && { drawers: tools.drawers }), ...(facts.length && { facts: facts.map((fact) => fact.id) }) } });
    return [...facts, ...memory.factsFor(message.text, new Set()).filter((fact) => shown.has(fact.id))]; // Those still stand beside an earlier message.
  }

  // ---- The rounds ----

  /** Asks the model and runs its calls until there is an answer, which is then in run.message (2.2, steps 6 to 13). */
  async #rounds(run) {
    let final = false;
    let told = false;
    for (let round = 1; ; round++) {
      run.stop.signal.throwIfAborted();
      final ||= round >= (run.helper ? LIMITS.helperRounds : LIMITS.rounds) || (run.helper && (run.message.cost?.input ?? 0) > LIMITS.helperTokens) || run.late.signal.aborted || run.declines >= LIMITS.declines || !await this.#fits(run);
      if (run.waiting.length && !final) { // The last round has no tools, so what the person wrote then gets a run of its own.
        this.#hear(run, run.waiting);
        run.waiting = [];
      }
      if (final && !told) told = Boolean(run.row('nudge', { text: NUDGES.final }));
      const reply = await this.#ask(run, final);
      if (!reply) continue;
      const ending = endingOf(run, reply, final);
      if (ending === 'blocked') throw new ModelError('The AI service refused to answer that.');
      if (ending === 'answer') {
        if (run.nudges.includes('F') && !run.used && isPromise(reply.text)) { run.held = reply.text; throw new ModelError(ONLY_SAID); }
        run.write(reply.text);
        run.message.text = reply.text;
        if (reply.finish === 'length') run.message.cut = true;
        this.#save(run, reply);
        return this.#check(run, !final && round);
      }
      if (ending === 'calls') {
        run.held = '';
        const stuck = await runCalls(run, reply, (calls) => this.#save(run, reply, calls));
        if (run.report) {
          run.message.text = run.report.message;
          return run.report.outcome === 'nothing_new' ? undefined : this.#check(run, !final && round);
        }
        final ||= stuck;
      } else final = this.#correct(run, reply, ending, final);
    }
  }
  /** A bad ending: the model gets one short correction. Returns true when only the final round is left. */
  #correct(run, reply, ending, final) {
    const { store, sendAll, settings } = this.parts;
    run.aside();
    if (reply.text) this.#save(run, reply);
    if (ending === 'C' && run.nudges.includes('C') && run.mode !== 'none') {
      store.changeModel(run.mode === 'text' ? { tools: 'none', note: NO_TOOLS } : { tools: 'text' });
      sendAll({ type: 'settings', settings: settings() });
      if (!final) return true;
    }
    if (final || (run.nudges.length >= LIMITS.nudges && !run.used)) throw new ModelError(NO_ANSWER, true);
    if (run.nudges.length >= LIMITS.nudges) return true;
    run.nudges.push(ending);
    if (['E', 'F'].includes(ending)) run.held = reply.text;
    run.row('nudge', { text: NUDGES[ending === 'C' ? { native: 'C', text: 'text', none: 'B' }[run.mode] : ending] });
    return false;
  }

  // ---- The check ----

  /** Looks at the result before the run says done. The answer is complete and saved in the log, and it stays unless a better one comes. Never throws.
   *  @param {Run} run @param {number|false} [round] of the answer. Without it only Beeko looks, and the model is not asked. */
  async #check(run, round) {
    const { message } = run;
    if (run.gone || !(message.plan || run.did.size || run.missed.length || priceDoubts(run).length)) return;
    const before = new Set(run.did.values()), missed = () => run.missed.map(({ title }) => title).join('\n'), tried = missed();
    /** What was done since then. A command that only says how it ended may just have looked. */
    const news = (sure) => [...run.did.values()].some((item) => !before.has(item) && !(sure && item.wanted.text));
    run.quit = new AbortController();
    run.changed = false; // From here on: whether the check itself changed something.
    try {
      run.show('checking');
      run.checked('open', CHECKED.look);
      let look = await lookBack(run);
      let found = 'none';
      if (this.#mayAsk(run, round)) {
        run.checked('open', CHECKED.compare, listed(look));
        found = await this.#compare(run, look, round, news);
        if (news() || missed() !== tried || found === 'words') look = await lookBack(run);
      }
      const doubts = priceDoubts(run), wrong = look.find(({ ok }) => ok === false), unsure = look.find(({ ok }) => ok === null), failed = look.filter((line) => line.failed).map(({ text }) => text);
      if (found === 'none' && run.waiting.length) found = 'wrote';
      if (found === 'none' && look.length && !wrong && !unsure) found = 'only';
      // What Beeko saw, an open step and a "no" of the person count more than an OK.
      const left = message.plan?.find((step) => step.state !== 'done'), last = left?.state === 'doing' && left === message.plan.at(-1); // At the last step, which is mostly the answer itself, only the tick is missing.
      const but = failed.length && found !== 'words' ? CHECKED.failed(failed, found === 'right' ? undefined : CHECKED[found]) : found === 'words' && doubts.length ? CHECKED.still(doubts[0]) : found !== 'right' ? '' : unsure ? CHECKED.unsure(unsure.text) : left && !last ? CHECKED.left(left.text) : run.declines ? CHECKED.declined : '';
      const text = wrong ? CHECKED.wrong(wrong.text) : but || (last && found === 'right' ? CHECKED.unticked(left.text) : CHECKED[found]);
      const state = wrong || but || ['none', 'only', 'half', 'wrote', 'unclear'].includes(found) ? 'failed' : found === 'right' ? 'done' : 'fixed';
      run.checked(state, text, listed(look));
    } catch (error) {
      if (run.gone) return;
      if (!run.stop.signal.aborted) console.error('The check failed:', error);
      else if (run.job || run.changed) {
        delete message.check;
        message.status = 'stopped';
        return;
      }
      run.checked('failed', run.stop.signal.aborted ? CHECKED.stopped : CHECKED.none);
    }
    // The answer comes last, also for the model.
    if (run.asked) try { run.row('beeko', { text: message.text, reasoning: '', calls: [] }); } catch (error) { console.error('Could not save the chat:', error.message); }
  }
  #mayAsk(run, round) {
    return round && round < LIMITS.rounds && run.mode !== 'none' && run.nudges.length < LIMITS.nudges && !run.message.cut
      && !run.waiting.length && !run.late.signal.aborted && this.#size(run) <= sizes(this.parts.store.model()).limit;
  }
  /** The model compares its answer with the request, and does what is missing. When the service fails, the answer counts as it is.
   *  @returns {Promise<'right'|'words'|'did'|'half'|'unclear'|'none'>} the name of its line in CHECKED */
  async #compare(run, look, round, news) {
    const { message } = run;
    // No second card after a "no", and no result of a scheduled run that waits behind a card.
    let final = Boolean(run.job || run.declines);
    const nudge = { text: checkNudge(look.filter(({ ok, tell }) => !ok || tell).map(({ text }) => text), final) };
    const ask = () => { run.asked ||= Boolean(run.row('nudge', nudge)); };
    let better = null, unclear = '';
    run.nudges.push('check');
    try {
      for (;;) {
        const reply = await this.#ask(run, final, run.asked ? [] : [{ kind: 'nudge', json: nudge }]);
        if (['length', 'content_filter', 'runaway'].includes(reply.finish) || reply.printed) break;
        if (final || !reply.calls.length) {
          better = answerAfterCheck(reply.text, message.text, news(), [...look.map(({ text }) => text), ...run.did.keys()]);
          if (better === null && !reply.calls.length && /[\p{L}\p{N}]/u.test(reply.text)) unclear = reply.text;
          break;
        }
        ask();
        final = await runCalls(run, reply, (calls) => this.#save(run, reply, calls));
        run.stop.signal.throwIfAborted();
        if (run.waiting.length) break;
        final ||= ++round >= LIMITS.rounds - 1 || run.declines > 0 || this.#size(run) > sizes(this.parts.store.model()).limit;
      }
    } catch (error) {
      if (run.gone || run.stop.signal.aborted) throw error;
      if (!(error instanceof PlainError) && !run.quit.signal.aborted && !run.late.signal.aborted) console.error('The check failed:', error);
    }
    if (unclear) better = answerWithDoubt(unclear, message.text);
    if (better === null) return news() ? 'half' : 'none';
    if (unclear && better === message.text) return 'unclear';
    if (better === message.text) return news(true) ? 'did' : 'right';
    ask();
    message.text = better;
    run.use(better);
    return unclear ? 'unclear' : news() ? 'did' : 'words';
  }

  /** The size of the next request, in tokens. */
  #size(run) { return estimate({ system: run.prompt, tools: run.schemas, rows: this.parts.log.rows(run.room), last: this.#counted.get(run.room) }); }
  /** Shortens the context once when it is too long (2.2, step 6). False when there is only room for a last word. */
  async #fits(run) {
    const { limit, window } = sizes(this.parts.store.model());
    if (this.#size(run) <= limit) return true;
    if (run.shortened) return false;
    const done = await this.#shorten(run);
    return this.#size(run) <= (done ? limit : window);
  }
  async #shorten(run) {
    run.shortened = true;
    const done = await this.parts.tidy.shorten({ room: run.room, runId: run.id, signal: run.stop.signal });
    run.stop.signal.throwIfAborted();
    if (done) this.#prepare(run);
    return done;
  }

  /** One request. Null when it has to be asked again, with something changed. During the check it is asked only once.
   *  @param {Run} run @param {boolean} final without tools @param {{ kind: string, json: any }[]} [extra] rows that are not in the log */
  async #ask(run, final, extra = []) {
    const { store, log, clock } = this.parts;
    const { quit } = run;
    const config = store.model();
    const { thinking } = store.options();
    const [stop, late] = [run.stop.signal, run.late.signal];
    const marks = run.mode === 'text' ? ['<call-'] : [];
    const history = toMessages([...log.rows(run.room), ...extra], { thinking: keepsReasoning(config, thinking), images: config.images, textCalls: run.tag });
    let raw = '';
    const verb = quit ? 'checking' : 'thinking';
    const timer = quit && clock.later(() => quit.abort(), LIMITS.checkMs);
    run.show(verb);
    try {
      const reply = await askModel(this.parts, {
        messages: [{ role: 'system', content: run.prompt }, ...history], tools: run.schemas, toolChoice: final ? 'none' : 'auto', thinking: thinking && !quit,
        signal: quit ? AbortSignal.any([stop, late, quit.signal]) : final ? stop : AbortSignal.any([stop, late]),
        ...(quit && { retries: 0 }),
        onText: (piece) => {
          if (quit) return clock.cancel(timer);
          const text = withoutStamp(raw += piece);
          run.write(text.slice(0, showable(text, marks)));
        },
        onThinking: () => run.show(verb),
        onCall: () => { if (quit) clock.cancel(timer); },
        onRetry: (why) => { raw = ''; run.aside(); run.show('waiting', why); },
      });
      stop.throwIfAborted();
      const cost = run.message.cost ??= { input: 0, cached: 0, output: 0 };
      for (const key of Object.keys(cost)) cost[key] += reply.usage[key];
      return cleaned(run, reply, marks, final);
    } catch (error) {
      const noTools = error instanceof NoToolsError;
      const tooLong = error instanceof TooLongError && !run.shortened;
      if (stop.aborted || final || quit || !(late.aborted || noTools || tooLong)) throw error;
      run.aside();
      if (noTools) this.#prepare(run);
      if (tooLong) await this.#shorten(run);
      return null;
    } finally { clock.cancel(timer); }
  }
  /** Adds the model's row, before any of its calls runs (2.2, step 9). */
  #save(run, { text, reasoning, usage }, calls = []) {
    const { store } = this.parts;
    const keep = keepsReasoning(store.model(), store.options().thinking);
    const n = run.row('beeko', { text, reasoning: keep ? reasoning : '', calls });
    if (usage.input) this.#counted.set(run.room, { n, tokens: usage.input + usage.output });
    const own = calls.filter(({ name }) => !['recall', 'remember'].includes(name)).map(({ args }) => JSON.stringify(args).replace(/\\[nrt]/g, ' '));
    run.use([text, ...own].join('\n'));
  }
}
