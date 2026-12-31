// Runs the tool calls of one reply (2.6): checks them, asks when needed, runs the tools, and cleans up what they give back.
import { basename, sep } from 'node:path';
import { randomId } from '../../shared/protocol.js';
import { abilities } from './abilities.js';
import { checkArgs, clip, hideSecrets, LIMITS, outside, parseObject, PlainError } from './checks.js';
import { keepPages, priceDoubts } from './browser/sources.js';
import { sizes } from './context.js';
import { writePrivate } from './store.js';
import { describe, isDrawer, noteUse, unwrap } from './tools/drawers.js';

/** @typedef {import('./run.js').Run} Run */
/** @typedef {import('./tools/index.js').Tool} Tool */
/** @typedef {import('./tools/index.js').Result & { note?: string, skip?: boolean }} Result   note: a line for the model, after the fence. skip: the repeat guard does not count it. */

/** After its time limit a tool gets this long to say what happened. */
const GRACE_MS = 3000;
const HONEST = 'This did not happen. If you do not get it done another way, say so in your answer.';
const tooLong = ({ seconds, changes }) => `Stopped after ${seconds} seconds, because it took too long. ${changes ? 'Part of it may have happened. Check the current state before you try again.' : 'It only looked, so nothing has changed. Ask for less at once, or try it again later.'}`;

/** A time limit that stands still while the person is asked. */
export class Limit {
  constructor(clock, ms, done) { Object.assign(this, { clock, left: ms, done }); }
  go() {
    if (this.timer) return;
    this.from = this.clock.now();
    this.timer = this.clock.later(this.done, this.left);
  }
  hold() {
    if (!this.timer) return;
    this.clock.cancel(this.timer);
    this.timer = null;
    this.left -= this.clock.now() - this.from;
  }
}

/** The most characters each of these texts may have, so that all of them fit into the room together. */
function share(lengths, most, room) {
  for (const [index, length] of lengths.toSorted((a, b) => a - b).entries()) {
    const each = Math.floor(room / (lengths.length - index));
    if (length > each) return Math.max(500, Math.min(most, each));
    room -= length;
  }
  return most;
}

/** What the phone shows while a tool works. */
export const titleOf = (tool, args) => { try { return tool.title(args).slice(0, 160); } catch { return tool.name.replaceAll('_', ' '); } };

/** Runs the calls of one reply and adds their results to the log. Returns true when the repeat guard blocked all of them.
 *  @param {Run} run @param {import('./model.js').Reply} reply @param {(calls: { id: string, name: string, args: any }[]) => void} save adds the model's row; a crash can then only leave a call without a result */
export async function runCalls(run, reply, save) {
  const { log, store, clock } = run.parts;
  const known = new Set(log.rows(run.room).flatMap((row) => row.json.calls ?? []).map((call) => call.id));
  const calls = reply.calls.slice(0, LIMITS.callsPerRound).map((call) => check(run, call, known));
  const more = reply.calls.length - calls.length;
  if (more) calls.at(-1).more = `\n${more} more calls were not run: too many calls at once. Make at most ${LIMITS.callsPerRound}.`;
  save(calls.map(({ id, name, given, by }) => ({ id, name, args: given ?? {}, ...(by && { by }) })));
  if (reply.text) run.aside({ id: randomId(6), verb: 'thinking', text: reply.text, state: 'done', at: clock.now(), ended: clock.now() });
  const { resultChars, resultsChars } = sizes(store.model());
  let room = resultsChars, worked = false;
  const keep = (some, results) => log.together(() => {
    const most = share(results.map((result) => result.text.length), resultChars, room);
    some.forEach((call, index) => {
      const { ok, skip } = results[index], times = skip ? 0 : run.slips.add(call.tool ? call.name : '?', ok);
      worked ||= Boolean(ok || skip);
      if (times && times % LIMITS.failsForHelp === 0) call.more = `${call.more ?? ''}\n[Note: ${call.tool ? `${call.name} has failed ${times} times in a row. ${describe(call.tool)}\nRead the errors, then try another way` : `${times} calls in a row named a tool that does not exist. Use only the tools you have`}, or tell the person what you tried and what is missing.]`;
      room -= finish(run, call, results[index], most);
    });
  });
  if (calls.length > 1 && await onlyLook(run, calls)) keep(calls, await Promise.all(calls.map((call) => runOne(run, call))));
  else for (const call of calls) keep([call], [await runOne(run, call)]);
  return run.slips.round(worked) || calls.every((call) => call.blocked);
}

/** Finds the tool and fixes the arguments. problem says why the call cannot run. */
function check(run, { id, name: asked, text }, known) {
  let name = asked.trim().replace(/^(functions|tools)\./i, '').slice(0, 64), whole = text.length > LIMITS.argumentChars ? null : parseObject(text);
  const inside = name.toLowerCase() === 'use_tool' && unwrap(whole);
  if (inside) ({ name, args: whole } = { ...inside, name: inside.name.replace(/^(functions|tools)\./i, '').slice(0, 64) });
  const any = [...run.tools, ...(run.sight ?? []).filter((item) => !run.tools.includes(item))];
  // It called a drawer as if it were a tool, such as mail(). Cheap models do that.
  if (isDrawer(name.toLowerCase()) && !any.some((item) => item.name === name.toLowerCase()) && any.some((item) => item.name === 'open_tools')) [name, whole] = ['open_tools', { what: name.toLowerCase() }];
  const tool = any.find((item) => item.name === name) ?? any.find((item) => item.name === name.toLowerCase());
  const given = whole;
  const { args, problems } = tool && given ? checkArgs(tool.parameters, given) : { args: text, problems: [] };
  const call = { id: /^[\w-]{1,40}$/.test(id) && !known.has(id) ? id : `call_${randomId(9)}`, name: tool?.name ?? (name.replace(/[^\w-]/g, '_') || 'unknown'), tool, given, args, ...((inside || (tool && run.sight && !run.sight.includes(tool))) && run.mode === 'native' && { by: 'use_tool' }) };
  known.add(call.id);
  if (!tool) call.problem = `There is no tool called ${name}. ${run.sight && run.sight !== run.tools ? `Your tools are: ${run.sight.map((item) => item.name).join(', ')}. For more, call open_tools.` : `Your tools are: ${run.tools.map((item) => item.name).join(', ')}.`}`;
  else if (!given) call.problem = `${tool.name} did not run. The arguments must be one complete JSON object. You wrote: ${text.slice(0, 200)}`;
  else if (problems.length) call.problem = `${tool.name} did not run.\n${problems.map((problem) => `- ${problem}`).join('\n')}`;
  if (call.problem && tool && (inside || call.by)) call.problem += `\nHow it is used:\n${describe(tool)}`;
  return call;
}

/** True when these calls change nothing and none of them needs the person, so they can run at the same time. */
async function onlyLook(run, calls) {
  const looks = async ({ tool, args, problem }) => {
    if (problem) return true;
    if (tool.changes || tool.verb === 'waiting') return false;
    try { return ['free', 'refuse'].includes((await tool.rule(args, hereFor(run, tool))).level); } catch { return false; }
  };
  return (await Promise.all(calls.map(looks))).every(Boolean);
}

/** What a tool gets. time: its limit, which stands still while the person is asked. end: what showStep gave. @param {Run} run @param {Tool} tool @returns {import('./tools/index.js').Here} */
function hereFor(run, tool, title, time, end, asks) {
  const { parts } = run;
  let open = false;
  const waiting = (now) => {
    if (now === open) return;
    open = now;
    if (now) asks?.();
    for (const limit of [run.time, time]) if (now) limit?.hold(); else limit?.go();
    end?.waits?.(now);
    run.show(now ? 'waiting' : tool.verb, now ? undefined : title);
    run.onWaiting?.(now);
  };
  const here = {
    ...parts, run, signal: run.stop.signal, waiting, step: end?.step,
    async ask(question) {
      waiting(true);
      try { return await parts.allow.question(question, here); } finally { waiting(false); }
    },
    emit(message) {
      if (message.type === 'status') return run.show(message.verb, message.text);
      run.message.plan = message.steps;
      run.send({ ...message, id: run.message.id });
    },
  };
  return here;
}

/** Runs one call, from the rule to its result. Never throws. @returns {Promise<Result>} */
async function runOne(run, call) {
  const { tool, args } = call;
  const not = (text) => ({ ok: false, text, skip: true });
  if (run.stop.signal.aborted) return not('Not run: the person stopped this.');
  if (run.waiting.length) return not('Not run: the person sent a new message.');
  if (run.guard.blocked(call.name, args)) {
    call.blocked = true;
    return not(`Not run: you made this exact call ${LIMITS.repeatStopAt} times and got the same result each time. Answer with what you have.`);
  }
  if (call.problem) {
    if (tool) missed(run, tool, call.given ?? {});
    return { ok: false, text: call.problem };
  }

  if (run.helper && tool.changes && !tool.looks?.(args)) return { ok: false, text: `Not done. A helper only looks. Write in your result what should be done with ${tool.name}.` };
  const { allow, clock } = run.parts;
  const title = titleOf(tool, args);
  const end = showStep(run, tool, title);
  const late = new AbortController();
  const time = new Limit(clock, tool.seconds * 1000, () => late.abort());
  let started = false;
  const here = hereFor(run, tool, title, time, end, () => { if (!started) run.mark(call.id, 'card'); });
  try {
    const allowed = await Promise.race([allow.check(tool, args, here), run.stopped]);
    if (!allowed.ok) {
      if (allowed.declined) run.declines++;
      end('failed', `${allowed.why}: ${title}`);
      if (allowed.why === 'Did not work') missed(run, tool, args, { step: end.step }); // What the person did not want is no failure.
      return { ok: false, text: allowed.text };
    }
    run.mark(call.id, 'begun');
    started = true;
    if (!['open_tools', 'read_skill'].includes(tool.name)) run.used = true; // These two only show how to do it. "I will open the page." after them is still no answer.
    if (tool.changes) run.changed = true;
    time.go();
    const overdue = new Promise((resolve) => { late.signal.addEventListener('abort', () => clock.later(resolve, GRACE_MS)); });
    const work = tool.run(args, { ...here, rule: allowed.rule, ...(allowed.did && { did: allowed.did }), signal: AbortSignal.any([run.stop.signal, late.signal]) });
    const result = await Promise.race([work, run.stopped, overdue])
      ?? { ok: false, text: tooLong(tool) };
    if (result.report) run.report = result.report;
    run.know(result.facts);
    keepForLater(run, tool, { ...here, rule: allowed.rule }, result);
    for (const file of result.files ?? []) {
      (run.message.files ??= []).push(file);
      run.send({ type: 'file', id: run.message.id, file });
    }
    // What the answer is about, so that the person can open it with a tap. shuts: that one has been answered.
    if (result.opens || result.shuts) { const fresh = result.opens ?? [], away = new Set([result.shuts, ...fresh.map((one) => JSON.stringify(one))]); run.message.opens = [...(run.message.opens ?? []).filter((one) => !away.has(one.mail) && !away.has(JSON.stringify(one))), ...fresh].slice(-4); }
    end(result.ok ? 'done' : result.cut ? 'stopped' : 'failed', result.done || undefined); // Only scrolling has no words of its own.
    if (result.ok) noteUse(run.parts.log, tool.name, clock.now());
    if (result.ok) worked(run, tool, args, result);
    else if (result.known) tell(run, end.step, { later: true, text: 'I knew this already' });
    else missed(run, tool, args, { step: end.step, did: result.did });
    return { ...result, ...(!result.ok && tool.changes && !result.note && !/may have/.test(result.text) && { note: HONEST }) };
  } catch (error) {
    if (run.stop.signal.aborted) {
      end('stopped');
      return not(started ? 'Stopped by the person. It may have partly happened.' : 'Not run: the person stopped this.');
    }
    const isLate = late.signal.aborted && !(error instanceof PlainError); // It ended because of the limit, and its own words for that say nothing.
    if (!isLate && !(error instanceof PlainError)) console.error(`${tool.name} failed:`, error);
    end('failed');
    missed(run, tool, args, { step: end.step });
    if (isLate) return { ok: false, text: tooLong(tool) };
    return { ok: false, text: `${tool.name} failed: ${String(error?.message ?? error).slice(0, 300)}`, ...(tool.changes && { note: HONEST }) };
  } finally {
    time.hold();
  }
}

/** Shows a step while it works. Returns the function that ends it. Its waits(now) is told when the person is asked, because that time is not work. */
function showStep(run, tool, title) {
  const { clock } = run.parts;
  run.show(tool.verb, title);
  if (tool.verb === 'thinking') return () => {}; // The plan is shown by itself.
  const step = { id: randomId(6), verb: tool.verb, text: title, state: 'open', at: clock.now(), where: tool.where ?? 'computer' };
  const send = () => run.send({ type: 'step', id: run.message.id, step });
  (run.message.steps ??= []).push(step);
  send();
  let since = null;
  const waits = (now) => {
    if (!now && since !== null) step.waited = (step.waited ?? 0) + clock.now() - since;
    since = now ? clock.now() : null;
  };
  const end = (state, text = state === 'failed' ? failedSays(title) : title) => {
    waits(false);
    Object.assign(step, { state, text: text.slice(0, 160), ended: clock.now() });
    send();
  };
  return Object.assign(end, { step, waits });
}

/** "The call to Dan did not work", and before every other thing "Did not work". */
export const failedSays = (title) => { const [, who] = /^Calling (.+)$/.exec(title) ?? []; return !who ? `Did not work: ${title}` : /^somebody$/i.test(who) ? 'The call did not work' : `The call to ${who} did not work`; };

/** No key that this server knows goes on to the model or to a phone. */
export const withoutSecrets = (parts, text) => hideSecrets(text, [...parts.store.secrets(), ...abilities.flatMap((one) => one.secrets?.(parts) ?? [])]);
/** Finishes a result and saves it (2.6, step 7): secrets, length, fence, and only then the hub's own lines. Returns its length. @param {Run} run @param {Result} result */
function finish(run, { id, name, tool, args, more = '' }, result, most) {
  const { store, home } = run.parts;
  const { ok, outside: source, seen = source, quiet, image, done, note, skip } = result;
  // The guard sees the text without its fence, which is new each time.
  const repeated = skip ? '' : run.guard.add(name, args, result.text, Boolean(tool?.changes));
  if (ok && tool?.changes) run.guard.changed();
  const whole = withoutSecrets(run.parts, result.text);
  let { text, cut } = clip(whole, most);
  if (source) text = outside(source, text);
  if (cut) {
    const file = `outputs/${randomId(9)}.txt`;
    writePrivate(store.path(file), whole);
    const folder = store.folder.startsWith(home + sep) ? `~${store.folder.slice(home.length).replaceAll('\\', '/')}` : store.folder;
    if (name === 'read_file') run.read.clear(); // The model did not see the whole file, so write_file must not replace it.
    text += `\nThe full text is saved. To read more, call read_file with path ${folder}/${file} and from_line.`;
  }
  if (note) text += `\n${note}`;
  text += repeated + more;
  const marked = Boolean(source && !quiet);
  if (marked) run.outside = run.roomOutside = true;
  if (marked && seen) run.seen.add(seen);
  run.row('result', { callId: id, name, text, ...(image && { image }), ...(ok && done && { done }), ...(marked && seen && { seen: [seen] }), ...(result.pages && { pages: keepPages(run, result.pages, whole) }), ...(result.drawers && { drawers: result.drawers }) }, marked);
  run.mark(id);
  return text.length;
}

// ---- What did not work ----

/** The name of what a call changes, so that a second try at the same thing is known. Empty when nobody can tell. */
function nameIn(tool, { path, device, command, what, action, name, id }) {
  const about = tool.about?.(arguments[1]) ?? { write_file: path && basename(String(path)), send_file: path && basename(String(path)), home_set: device, run_command: command, open_item: what, schedule: action !== 'list' && `${action} ${name ?? id ?? what ?? ''}`, remember: 'a fact' }[tool.name];
  return about ? String(about).toLowerCase() : '';
}
/** The heater is also climate.heater. For everything else the name must be the same. */
function isSame(tool, one, other) {
  if (tool !== 'home_set') return one === other;
  const [some, more] = [one, other].map((name) => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)).sort((a, b) => a.length - b.length);
  return some.length > 0 && some.every((word) => more.includes(word));
}
/** Notes a change that did not happen, or a file that was not sent. It stands in the check until a later try works, whatever the answer says.
 *  @param {Run} run @param {Tool} tool @param {any} args @param {{ step?: import('../../shared/protocol.js').Step, did?: any[] }} [how] step: how the phone sees it. did: it left something, and lookBack sees for itself how that is */
function missed(run, tool, args, { step, did } = {}) {
  const name = nameIn(tool, args);
  if (!name) return;
  let note = run.missed.find((item) => item.tool === tool.name && isSame(tool.name, item.name, name));
  if (!note) run.missed.push(note = { tool: tool.name, steps: [] });
  if (step) note.steps.push(step);
  Object.assign(note, { name, title: titleOf(tool, args), did: did?.map(([thing]) => thing) ?? [] });
}
/** A later try worked, by the same tool or by a command that left the same file. */
function worked(run, tool, args, { did = [] }) {
  const things = did.map(([thing]) => String(thing));
  const names = [nameIn(tool, args), ...(tool.name === 'home_set' ? things : [])], files = things.map((thing) => basename(thing).toLowerCase());
  settle(run, (note) => (note.tool === tool.name && names.some((name) => name && isSame(tool.name, note.name, name))) || (note.tool === 'write_file' && files.includes(note.name)));
}
/** These notes are put right. The phone says then that only the first try did not work. */
function settle(run, isRight) {
  const right = run.missed.filter(isRight);
  run.missed = run.missed.filter((note) => !right.includes(note));
  for (const { steps, title } of right) for (const step of steps) tell(run, step, { later: true, text: `The first try did not work: ${title}`.slice(0, 160) });
}
function tell(run, step, news) {
  Object.assign(step, news);
  run.send({ type: 'step', id: run.message.id, step });
}

// ---- Looking again, before the run says done ----

/** Notes what a call changed. The latest result about a thing counts. @param {Run} run @param {Result} result */
function keepForLater(run, tool, here, { did, loose }) {
  if (loose) for (const item of run.did.values()) item.wanted = { ...item.wanted, loose };
  for (const [about, wanted] of did || []) {
    // What was in a folder went away with it.
    for (const other of run.did.keys()) if (other === about || (wanted.gone && other.startsWith(about + sep))) run.did.delete(other);
    run.did.set(about, { tool, here, wanted });
  }
}

/** Looks at everything this run changed, all at the same time, and names what did not work. What is not as it should be comes first.
 *  @param {Run} run @returns {Promise<{ ok: boolean|null, text: string, failed?: boolean, tell?: boolean }[]>} failed: it was tried and did not work, so nobody has to guess. tell: the model reads it in the check although all is well, because it often says more than that */
export async function lookBack(run) {
  const limit = new AbortController();
  const timer = run.parts.clock.later(() => limit.abort(), LIMITS.lookMs);
  const unknown = { ok: null, text: 'I could not look at one of the things I did' };
  const overdue = new Promise((resolve) => { limit.signal.addEventListener('abort', () => resolve(unknown)); });
  const signal = AbortSignal.any([run.stop.signal, limit.signal]);
  const looks = [...run.did].map(async ([about, { tool, here, wanted }]) => {
    try {
      const look = await Promise.race([tool.check(about, wanted, { ...here, signal }), overdue]);
      if (look.ok) { // It only looked as if it had not worked. It was slow.
        const last = run.missed.find((note) => note.did.includes(about))?.steps.pop();
        if (last) tell(run, last, { state: 'done', text: look.text });
        settle(run, (note) => note.did.includes(about));
      }
      return look;
    } catch { return unknown; }
  });
  try {
    const groups = Map.groupBy(await Promise.race([Promise.all(looks), run.stopped]), ({ ok, text, many }) => `${ok} ${many?.isFile} ${many?.says ?? text}`);
    const lines = [...groups.values()].flatMap((group) => {
      const [{ ok, text, many, failed, tell: always }] = group;
      if (!many || group.length < 4) return many ? group : { ok, text, failed, always };
      return { ok, text: `${group.length} ${many.isFile ? 'files' : 'folders'} ${many.says}` };
    });
    for (const { title, did } of run.missed) if (!did.length) lines.unshift({ ok: null, failed: true, text: `${title.slice(0, 140)} did not work` });
    for (const text of priceDoubts(run)) lines.push({ ok: null, text });
    const order = [false, null, true];
    return lines.map(({ ok, text, failed, always }) => ({ ok, text: text.replace(/\s+/g, ' ').slice(0, 160), ...(failed && { failed }), ...(always && { tell: true }) })).sort((a, b) => order.indexOf(a.ok) - order.indexOf(b.ok));
  } finally { run.parts.clock.cancel(timer); }
}
