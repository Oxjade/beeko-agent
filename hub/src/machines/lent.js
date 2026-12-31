// Eleven tools of this server can also work on another machine, two of them with the programs on its screen. They get one more input, "machine", as soon as there is one. What happens there is decided there: see arm.js.
// Whatever a machine answers may be a lie, because it may have been taken over. So its texts only ever reach the AI inside a fence, and only the fields that are known here count.
import { createHash } from 'node:crypto';
import { mkdir, open, realpath, rm, stat } from 'node:fs/promises';
import { randomId } from '../../../shared/protocol.js';
import { lastsOf, readYes } from '../../../shared/yes.js';
import { holds, keyOf } from '../allow.js';
import { PlainError } from '../checks.js';
import { whenText } from '../health.js';
import { called } from '../name.js';
import { isPicture } from '../screen/view.js';
import { ending, offer, plain } from '../tools/files.js';
import { farServices } from './far.js';
import { labelOf, LENT, nameOf, SCREEN } from './joined.js';
import { Broken, Offline } from './machines.js';
import { called as meant } from './service.js';

const PART = 96 * 1024, AT_ONCE = 4, LARGEST = 50 * 1024 ** 2, LOOK_LIMIT = 4 * 1024 ** 2, YES_MS = 11 * 60_000;
/** Beside the time that a tool has there: for the way, for a stop, and for bringing a file over. */
const WAY_SECONDS = 25, FILE_SECONDS = 180;
/** So long a machine may take to say what it thinks of a step on its screen, because it looks at the window first. */
const WINDOW_MS = 45_000;
/** What the sign on a card may be. */
const ABOUTS = ['file', 'command', 'web', 'screen', 'connection'];
const LASTING = ['command', 'app', 'folder', 'file'];

const line = (text, most) => plain(String(text ?? '').replace(/\s+/g, ' ')).trim().slice(0, most);
/** What a call is about, in a few words of this server. */
const thing = ({ command, path, what, goal, service }) => { const text = (service && `a request to ${service}`) ?? command ?? path ?? what ?? goal ?? 'it'; return text.length <= 60 && !text.includes('\n') ? text : command ? 'the command' : text.split(/[\\/]/).at(-1).slice(0, 60); };
/** What the step says when a line broke. It names what was cut also when that is long, because nothing else on the phone does. */
const cutOff = (text, { command, path, what, goal }) => { const which = line(command ?? path ?? what ?? goal, Infinity); return which ? `${text} Cut off: ${which.length > 80 ? `${which.slice(0, 80).trimEnd()}...` : which}` : text; };

/** @param {import('../tools/index.js').Tool} tool @param {import('../server.js').Parts} parts @returns {import('../tools/index.js').Tool} */
export function lend(tool, parts) {
  const { machines } = parts;
  if (!LENT.includes(tool.name) || !machines) return tool;
  if (tool.name === 'service') return farther(tool, parts);
  const there = machines.with(tool.name), own = called(parts.name);
  /** With more than one machine every card says where it happens, also when that is this server. A card about a screen names it in its title. */
  const ownRule = async (args, here) => { const rule = await tool.rule(args, here), { card } = rule; return card && !card.machine && card.about !== 'screen' ? { ...rule, card: { ...card, machine: line(own, 60) } } : rule; };
  if (!there.length) return machines.all().length ? { ...tool, rule: ownRule } : tool;
  // A rented server only sees the line of the data centre. Then the question is for the machine that measures the one at home.
  const home = tool.name === 'check_internet' && parts.line?.where?.place === 'rented' ? there.find(({ speed }) => speed !== undefined) : undefined;
  const works = tool.works?.(parts) ?? true, names = [...(home ? [nameOf(home)] : []), ...(works ? [own] : []), ...there.filter((one) => one !== home).map(nameOf)], looking = there.filter(({ may }) => may === 'look').map(nameOf);
  const without = ({ machine, ...args }) => args;
  /** Which other machine, or null for this server. Looked up again each time, because it may be gone or have another name since the run began. */
  const other = ({ machine = names[0] }) => {
    if (works && machine === own) return null;
    const one = machines.find(there.find((entry) => nameOf(entry) === machine)?.id);
    if (!one?.use) throw new PlainError(`${machine} is no longer a machine that Beeko may use.`);
    return one;
  };
  /** Small models forget the field and then try the same thing here again and again. */
  const hint = ({ machine }, text) => (machine === undefined && /exist|no such|not find|not there/i.test(text) ? ` This was on ${own}. For another machine add the field machine: ${there.map(nameOf).join(' or ')}.` : '');
  const on = (args) => { try { const one = other(args); return one && nameOf(one); } catch { return args.machine; } };
  const slow = ['send_file', 'take_screenshot'].includes(tool.name) ? FILE_SECONDS : 0;
  return {
    ...tool, works: undefined, seconds: tool.seconds + WAY_SECONDS + slow,
    parameters: { ...tool.parameters, properties: { ...tool.parameters.properties, machine: { type: 'string', description: `Which machine. Default: ${names[0]}.${home ? ` It measures the line at home. ${own} stands in a data centre and cannot.` : ''}${tool.changes && looking.length ? ` Beeko only looks on ${looking.join(', ')}.` : ''}`, enum: names } } },
    title: (args) => { const name = on(args); return `${tool.title(without(args))}${name ? ` on ${name}` : ''}`; },
    async rule(args, here) {
      const one = other(args);
      if (!one) try { const rule = await ownRule(without(args), here); return rule.level === 'refuse' && rule.text ? { ...rule, text: rule.text + hint(args, rule.text) } : rule; } catch (error) { if (error instanceof PlainError) error.message += hint(args, error.message); throw error; }
      return one.ssh ? machines.ssh.rule(one, nameOf(one), args) : ruleThere(tool, one, without(args), here);
    },
    async run(args, here) {
      const one = other(args);
      if (!one) { const result = await tool.run(without(args), here); return result.ok || result.outside ? result : { ...result, text: result.text + hint(args, result.text) }; }
      return one.ssh ? sshThere(one, args, here) : runThere(tool, one, without(args), here);
    },
    // A tool that changes nothing has no check, and then there is none here either.
    ...(tool.check && { check: (about, wanted, here) => (wanted?.machine ? lookThere(wanted, here) : tool.check(about, wanted, here)) }),
  };
}

/** A service in the home may be reached by another machine. Its name says which one, so the AI never has to know. */
function farther(tool, parts) {
  if (!farServices(parts).length) return tool;
  /** That machine, or null when this server reaches it itself. Looked up again each time. */
  const where = ({ service }) => (meant(parts.services.all(), service) ? null : meant(farServices(parts), service)?.machine ?? null);
  return {
    ...tool, works: undefined, seconds: tool.seconds + WAY_SECONDS,
    title: (args) => { const one = where(args); return `${tool.title(args)}${one ? ` on ${nameOf(one)}` : ''}`; },
    rule(args, here) { const one = where(args); return one ? ruleThere(tool, one, args, here) : tool.rule(args, here); },
    run(args, here) { const one = where(args); return one ? runThere(tool, one, args, here) : tool.run(args, here); },
    check: (about, wanted, here) => (wanted?.machine ? lookThere(wanted, here) : tool.check(about, wanted, here)),
  };
}

const fromThere = (name) => ({ outside: `the machine ${name}`, seen: `text on ${name}` });
/** What stands in a window there can be from anybody, such as a mail, so it is not what the machine says itself. */
const inWindow = (name) => ({ outside: `a window on the machine ${name}`, seen: `a window on ${name}` });

/** What a machine gets to know about this run: only what its rules need. What it said itself is nothing strange to it. */
function about(here, name) {
  const { run, store } = here, { local, baseUrl, images } = here.settings(), { context } = store.model(), { zone } = store.options();
  const strange = Boolean(run.outside) && ![...run.seen ?? [], ...run.seenBefore ?? []].every((seen) => seen === fromThere(name).seen);
  const besides = [...run.seen ?? [], ...run.seenBefore ?? []].some((seen) => ![fromThere(name).seen, inWindow(name).seen].includes(seen)) || (run.came ?? []).length > 0;
  return { run: { id: run.id, outside: strange, strange: besides, room: run.room, ...(run.helper && { helper: true }) }, goes: { local, baseUrl, images, context, zone }, now: here.clock.now() };
}

/** Asks the machine what it says to this call. Free with found.offline or found.refused means that nothing happens at all: run() only gives the reason. For everything that needs a yes it wrote the text that the phone signs. @returns {Promise<import('../allow.js').Rule>} */
async function ruleThere(tool, one, args, here) {
  const { machines, store, clock } = here, name = nameOf(one), kept = {}, question = { step: 'rule', tool: tool.name, args, ...about(here, name) };
  let said;
  const ms = SCREEN.includes(tool.name) ? WINDOW_MS : undefined;
  if (ms) machines.looksAt(one.id, here.run);
  try {
    const isTakenBack = () => said.level === 'saved' && !store.allowed().some(({ key }) => key === keyOf(lastingOf(said, one, name) ?? { kind: '', values: [] }));
    said = await machines.ask(one.id, question, { signal: here.signal, ms });
    if (isTakenBack()) { // In Settings, so it does not count there any more either.
      await machines.ask(one.id, { step: 'unsave', key: String(said.always?.key) }, { signal: here.signal });
      said = await machines.ask(one.id, question, { signal: here.signal });
      if (isTakenBack()) said = {};
    }
    // Something came in by itself after that yes, and the person did not ask for this. Then a yes for good does not count there either, as on this server. In the run of a standing order none does.
    const lasting = said.level === 'saved' && lastingOf(said, one, name);
    if (lasting && (here.orders?.holds(here.run) || !holds(store.allowed().find(({ key }) => key === keyOf(lasting)), lasting, here.run, said.looks === true).counts)) said = await machines.ask(one.id, { ...question, run: { ...question.run, outside: true } }, { signal: here.signal });
  } catch (error) { if (error instanceof Offline || error instanceof Broken) return { level: 'free', found: { offline: true } }; throw error; }
  const refuse = (text) => ({ level: 'free', found: { refused: String(text ?? '').slice(0, 600) || 'Not allowed.' } });
  if (said.error || said.level === 'refuse') return refuse(said.error ?? said.text);
  if (said.level === 'free') return { level: 'free', found: {} };
  const words = args.why ?? args.goal ?? remark(tool.name, said.about, here.settings()), always = lastingOf(said, one, name), card = { about: ABOUTS.includes(said.about) ? said.about : 'command', title: tool.title(args), machine: labelOf(one), ...(words && { said: words }) };
  if (said.level === 'saved' && always) return { level: 'ask', same: JSON.stringify(args), card, always, found: { looks: said.looks === true } };
  const yes = readYes(said.text), left = (yes?.until ?? 0) - clock.now(), by = said.by === 'tap' ? 'tap' : 'finger';
  if (said.level !== 'signed' || !yes || yes.hub !== store.id() || yes.machine !== labelOf(one) || yes.tool !== tool.name || left < 0 || left > YES_MS) return { level: 'refuse', text: `${name} answered something that Beeko does not understand. Nothing was done there. The Beeko on it may be older or newer than the one on this server.` };
  const lasts = Boolean(always && lastsOf(said.text, said.lasting));
  const strict = SCREEN.includes(tool.name); // One yes there is good for ten minutes of clicking, and that is no single thing.
  return {
    level: 'signed', found: kept, sign: { id: yes.id, text: said.text, by, ...(lasts && { always: said.lasting }) },
    card: { ...card, title: yes.title, ...(yes.exact && { exact: yes.exact }), ...(said.warning && { warning: line(said.warning, 2000) }), ...(tool.name === 'service' && said.detail && { detail: line(said.detail, 600) }), ...(isPicture(said.picture) && { picture: said.picture }) }, ...(lasts && { always }),
    fit: (shown, phone) => machines.trust.fit(machines.find(one.id) ?? one, phone, shown, strict),
    prove(phone, proof, choice) {
      const always = choice === 'always', error = machines.trust.approves(machines.find(one.id) ?? one, phone, { text: always ? said.lasting : said.text, by, strict: strict || always }, proof);
      if (!error) kept.yes = { id: String(said.id), always, proof };
      return error;
    },
  };
}
/** What else there is to say about a card for a file or a screen there, in the words of this server. */
const remark = (tool, about, { local, baseUrl }) => (tool === 'send_file' ? 'It goes only to your phone.' : tool === 'open_item' ? (about === 'web' ? 'It opens in your own browser there, where you are signed in.' : 'It opens on the screen there.')
  : ['read_file', 'find_files'].includes(tool) ? (local ? 'What I read stays on your own network.' : `What I read goes to ${new URL(baseUrl).host} to answer you.`) : undefined);
/** An entry of "Always allow" for this machine only. Its own list holds the same, and only what stands on both counts. */
function lastingOf({ always }, one, name) {
  if (!always || !LASTING.includes(always.kind) || typeof always.key !== 'string' || always.key.length > 100) return undefined;
  return { kind: always.kind, values: [one.id, always.key], label: `${line(always.label, 240)} on ${name}`, button: line(always.button, 40) || 'Always allow', from: fromThere(name).seen, name: line(always.name, 80) || undefined, command: line(always.command, 300) };
}

/** @returns {Promise<import('../tools/index.js').Result>} */
async function runThere(tool, one, args, here) {
  const { machines, rule: { found = {} }, run } = here, name = nameOf(one), onScreen = SCREEN.includes(tool.name), told = onScreen ? inWindow(name) : fromThere(name);
  const offline = `${name} is offline. Nothing was done there.`;
  // For somebody who asks about the internet at home this is no missing answer, but most of it.
  const away = () => ({ ok: false, text: tool.name === 'check_internet' && !machines.isHere(one.id) ? `${offline} The last word from it: ${whenText(machines.find(one.id)?.seen ?? one.seen, here.clock.now(), here.store.options().zone || 'UTC')}. Either the line at home is down since then, or ${name} itself is off. Nobody can tell from here which one it is.` : offline, done: offline });
  if (found.offline) return away();
  if (found.refused) return { ok: false, text: found.refused, ...told };
  let value;
  try {
    value = await machines.ask(one.id, { step: 'run', tool: tool.name, args, ...about(here, name), ...(found.yes && { yes: found.yes }) }, { signal: here.signal, ms: (tool.seconds + 5) * 1000 });
  } catch (error) {
    if (error instanceof Offline) return away();
    if (error instanceof Broken) {
      const what = `${thing(args)} on ${name}`, text = tool.changes ? `The line to ${name} broke. Part of it may have happened.` : `The line to ${name} broke before the answer was here. Nothing was changed there.`;
      return { ok: false, text, done: text, ...(tool.changes && { cut: true, done: cutOff(text, args), did: [[what, { machine: one.id, what }]] }) }; // Nobody can look at it again, and the check of the answer says so.
    }
    throw error;
  }
  if (value.error) return { ok: false, text: String(value.error).slice(0, 600), ...told };
  const what = onScreen ? `what I changed on the screen of ${name}` : `${thing(args)} on ${name}`, did = (Array.isArray(value.did) ? value.did : []).slice(0, 20);
  if (value.loose === true) for (const item of run.did?.values() ?? []) if (item.wanted.machine === one.id) item.wanted.loose = true; // What it did there says nothing about the files here.
  const result = {
    ok: value.ok === true, text: typeof value.text === 'string' ? value.text.slice(0, 200_000) : 'No answer.', done: line(value.done || tool.title(args), 120).concat(` on ${name}`), ...told,
    ...(value.known === true && { known: true }), ...(did.length && { did: did.map(({ id, gone, about: which }, at) => [onScreen ? `${what}, ${line(which, 200)}` : tool.name === 'service' ? `${line(which, 80)} at ${args.service}` : did.length > 1 ? `${what}, ${at + 1}` : what, { machine: one.id, did: String(id), what: tool.name === 'service' ? `${line(which, 80)} at ${args.service}` : what, isCommand: tool.name === 'run_command', isService: tool.name === 'service', gone: gone === true }]) }),
    ...(value.ok !== true && tool.name === 'run_command' && value.note && { note: `The command ended with an error on ${name}. Part of it may have happened. Check before you repeat it.` }),
    ...(value.ok === true && tool.name === 'service' && args.method && args.method !== 'GET' && { note: 'This is only the answer. Look whether it really happened before you say so.' }),
  };
  for (const file of (Array.isArray(value.files) ? value.files : []).slice(0, 5)) {
    const path = await bring(one, file, here).catch((error) => { if (!(error instanceof PlainError)) throw error; return error; });
    if (path instanceof Error) return { ...result, ok: false, text: `The file could not be brought over from ${name}. ${path.message}`, done: `Could not bring the file over from ${name}` };
    const info = await stat(path);
    (result.files ??= []).push(offer(here.log, path, info));
    if (file.image === true && ['jpg', 'jpeg', 'png'].includes(ending(path)) && info.size <= LOOK_LIMIT) result.image = path;
  }
  return result;
}

/** Brings a file over in pieces and checks its sum, so that the phone never gets half of one. @returns {Promise<string>} where it lies now, in outputs/ */
async function bring(one, { id, name, size, sum }, { machines, store, signal }) {
  if (!Number.isInteger(size) || size < 0 || size > LARGEST) throw new PlainError('It is larger than 50 MB.');
  // Its name comes from there, so only the last part counts, and nothing that means something to a system.
  const own = line(name, 200).replace(/[\\/:*?"<>|]/g, '-').replace(/^[.\s-]+/, '').slice(-100) || 'file', outputs = store.path('outputs');
  await mkdir(outputs, { recursive: true, mode: 0o700 });
  const folder = `${await realpath(outputs)}/${randomId(6)}`, path = `${folder}/${own}`;
  await mkdir(folder, { mode: 0o700 });
  const file = await open(path, 'wx', 0o600), hash = createHash('sha256');
  try {
    for (let from = 0; from < size;) {
      const starts = Array.from({ length: AT_ONCE }, (_, at) => from + at * PART).filter((start) => start < size);
      const parts = await Promise.all(starts.map((start) => machines.ask(one.id, { step: 'file', file: String(id), from: start }, { signal })));
      for (const [at, { data, error }] of parts.entries()) {
        if (typeof data !== 'string') throw new PlainError(error ? 'It was moved or changed there.' : 'Not all of it came.');
        const bytes = Buffer.from(data, 'base64url');
        if (bytes.length !== Math.min(PART, size - starts[at])) throw new PlainError('Not all of it came.');
        await file.write(bytes); hash.update(bytes);
        from += bytes.length;
      }
    }
    if (hash.digest('hex') !== sum) throw new PlainError('It changed on the way.');
    await file.close();
    return path;
  } catch (error) {
    await file.close().catch(() => {});
    await rm(folder, { recursive: true, force: true });
    if (error instanceof Offline || error instanceof Broken) throw new PlainError('The line broke in the middle. Nothing was changed there.');
    throw error;
  }
}

/** Looks again at what was done there, by the number that the machine gave it. Its answer is only right or wrong, and the words are from here. */
async function lookThere({ machine, did, what, isCommand, isService, gone, loose }, { machines, signal }) {
  if (!did) return { ok: null, text: `I could not look at ${what} again` };
  const { ok, failed } = await machines.ask(machine, { step: 'check', did, loose: loose === true }, { signal }).catch(() => ({}));
  if (ok === true) return { ok, text: isCommand ? `${what} ended as it should` : isService ? `${what} is how you wanted it` : gone ? `${what} is gone, as it should be` : `${what} is as I left it` };
  if (ok === false || failed === true) return { ok: ok === false ? false : null, text: isCommand ? `${what} did not end as it should` : isService ? `${what} is not how you wanted it` : `${what} is not as I left it`, ...(failed === true && { failed: true }) };
  return { ok: null, text: `I could not see how ${what} is now` };
}

async function sshThere(one, args, here) {
  const name = nameOf(one), what = `${thing(args)} on ${name}`, { command, looks } = here.rule.found, { offline = false, trouble = '', ...result } = await here.machines.ssh.run(one, name, command, here.signal);
  here.machines.reached(one.id, !offline, trouble);
  return {
    done: `${result.ok ? 'Ran' : 'Could not finish'} ${what}`, ...result, ...(result.cut && { done: cutOff(result.done, args) }), ...fromThere(name),
    ...(!looks && { did: [[what, { machine: one.id, what, isCommand: true }]] }),
  };
}
