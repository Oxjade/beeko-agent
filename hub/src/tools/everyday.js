// Small tools that mostly pass on to another part: memory, schedule, web, skills and questions.
import { readRule, saveRule } from '../allow.js';
import { sizes } from '../context.js';
import { called } from '../name.js';
import { isServer } from '../schedule.js';
import { plainAddress, wrote } from '../web.js';

const free = () => ({ level: 'free' });
const short = (text, max = 60) => (text.length > max ? `${text.slice(0, max - 3).toWellFormed()}...` : text);
const missing = (what) => ({ ok: false, text: `Nothing was done. ${what}` });
/** Adds the line for the phone, which must not claim something that did not happen. */
const told = (result, worked, failed) => ({ ...result, done: result.ok ? worked : failed });

/** A question whose answer would be a password or a code. "Which discount code?" is none. */
const SECRETS = /pass ?(?:word|code|phrase)s?|(?:security|verification|confirmation|login|sign-in|one[- ]time|sms|access|backup|recovery|2fa|authenticator|\d[- ]digit) codes?|(?<!\p{L})pins?(?!\p{L})|passw(?:o|ö)rt|kennw(?:o|ö)rt|(?:sicherheits|bestätigungs|einmal|anmelde|zugangs|sms-?)codes?|contraseña|mot de passe|code (?:de sécurité|de vérification|reçu)|código de (?:seguridad|verificación|segurança|verificação)|senha|wachtwoord|hasło|codice di (?:sicurezza|verifica)|lösenord|adgangskode|passord|parol|пароль|şifre|密码|パスワード|비밀번호/iu;
const asksSecret = (question) => SECRETS.test(question.normalize('NFC')) || /(?<!\p{L})code(?!\p{L}).{0,60}(?:sent|send|sms|text message|phone|got|received|geschickt|bekommen|handy)/iu.test(question);

/** Always free. Runs here.ask. @type {import('./index.js').ToolBody} */
export const askPerson = {
  name: 'ask_person', verb: 'waiting', changes: false, seconds: 900,
  title: () => 'Asking you a question', rule: free,
  run: async ({ question, options = [] }, here) => {
    const choices = options.map((option) => option.trim()).filter(Boolean).slice(0, 4);
    if (choices.length < 2 && asksSecret(question)) return { ok: false, text: 'Not asked. An answer would come to you, and passwords and codes are for the person alone. For a site, open its page and use hand_over: they type it there. If you meant something else, ask again and give options.' };
    const { answered, text } = await here.ask({ question: short(question.trim(), 300), ...(choices.length > 1 && { options: choices }) });
    return { ok: answered, text: answered ? `The person answered: ${text}` : text, done: answered ? 'Asked you a question' : 'Asked you, without an answer' };
  },
};

const STATES = { ' ': 'todo', '': 'todo', '>': 'doing', x: 'done', '!': 'blocked' };
/** Always free. Sends the plan with here.emit; run.js keeps it on the reply. @type {import('./index.js').ToolBody} */
export const plan = {
  name: 'plan', verb: 'thinking', changes: false, seconds: 1,
  title: () => 'Planning the steps', rule: free,
  run: ({ steps: lines }, here) => {
    if (!lines.length || lines.length > 10) return missing('A plan has 1 to 10 steps.');
    const now = here.clock.now();
    const before = here.run.message?.plan ?? [];
    const steps = lines.map((line) => {
      const [, mark, words] = /^(?:[-*] )?(?:\[ ?([>xX!]?) ?\])? ?(.*)$/.exec(line.replace(/\s+/g, ' ').trim());
      const state = STATES[(mark ?? '').toLowerCase()];
      const text = short(words, 160);
      const old = before.find((step) => step.text === text);
      const ended = state === 'done' || state === 'blocked' ? (old?.state === state ? old.ended : now) : undefined;
      const started = state === 'todo' ? undefined : old?.started ?? (state === 'doing' ? now : undefined);
      return { text, state, ...(started && { started }), ...(ended && { ended }) };
    });
    here.emit({ type: 'plan', steps });
    return { ok: true, text: `Plan saved. ${steps.filter((step) => step.state === 'done').length} of ${steps.length} done.`, done: 'Planned the steps' };
  },
};

const hostOf = (address) => plainAddress(address)?.hostname ?? 'a web page';
/** web.rule. Adds the links to here.run.links. @type {import('./index.js').ToolBody} */
export const readPage = {
  name: 'read_page', verb: 'reading', changes: false, seconds: 30, where: 'web',
  title: ({ url }) => `Reading ${short(hostOf(url))}`,
  rule: ({ url }, here) => here.web.rule(url, here),
  run: async ({ from = 0 }, here) => {
    const { run, web, rule: { found }, signal, store } = here;
    const page = await web.read(found.url, { signal, mayGo: (next) => web.rule(next.href, here).level === 'free', named: (host) => wrote(here.run, host) });
    for (const link of page.links) run.links.add(link);
    const start = Math.max(0, from);
    const end = start + sizes(store.model()).resultChars - 200; // Leaves room for the last line, so that run.js does not cut again.
    const more = end < page.text.length ? `\n[Characters ${start} to ${end} of ${page.text.length}. To read on, call read_page again with from ${end}.]` : '';
    const text = start && start >= page.text.length ? `The page ends at character ${page.text.length}.` : page.text.slice(start, end).toWellFormed() + more;
    // Without a status nothing was read, and the words are the hub's own.
    return { ok: page.ok, text, ...(page.status && { outside: `the web page ${page.url}`, seen: short(hostOf(page.url)) }), ...(page.ok && { pages: [{ url: page.url, asked: found.url.href }] }), done: `${page.ok ? 'Read' : 'Could not read'} ${short(hostOf(page.url))}` };
  },
};

/** Always free. @type {import('./index.js').ToolBody} */
export const readSkill = {
  name: 'read_skill', verb: 'reading', changes: false, seconds: 1, where: 'mind',
  title: ({ name }) => `Reading the skill ${short(name)}`, rule: free,
  run: ({ name }, here) => {
    const read = here.skills.read(name);
    return { ...read, done: `${read.ok ? 'Read' : 'Could not read'} the skill ${short(name)}` };
  },
};

/** Always free. @type {import('./index.js').ToolBody} */
export const recall = {
  name: 'recall', verb: 'searching', changes: false, seconds: 2, where: 'mind',
  title: ({ words }) => (words ? `Looking for "${short(words)}" in memory` : 'Looking through older messages'), rule: free,
  run: ({ words, around }, here) => {
    if (!words && !around) return missing('Give words to search for, or an id in around.');
    const { text, outside, facts } = here.memory.recall({ words, around, asked: here.run.said.at(-1) });
    return { ok: true, text, facts, ...(outside && { outside: 'earlier answers and notes that used outside text', seen: 'older messages' }), done: words ? `Looked for "${short(words)}" in memory` : 'Looked through older messages' };
  },
};

const factWith = (id, here) => here.memory.facts().find((fact) => fact.id === id)?.text;
/** saveRule. Uses here.run.notSaved for "send the same call again". @type {import('./index.js').ToolBody} */
export const remember = {
  name: 'remember', verb: 'writing', changes: true, seconds: 2, where: 'mind',
  title: ({ action }) => (action === 'forget' ? 'Forgetting a fact' : 'Saving a fact'),
  rule: ({ action, text = '', id }, here) => {
    const rule = saveRule('fact', action === 'forget' ? factWith(id, here) ?? '' : text, here);
    if (rule.level !== 'ask') return rule;
    const old = factWith(id, here);
    if (action === 'forget') return old ? { ...rule, card: { ...rule.card, title: 'Forget this?' } } : free(); // Nothing to forget: run() says so.
    return old ? { ...rule, same: `${old}\n${text}`, card: { ...rule.card, detail: `This replaces: ${old}` } } : rule;
  },
  run: (args, here) => {
    const { action, text, kind, when, id } = args;
    if (action === 'forget') return id ? told(here.memory.forget(id), 'Forgot a fact', 'Could not forget a fact') : missing('Give the id of the fact to forget.');
    if (!text) return missing('Give the fact in text.');
    const key = JSON.stringify([text, kind, when, id]);
    const saved = here.memory.save({ file: kind === 'preference' ? 'you' : 'memory', id, text, when, by: 'beeko', again: here.run.notSaved.has(key) });
    if (!saved.ok) here.run.notSaved.add(key);
    return told({ ok: saved.ok, text: saved.text, ...(saved.known && { known: true }) }, 'Saved a fact', 'Did not save a fact');
  },
};

/** What the person can count on when Beeko watches the server it runs on. */
const honest = ({ name, ring }) => `Tell the person: the message comes at once in the app, ${ring?.view('').phone === 'other' ? 'and a phone with ringing turned on rings for it' : 'and no phone rings for it until they turn that on in the app under Connections'}. When ${called(name)} itself is down, nothing can come.`;
/** saveRule, and readRule or web.rule for the target of a watch, unless that is this server. In a scheduled run only list. @type {import('./index.js').ToolBody} */
export const schedule = {
  name: 'schedule', verb: 'writing', changes: true, seconds: 20, where: 'mind',
  title: ({ action, name }) => (action === 'list' ? 'Looking at your schedules' : action === 'remove' ? 'Removing a schedule' : `Setting up ${name ? `"${short(name)}"` : 'a schedule'}`),
  rule: async ({ action, kind = 'reminder', name = '', what = '', target, id, ...time }, here) => {
    if (action === 'list') return free();
    if (action === 'remove') {
      const job = here.schedule.list().find((item) => item.id === id);
      const rule = saveRule('reminder', job ? `${job.name}: ${job.what}` : '', here);
      return rule.level !== 'ask' ? rule : job ? { ...rule, card: { ...rule.card, title: 'Remove this from your schedules?', detail: `When: ${job.words}.` } } : free();
    }
    const itself = kind === 'watch' && isServer(target);
    const save = saveRule(kind, [name, what, itself ? `Whether something is wrong on ${called(here.name)}` : target].filter(Boolean).join('\n'), here);
    if (save.level === 'ask') { // The time stands apart from the words of the AI, so that nothing in them can pass for it.
      const { words, problem } = here.schedule.timeOf({ kind, ...time });
      if (problem) return { level: 'refuse', text: problem };
      save.card.detail = `When: ${words}.`;
    }
    if (kind !== 'watch' || !target || itself || save.level === 'refuse') return save;
    const look = await (/^https?:/i.test(target) ? here.web.rule(target, here) : readRule(target, here));
    if (look.level === 'refuse' || save.level === 'free') return look;
    // One card for both, with the real address or path and what there is to say about it. A saved "Always allow" for reading does not cover it.
    const { warning, detail } = look.card ?? {}, exact = [name, what, look.found.path ?? look.found.url.href].filter(Boolean).join('\n');
    return { ...save, same: `${exact}\n${look.same ?? ''}`, card: { ...save.card, exact, warning, detail: [save.card.detail, detail].filter(Boolean).join(' ') }, found: look.found };
  },
  run: async ({ action, id, ...job }, here) => {
    if (action === 'list') return { ok: true, text: here.schedule.describe(), done: 'Looked at your schedules' };
    if (action === 'remove') {
      if (!id) return missing('Give the id from action list.');
      const name = here.schedule.list().find((item) => item.id === id)?.name;
      const removed = here.schedule.remove(id);
      return told({ ...removed, ...(removed.ok && { did: [[id, { name, gone: true }]] }) }, 'Removed a schedule', 'Could not remove a schedule');
    }
    const watchesServer = job.kind === 'watch' && isServer(job.target);
    if (!job.kind || !(job.what || watchesServer)) return missing('To add one, give kind and what.');
    const { url, path } = here.rule.found ?? {};
    const { ok, text, id: made, first } = here.schedule.add({
      ...job, ...(job.target && { target: url?.href ?? path ?? job.target }), ...((here.run.outside || here.run.roomOutside) && { outside: true }),
    });
    const name = job.name ? `"${short(job.name)}"` : `a ${job.kind}`;
    const wrong = await first, now = wrong ? `\nWrong right now:\n${wrong}` : ' Nothing is wrong now.';
    return told({ ok, text: first ? `${text}${now}` : text, ...(first && { note: honest(here) }), ...(wrong && { outside: 'names of services and containers on this server', quiet: true }), ...(ok && { did: [[made, here.schedule.list().find((item) => item.id === made)]] }) }, `Set up ${name}`, `Could not set up ${name}`);
  },
  /** wanted: the entry as it was then, or { name, gone: true }. */
  check: (id, { name, gone, next }, here) => {
    const job = here.schedule.list().find((item) => item.id === id);
    if (gone) return { ok: !job, text: job ? `"${name}" is still in your schedules` : `"${name}" is no longer in your schedules` };
    if (job) return { ok: true, text: `"${name}" is in your schedules: ${job.words}` };
    const came = next <= here.clock.now(); // A single reminder goes away once it has rung.
    return { ok: came || null, text: `"${name}" ${came ? 'has already come' : 'is not in your schedules any more'}` }; // Somebody took it out in the app.
  },
};

/** Always free. Only in scheduled runs. Gives back report. @type {import('./index.js').ToolBody} */
export const report = {
  name: 'report', verb: 'thinking', changes: false, seconds: 1,
  title: () => 'Finishing', rule: free,
  run: ({ outcome, message = '' }) => (outcome !== 'nothing_new' && !message.trim()
    ? missing('Give the result in message.') : { ok: true, text: 'Reported.', report: { outcome, message: message.trim() }, done: 'Finished' }),
};
