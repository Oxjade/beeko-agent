// A made-up server with the same interface as Connection, so the app can be tried without a real one.
// It follows the same messages as the real one. Nothing leaves the phone, and nothing outside the app is looked at.
// Each story in demo-stories.js is a generator: "yield 900" waits 900 ms, and a yielded card waits for the answer. The clock is the
// one of look/motion.js, so a story can be stepped through in frozen time.
import { after, now } from '../../look/motion.js';
import { checkFromPhone } from '../../shared/from-phone.js';
import { HOME_LATER, later } from '../../shared/later.js';
import { randomId, toBase64, VERSION } from '../../shared/protocol.js';
import { allowed, atlas, facts, health, jobs, longAgo, nextTime, phones, problemsOn, scenes, settings, skills, told, upcomingOf, verdict, welcome } from './demo-world.js';
import { abilities, more, stories } from './demo-more.js';
import { storyFor } from './demo-stories.js';

const PART = 192 * 1024;
const CARD_MS = 10 * 60_000, REASON_MS = 3 * 60_000;

export class Pretend {
  #send; #link; #here = true; #closed = false; #began = Date.now() - now() * 1000; #offs = new Set();
  #messages = []; #old = []; #waiting = []; #cards = []; #files = new Map(); #undo = new Map(); #run = null; #world;
  #load = null; // Ends the pretend download.
  #why = null; // The card that got a no, while its reason may still come: { id, go(note), off }

  /** scene: how it begins, one of the names in demo-world.js. @param {{ scene?: string }} options */
  constructor({ scene = 'fresh' } = {}, onLink, onMessage) {
    this.#link = onLink;
    this.#send = (message) => { if (this.#here && !this.#closed) onMessage(structuredClone(message)); };
    const at = this.at(), wanted = scenes[scene] ?? scenes.fresh;
    this.#world = { settings: { ...settings, ...wanted.settings }, facts: facts(at), jobs: wanted.empty ? [] : jobs(at), phones: phones(at), told: told(at), skills, allowed: allowed(at), atlas: atlas(at) };
    if (wanted.empty) Object.assign(this.#world, { facts: [], skills: [], allowed: [], phones: phones(at).slice(0, 1), told: [] });
    const old = wanted.old ? longAgo(at) : [], later = wanted.messages?.(at) ?? [];
    this.#messages = wanted.empty ? [] : [...old.splice(-10), welcome(later[0]?.at ?? at), ...later];
    this.#old = old;
    onLink('connecting');
    queueMicrotask(() => { this.#ready(); if (wanted.away) this.#later(300, () => this.#away()); if (wanted.load) this.send({ type: 'voiceFile', do: 'load' }); for (const text of wanted.say ?? []) this.send({ type: 'send', id: randomId(), text }); });
  }

  // ---- What Connection offers ----
  send(message) {
    if (!this.#here || this.#closed) return false;
    const checked = checkFromPhone(message);
    if (checked?.message) this.#hear(checked.message);
    else if (checked?.error) this.#send({ type: 'refused', id: checked.id ?? 'none', error: checked.error });
    return true;
  }
  wake() { if (!this.#here && !this.#closed) this.#back(); }
  close() { this.#closed = true; for (const off of this.#offs) off(); this.#offs.clear(); }

  /** For the files in demo/. */
  tell(message) { this.#send(message); }

  // ---- What the stories use ----
  at() { return Math.round(this.#began + now() * 1000); }
  get world() { return this.#world; }
  /** Loses the connection and comes back by itself. */
  nap(ms) { this.#later(0, () => { this.#away(); this.#later(ms, () => this.#back()); }); }
  status(verb, text) { const { message } = this.#run; this.#run.status = { id: message.id, verb, ...(text && { text: text.slice(0, 60) }) }; this.#send({ type: 'status', ...this.#run.status }); }
  /** Starts a step. The result ends it: end('done', 'Read budget.xlsx'), and gives back its id. where: what it works with, as in the protocol. */
  step(verb, text, where = 'computer') {
    const run = this.#run, { message, asked } = run, step = { id: randomId(6), verb, text, state: 'open', at: asked?.at ?? this.at(), ...(asked && { waited: asked.waited }), where }; // The card belongs to the step that comes after it, as on a real server.
    run.asked = null;
    const show = () => { message.steps = [...(message.steps ?? []).filter((item) => item.id !== step.id), { ...step }]; this.#send({ type: 'step', id: message.id, step: { ...step } }); };
    show();
    this.status(verb, text);
    return (state = 'done', words = step.text, more) => { Object.assign(step, { state, text: words, ended: this.at(), ...more }); show(); return step.id; };
  }
  /** plan(['one', 'two']) shows a plan, and the function it returns moves on: go() ends the present step and starts the next. */
  plan(texts) {
    const { message } = this.#run;
    let index = 0;
    const show = () => this.#send({ type: 'plan', id: message.id, steps: message.plan });
    message.plan = texts.map((text, i) => ({ text, state: i ? 'todo' : 'doing', ...(!i && { started: this.at() }) }));
    show();
    return () => {
      const at = this.at();
      message.plan = message.plan.map((item, i) => (i === index ? { ...item, state: 'done', ended: at } : i === index + 1 ? { ...item, state: 'doing', started: at } : item));
      index += 1; show();
    };
  }
  /** Writes an answer the way it comes in from an AI service: a few words at a time, with small rests between sentences. */
  * write(text) {
    const { message } = this.#run;
    this.status('writing');
    yield 220;
    const parts = text.match(/\s*\S+/g) ?? [];
    for (let i = 0, n = 0; i < parts.length; n++) {
      const some = parts.slice(i, i + 1 + ((n * 7) % 3)), piece = some.join('');
      i += some.length;
      message.text += piece;
      this.#send({ type: 'delta', id: message.id, text: piece });
      yield 34 + ((n * 37) % 58) + (/[.!?:]$/.test(piece) ? 170 : /,$/.test(piece) ? 70 : 0);
    }
  }
  /** Says something before the next step. The words then belong to the steps, as with a real server. */
  * first(text) {
    yield* this.write(text);
    yield 420;
    const { message } = this.#run, at = this.at(), step = { id: randomId(6), verb: 'thinking', text, state: 'done', at, ended: at };
    message.text = '';
    message.steps = [...(message.steps ?? []), step];
    this.#send({ type: 'aside', id: message.id, step });
  }
  /** Sends a file to the phone. bytes is a Uint8Array. */
  file(name, type, bytes) {
    const { message } = this.#run, file = { id: randomId(9), name, type, size: bytes.length, until: this.at() + 24 * 3_600_000 };
    this.#files.set(file.id, bytes);
    message.files = [...(message.files ?? []), file];
    this.#send({ type: 'file', id: message.id, file });
  }
  /** sources: the pages that the answer comes from, as in shared/from-hub/browser.js. */
  outside(sources) { Object.assign(this.#run.message, { outside: true, ...(sources && { sources }) }); }
  /** A call, word for word, under the answer. */
  talked(talk) { this.#run.message.talk = talk; }
  /** Facts from the memory that this reply leans on. One that was forgotten in the meantime is not among them. */
  use(...ids) {
    const { message } = this.#run, facts = this.#world.facts.filter((fact) => ids.includes(fact.id)).map(({ id, text }) => ({ id, text }));
    if (facts.length) { message.used = facts; this.#send({ type: 'used', id: message.id, facts }); }
    return facts.length > 0;
  }
  /** What the person sees of the check, in the same steps as on a real server. looked: a line for each thing. */
  check(state, text, looked = this.#run.message.check?.looked ?? []) {
    const { message } = this.#run;
    if (state === 'open') this.status('checking');
    message.check = { state, text, looked, ...(looked.length && { fine: looked.map(() => true) }) };
    this.#send({ type: 'check', id: message.id, check: { ...message.check } });
  }
  /** A better answer comes only at the end, and whole. */
  better(text) { this.#run.message.text = text; }
  /** Saves a fact and tells the phone, with an undo. */
  remember(text, file = 'you') {
    const { facts: list } = this.#world, fact = { id: randomId(6), file, date: new Date(this.at()).toISOString().slice(0, 10), text, when: [] };
    this.#world.facts = [...list, fact];
    this.#memory('saved', fact, () => { this.#world.facts = this.#world.facts.filter((item) => item.id !== fact.id); });
  }
  addJob(job) {
    const whole = { id: randomId(6), on: true, running: false, next: null, ...job }, { jobs: before } = this.#world;
    this.#world.jobs = [...before, whole];
    this.#jobs(whole.id, () => { this.#world.jobs = this.#world.jobs.filter((item) => item.id !== whole.id); });
    this.#ring(whole);
    return whole;
  }
  /** Beeko speaks first, because of a schedule. */
  speakUp(job, text) {
    const message = { id: randomId(), role: 'assistant', text, at: this.at(), from: { job: job.id, name: job.name } };
    this.#messages.push(message);
    this.#send({ type: 'message', message }); this.#send({ type: 'done', message });
  }

  /** A card that belongs to no reply, such as the one for a button on the first screen. then(outcome) hears how it ended. */
  ask(wanted, then) {
    const card = { id: randomId(9), kind: 'allow', at: this.at(), expires: this.at() + CARD_MS, ...wanted };
    this.#cards.push({ card, off: this.#later(CARD_MS, () => this.#answered(card.id, 'expired', {})), then });
    this.#send({ type: 'ask', card });
  }
  /** Something that happens a little later. */
  soon(ms, fn) { this.#later(ms, fn); }

  // ---- Inside ----
  #later(ms, fn) { const off = after(ms, () => { this.#offs.delete(off); if (!this.#closed) fn(); }); this.#offs.add(off); return off; }
  #ready() {
    const { settings: now_, jobs: list } = this.#world, run = this.#run;
    this.#send({ type: 'ready', version: VERSION, hubName: 'atlas', screen: false, pair: 'sudo beeko pair', folder: '/var/lib/beeko/.beeko', settings: now_, history: this.#messages, more: this.#old.length > 0, busy: Boolean(run), status: run?.status ?? null, cards: this.#cards.map(({ card }) => card), jobs: list, upcoming: upcomingOf(list), abilities });
  }
  #away() { this.#here = false; this.#link('offline'); }
  #back() { this.#here = true; this.#link('connecting'); this.#later(500, () => this.#ready()); }

  #begin({ id, text, voice }) {
    const message = { id: randomId(), role: 'assistant', text: '', at: this.at() };
    this.#messages.push(message);
    this.#run = { message, story: (stories.find(([fits]) => fits.test(text))?.[1] ?? storyFor(text, voice))(this, text, voice), status: { id: message.id, verb: 'thinking' }, off: null };
    if (id) this.#send({ type: 'seen', ids: [id] });
    this.#send({ type: 'message', message });
    this.#run.off = this.#later(700, () => this.#next());
  }
  #next(answer) {
    const run = this.#run;
    if (!run) return;
    const { value, done } = run.story.next(answer);
    if (done) return this.#finish(value);
    if (typeof value === 'number') run.off = this.#later(value, () => this.#next());
    else this.#ask(value);
  }
  #ask(wanted) {
    const { message, status } = this.#run, id = randomId(9), card = { id, kind: 'allow', at: this.at(), messageId: message.id, expires: this.at() + CARD_MS, ...wanted };
    const off = this.#later(CARD_MS, () => this.#answered(id, 'expired', {}));
    const end = card.kind === 'question' && this.step('waiting', 'Asking you a question');
    this.#cards.push({ card, off, then: (outcome, answer) => { const waited = this.at() - card.at; if (end) end('done', 'Asked you a question', { waited }); else this.#run.asked = { at: card.at, waited }; if (status) this.status(status.verb); this.#next({ outcome, yes: outcome === 'once' || outcome === 'always', ...answer }); } });
    this.status('waiting');
    this.#send({ type: 'ask', card });
  }
  #answered(id, outcome, answer, more = false) {
    const open = this.#cards.find((item) => item.card.id === id);
    if (!open && this.#why?.id === id) { this.#why.go(answer?.note); return this.#send({ type: 'asked', id, outcome: 'no' }); }
    if (!open) return this.#send({ type: 'refused', id, error: 'That was already answered.', about: 'answer' });
    this.#cards = this.#cards.filter((item) => item !== open);
    open.off();
    this.#send({ type: 'asked', id, outcome });
    if (outcome === 'always') this.#world.allowed = [...this.#world.allowed, { id: randomId(6), label: open.card.exact ?? open.card.title, kind: open.card.about ?? 'file', at: this.at(), lastUsed: this.at() }];
    if (outcome === 'closed') return;
    const go = (note) => { this.#why?.off(); this.#why = null; open.then(outcome, { ...answer, ...(note && { note }) }); };
    if (more) this.#why = { id, go, off: this.#later(REASON_MS, () => go()) }; else go();
  }
  #finish({ status, error } = {}) {
    const { message, off } = this.#run;
    off?.(); this.#why?.off(); this.#why = null;
    this.#run = null;
    message.ended = this.at();
    if (status) message.status = status;
    if (error) message.error = error;
    if (status) message.steps = message.steps?.map((step) => (step.state === 'open' ? { ...step, state: status === 'stopped' ? 'stopped' : 'failed', ended: message.ended } : step));
    if (message.plan) message.plan = message.plan.map((step) => (step.state === 'doing' ? { ...step, state: 'blocked', ended: message.ended } : step)); // Nothing goes on after the end, as on a real server.
    for (const { card } of [...this.#cards]) if (card.messageId === message.id) this.#answered(card.id, 'closed');
    this.#send({ type: 'done', message });
    const next = this.#waiting.shift();
    if (next) { delete next.state; this.#begin(next); }
  }
  #phones() { this.#send({ type: 'phones', phones: this.#world.phones, told: this.#world.told }); }
  #memory(how, { id, text } = {}, undo) { this.#send({ type: 'memory', facts: this.#world.facts, ...(how && { changed: { id, how, text, undo: this.#undoable(undo, () => this.#memory()) } }) }); }
  #jobs(id, undo) { const { jobs: list } = this.#world; this.#send({ type: 'jobs', jobs: list, upcoming: upcomingOf(list), ...(id && { changed: { id, ...(undo && { undo: this.#undoable(undo, () => this.#jobs()) }) } }) }); }
  #undoable(undo, tell) { const id = randomId(9); this.#undo.set(id, () => { undo(); tell(); }); return id; }
  /** A reminder that is due while the app is open really comes. */
  #ring(job) {
    const wait = job.next - this.at();
    if (job.kind !== 'reminder' || !job.next || wait > 30 * 60_000) return;
    this.#later(Math.max(0, wait), () => { const now_ = this.#world.jobs.find((item) => item.id === job.id); if (now_?.on) this.#rang(now_); });
  }
  #rang(job) {
    const { atlas: server } = this.#world, told = job.target !== 'server' ? { outcome: 'done', message: 'Told you in the chat' } : problemsOn(server).length ? { outcome: 'done', message: verdict(server) } : { outcome: 'nothing_new', message: 'Nothing wrong on atlas' };
    this.speakUp(job, job.kind === 'reminder' ? `Time to ${job.what}.` : job.target === 'server' ? health(server, this.at()) : 'I looked just now. Nothing in this demo is real, so there is nothing to report. A result would stand here.');
    const next = nextTime(job.words, this.at());
    this.#world.jobs = this.#world.jobs.map((item) => (item.id === job.id ? { ...item, running: false, next, on: item.on && next !== null, last: { at: this.at(), ...told } } : item));
    this.#jobs(job.id);
  }

  /** The pretend server loads the voice file in about six seconds, checks it and tries it. */
  #voiceFile(what) {
    this.#load?.(); this.#load = null;
    const show = (file) => { const { settings } = this.#world, { size, got } = settings.voice.file; this.#world.settings = { ...settings, voice: { ...settings.voice, file: { size, ...(got && { got }), ...file } } }; this.#send({ type: 'voice', voice: this.#world.settings.voice }); };
    if (what === 'stop') return show({ state: 'none' });
    if (what === 'remove') return show({ state: 'none', got: 0 });
    if (what === 'check') { show({ state: 'trying' }); this.#load = this.#later(1500, () => show({ state: 'ready' })); return; }
    const step = () => {
      const { size, got = 0 } = this.#world.settings.voice.file, now_ = Math.min(size, got + 6_000_000);
      show({ state: now_ === size ? 'checking' : 'loading', got: now_ });
      this.#load = now_ < size ? this.#later(250, step) : this.#later(900, () => { show({ state: 'trying' }); this.#load = this.#later(1400, () => show({ state: 'ready', got: 0 })); });
    };
    step();
  }
  #hear(message) {
    const world = this.#world, refuse = (error, about) => this.#send({ type: 'refused', id: message.id, error, about });
    switch (message.type) {
      case 'send': {
        if (this.#messages.some((item) => item.id === message.id)) return;
        const own = { id: message.id, role: 'user', text: message.text, at: this.at(), ...(message.voice && { voice: true }), ...(this.#run && { state: 'waiting' }) };
        this.#messages.push(own);
        this.#send({ type: 'message', message: own });
        const question = this.#cards.find(({ card }) => card.kind === 'question');
        if (question) { delete own.state; this.#send({ type: 'seen', ids: [own.id] }); return this.#answered(question.card.id, 'answered', { text: message.text }); }
        if (this.#run) return void this.#waiting.push(own);
        return this.#begin({ text: message.text, voice: message.voice });
      }
      case 'stop': if (this.#run && !message.job) this.#finish({ status: 'stopped' }); return;
      case 'answer': return this.#answered(message.id, message.choice ?? 'answered', { text: message.text, note: message.note }, message.choice === 'no' && message.more && !message.note);
      case 'clear': if (this.#run) { this.#waiting = []; this.#finish({ status: 'stopped' }); } this.#messages = []; this.#old = []; return this.#send({ type: 'cleared' });
      case 'older': { const page = this.#old.splice(-12); this.#messages = [...page, ...this.#messages]; return this.#send({ type: 'history', messages: page, more: this.#old.length > 0 }); }
      case 'getFile': return this.#later(90, () => {
        const bytes = this.#files.get(message.id);
        if (!bytes) return this.#send({ type: 'filePart', id: message.id, from: message.from, error: 'That file is no longer here. Ask me for it again.' });
        const part = bytes.subarray(message.from, message.from + PART);
        this.#send({ type: 'filePart', id: message.id, from: message.from, data: toBase64(part), last: message.from + part.length >= bytes.length });
      });
      case 'getMemory': return this.#memory();
      case 'addFact': return this.remember(message.text, message.file);
      case 'editFact': {
        const old = world.facts.find((fact) => fact.id === message.id), before = world.facts;
        if (!old) return refuse('I do not remember that any more.', 'fact');
        world.facts = message.text.trim() ? before.map((fact) => (fact === old ? { ...fact, text: message.text } : fact)) : before.filter((fact) => fact !== old);
        return this.#memory(message.text.trim() ? 'changed' : 'forgotten', { id: old.id, text: message.text || old.text }, () => { world.facts = before; });
      }
      case 'undo': { const undo = this.#undo.get(message.id); if (!undo) return refuse('That can no longer be undone.', 'undo'); this.#undo.delete(message.id); return undo(); }
      case 'getAllowed': return this.#send({ type: 'allowed', entries: world.allowed });
      case 'removeAllowed': world.allowed = world.allowed.filter((item) => item.id !== message.id); return this.#send({ type: 'allowed', entries: world.allowed });
      case 'getSkills': return this.#send({ type: 'skills', skills: world.skills });
      case 'getPhones': return this.#phones();
      case 'renamePhone': {
        const name = message.name.trim();
        if (world.phones.some((item) => item.id !== message.id && item.name === name)) return refuse('Another phone already has that name.', 'phone');
        world.phones = world.phones.map((item) => (item.id === message.id ? { ...item, name } : item));
        return this.#phones();
      }
      case 'removePhone': {
        const [gone, mine] = [world.phones.find((item) => item.id === message.id), world.phones.find((item) => item.thisOne)];
        world.phones = world.phones.filter((item) => item !== gone);
        if (gone) world.told = [{ text: `${mine.name} removed ${gone.name}.`, by: mine.name, at: this.at() }, ...world.told];
        return this.#phones();
      }
      case 'setJob': {
        const job = world.jobs.find((item) => item.id === message.id), before = world.jobs;
        if (!job) return refuse('That schedule is no longer there.', 'job');
        if (message.remove) { world.jobs = before.filter((item) => item !== job); return this.#jobs(job.id, () => { world.jobs = before; }); }
        if (message.on !== undefined) world.jobs = before.map((item) => (item === job ? { ...item, on: message.on, next: message.on ? nextTime(item.words, this.at()) : null } : item));
        if (message.runNow) { world.jobs = before.map((item) => (item === job ? { ...item, running: true } : item)); this.#later(2600, () => this.#rang(job)); }
        return this.#jobs(job.id);
      }
      case 'setModel': return this.#later(1900, () => {
        if (message.key && !/^\S{8,}$/.test(message.key)) return this.#send({ type: 'settingsError', about: 'model', error: 'The AI service did not accept that key.' });
        world.settings = { ...world.settings, baseUrl: message.baseUrl, model: message.model || world.settings.model || settings.model, ready: true, local: /localhost|127\.0\.0\.1/.test(message.baseUrl) };
        this.#send({ type: 'settings', settings: world.settings });
      });
      case 'setHome': if (!later.smartHome) return this.#send({ type: 'settingsError', about: 'home', error: HOME_LATER });
        return this.#later(message.remove ? 0 : 1500, () => {
        if (!message.remove && !message.token && !world.settings.home) return this.#send({ type: 'settingsError', about: 'home', error: 'Enter the token from Home Assistant.' });
        world.settings = { ...world.settings, home: message.remove ? null : { url: message.url, ready: true } };
        this.#send({ type: 'settings', settings: world.settings });
      });
      case 'setVoice': return this.#later(60, () => {
        const { voice } = world.settings, { by } = message;
        if (by === 'service') return this.#send({ type: 'settingsError', about: 'voice', error: 'Not available yet.' }); // As the hub says it for a service nobody has tried. The demo has none.
        world.settings = { ...world.settings, voice: { ...voice, by, voice: message.voice ?? voice.voice } };
        this.#send({ type: 'settings', settings: world.settings });
      });
      case 'voiceFile': return this.#voiceFile(message.do);

      case 'setOptions': { const { type, ...options } = message; world.settings = { ...world.settings, ...options }; return this.#send({ type: 'settings', settings: world.settings }); }
      default: return more[message.type]?.(this, message); // phoneInfo, shown and unpair need no answer.
    }
  }
}
