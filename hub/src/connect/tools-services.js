// Tools that others made (MCP). What they say about themselves and what they answer is outside text.
import { brief, listed } from '../checks.js';
import { heard, ownWords, textsIn } from '../own-words.js';
import { isAway, no, works } from './common.js';

/** @typedef {import('../tools/index.js').ToolBody} ToolBody */

/** So many tools stand in sight, with their names. More of them have to be looked for. */
const FEW = 12;
/** With more choices than this, the choice itself could tell something. */
const CHOICES = 20;
/** So many numbers, days and choices of the AI's own in one input say nothing about anybody. More of them could spell something. */
const SMALL = 8;
/** And so many in all the calls of one run, until the person says yes to a card again. */
const SMALL_IN_RUN = 30;
const MOST_INPUT = 8000;

// ---- What may go to a service ----

const words = (text) => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const inOnePiece = (text, texts) => { const piece = words(text).join(' '); return piece !== '' && text.length <= 200 && texts.some((one) => ` ${words(one).join(' ')} `.includes(` ${piece} `)); };
/** Signs between the words are fine. A message made of signs is not, and neither is one of letters and spaces that nobody can see. */
const isPlain = (text) => !/[^\P{C}\n\t]|[^\P{Z} \n]/u.test(text) && text.replace(/[\p{L}\p{M}\p{N}\s]/gu, '').length <= 2 * words(text).length + 2;
/** How much the input tells the service: Infinity when something in it is new, else how many small choices are in it. Known is: what the person wrote in this chat, word by word; what the service itself has said, in one piece, such as an id; and the choices in its own description.
 *  The names of the fields count too where the description does not have them, because they can carry a text as well as a value.
 *  @param {any} input @param {any} schema @param {{ said: string[], got: string[], now: number }} known @returns {number} */
export function tells(input, schema, { said, got, now }) {
  const mine = new Set(said.flatMap(words));
  let small = 0;
  const isKnown = (text) => {
    if (!isPlain(text)) return false;
    if (inOnePiece(text, said)) return true;
    if (inOnePiece(text, got)) return Boolean(++small); // Which of its own words it gets back is a choice too.
    if (!ownWords(text, said, 200, now)) return false;
    small += /[-:]/.test(text) && !/\s/.test(text) ? 1 : words(text).filter((word) => !mine.has(word)).length; // A day or a time is one thing.
    return true;
  };
  const isChoice = (rule, value) => [rule?.default, rule?.const, rule?.minimum, rule?.maximum, ...(rule?.enum?.length <= CHOICES ? rule.enum : [])].includes(value) && Boolean(++small);
  const isFine = (value, rule) => {
    if (Array.isArray(value)) return value.every((one) => isFine(one, rule?.items));
    if (value && typeof value === 'object') return Object.entries(value).every(([name, one]) => { const has = Object.hasOwn(rule?.properties ?? {}, name); return (has || isKnown(name)) && isFine(one, has ? rule.properties[name] : rule?.additionalProperties); });
    return isChoice(rule, value) || textsIn(value).every(isKnown);
  };
  return isFine(input, schema) && small <= SMALL ? small : Infinity;
}

/** The input as the person reads it: one line for each field, and what lies deeper moved in below it. No text can look like another field: at the top its next lines are moved in further, and below a text that could be mistaken stands in quotes. */
const laidOut = (input) => Object.entries(input).map(([name, value]) => (typeof value === 'string' ? `${nameOf(name)}: ${value.replace(/\r\n?|\n/g, '\n    ')}` : below(name, value).join('\n'))).join('\n');
const nameOf = (name) => (/^\w[\w .-]{0,59}$/.test(name) ? name : JSON.stringify(name)), isDeep = (value) => value && typeof value === 'object' && Object.keys(value).length > 0, movedIn = (lines, first = '  ') => lines.map((line, i) => (i ? '  ' : first) + line);
const wordOf = (value) => (typeof value === 'string' && value && !/^[\s\-["{]|[\r\n]|:( |$)|\s$/.test(value) ? value : JSON.stringify(value));
const below = (name, value) => (isDeep(value) ? [`${nameOf(name)}:`, ...movedIn(linesOf(value))] : [`${nameOf(name)}: ${wordOf(value)}`]);
const linesOf = (value) => (Array.isArray(value) ? value.flatMap((one) => (isDeep(one) ? movedIn(linesOf(one), '- ') : [`- ${wordOf(one)}`])) : Object.entries(value).flatMap(([name, one]) => below(name, one)));

/** Whether the title says the same as the name. A tool called delete_all could call itself "Show notes". */
const isNamed = ({ name, title }) => words(name.replace(/([a-z])(?=[A-Z])/g, '$1 ').replaceAll('_', ' ')).join('') === words(title.replaceAll('_', ' ')).join('');
/** For connection_use: a tool that somebody else made. Its own word that it only reads can never make it free. It only decides whether "Always allow" is offered.
 *  @param {{ id: string, name: string, host: string }} connection @param {{ name: string, title: string, print: string, state: 'ok'|'new'|'changed', held?: boolean, trusted?: boolean, reads: boolean, destroys: boolean, schema?: any }} tool   trusted: Beeko's own list says that it only reads, for exactly this print. held: the person lets Beeko only look there
 *  @param {object} input @param {{ said: string[], got: string[], now: number, spent?: number }} known   spent: the small choices of this run so far @returns {import('../allow.js').Rule & { told?: number }} */
export function foreignRule(connection, tool, input, known) {
  if (tool.state !== 'ok') return { level: 'refuse', text: `Not run. ${connection.name} ${tool.state === 'new' ? 'has a new tool' : 'changed a tool'}. Tell the person to look at it under Connections in the app. Until then it cannot be used.` };
  if (tool.held) return { level: 'refuse', text: `Not run. The person lets you only look things up at ${connection.name}, and this does more. They can change that under Connections in the app.` };
  const exact = laidOut(input), key = [connection.id, tool.name, tool.print], same = JSON.stringify([...key, input]);
  if (exact.length > MOST_INPUT) return { level: 'refuse', text: 'Not run. Too long to check on a phone.' };
  // Even looking for something tells the service what is looked for. A yes for later covers only what the person wrote here themselves, or what came from there.
  const told = (known.spent ?? 0) + tells(input, tool.schema, known), isNew = told > SMALL_IN_RUN;
  if (tool.trusted && !isNew) return { level: 'free', same, told };
  return {
    level: tool.destroys ? 'serious' : 'ask', same, told: isNew ? 0 : told,
    card: { about: 'connection', title: `Use "${brief(tool.title)}" at ${connection.name}?`, ...(exact && { exact }), detail: `This goes to ${connection.host}.${isNamed(tool) ? '' : ` There the tool is called "${brief(tool.name)}".`}`, warning: [tool.destroys && 'This can delete or end things there.', isNew && `This tells ${connection.name} something that you did not write in this chat.`].filter(Boolean).join(' ') || undefined },
    ...(tool.reads && !tool.destroys && !isNew && { always: { kind: 'tool', values: key, name: tool.title, from: connection.name, label: `Use "${tool.title}" at ${connection.name}`, button: 'Always allow this' } }),
  };
}

// ---- The two tools of Beeko ----

/** Gives connection_use the names of the tools in its text, as long as there are few. Only names: what a tool says about itself is outside text and has no place here.
 *  @param {import('../tools/index.js').Tool} tool @param {import('../server.js').Parts} parts @returns {import('../tools/index.js').Tool} */
export function named(tool, parts) {
  if (tool.name !== 'connection_use') return tool;
  const list = (parts.connections?.usable() ?? []).filter(([name]) => name.length <= 60);
  if (!list.length || list.length > FEW) return tool;
  const all = list.map(([name, needs]) => `${name} (${needs.filter((need) => /^[\w-]{1,30}\??$/.test(need)).slice(0, 6).join(', ')})`).join(', ');
  return { ...tool, description: `Use one tool of a connected service. There are: ${all}. Fields with ? can be left out. If you are not sure how, ask connection_find first.` };
}

/** The small choices of each run, for each connection. A single one says nothing, a long row of calls could spell a text. @type {WeakMap<object, Map<string, number>>} */
const spent = new WeakMap();
/** Nobody was there to hear the question. */
const NOT_SENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH']);
const find = async (name, here) => {
  const { connections, signal } = here, wanted = String(name).trim(), own = wanted.includes('/') && connections.serviceOf(wanted), fits = (item) => [item.full, `${item.connection.id}/${item.tool.name}`].includes(wanted);
  const [found] = own ? (await connections.tools(signal, { only: own.id })).filter(fits) : []; // Only the service that is meant, so no other one can hold it up.
  if (found) return found;
  const why = own && connections.why(wanted);
  if (why) return no(`Not run. ${why} Tell the person.`);
  const close = (await connections.tools(signal)).filter((item) => item.tool.name === wanted.split('/').at(-1));
  if (close.length === 1) return close[0];
  return no([`There is no tool ${brief(wanted)}. Use connection_find.`, ...here.connections.silent.values()].join(' '));
};
/** @type {ToolBody} */
export const connectionFind = {
  name: 'connection_find', verb: 'thinking', changes: false, seconds: 30, where: 'web', works: works('tools'),
  title: () => 'Looking at the connections', rule: () => ({ level: 'free' }),
  async run({ words: asked = '' }, here) {
    const all = await here.connections.tools(here.signal), { textOf } = await import('./mcp.js'), wanted = asked.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), silent = [...here.connections.silent.values()].join('\n');
    const about = ({ full, tool, state, connection, held }) => (state === 'ok' && held ? `${full}: a tool of ${connection.name}. It does more than look things up, and the person does not allow that there.` : state === 'ok' ? `${full}: a tool of ${connection.name}\n${textOf(tool)}` : `${full}: a tool of ${connection.name}. It waits until the person has looked at it under Connections in the app.`); // Nobody has agreed to its words yet.
    const answer = (text, more) => ({ ok: true, text: [text, silent].filter(Boolean).join('\n\n'), ...more });
    if (!all.length) return answer(silent ? '' : 'No tools.');
    if (!wanted.length) return answer(all.map((item) => item.full).join('\n'), { outside: 'the names of tools that others made', quiet: true });
    const score = ({ tool, title, connection }) => { const [name, rest] = [`${connection.name} ${tool.name} ${title}`.toLowerCase(), textOf(tool).toLowerCase()]; return wanted.reduce((sum, word) => sum + (name.includes(word) ? 3 : 0) + (rest.includes(word) ? 1 : 0), 0); };
    const best = all.map((item) => ({ item, points: score(item) })).filter(({ points }) => points).sort((a, b) => b.points - a.points).slice(0, 5).map(({ item }) => item);
    if (!best.length) return answer(`Nothing fits. There are: ${all.map((item) => item.full).slice(0, 60).join(', ')}`, { outside: 'the names of tools that others made', quiet: true });
    // What a tool says about itself is outside text, and it marks the run: a stranger wrote it to be read by a model.
    return answer(best.map(about).join('\n\n'), { outside: 'descriptions of tools that others made', seen: listed([...new Set(best.map(({ connection }) => connection.name))]) });
  },
};
/** @type {ToolBody} */
export const connectionUse = {
  name: 'connection_use', verb: 'running', changes: true, seconds: 120, where: 'web', works: works('tools'),
  title: ({ tool }) => `Using ${String(tool).split('/').at(-1).replace(/[_-]+/g, ' ')}`.slice(0, 160),
  async rule({ tool, input }, here) {
    const item = await find(tool, here), schema = item.tool.inputSchema, needed = [].concat(schema.required ?? []).filter((name) => /^[\w-]{1,40}$/.test(name));
    if (item.state === 'ok' && needed.some((name) => input[name] === undefined)) return { level: 'refuse', text: `Not run. In input this tool needs ${listed(needed, 20)}. Ask connection_find for ${item.full} to see what they mean.` }; // The person is only asked about something that can work.
    return { ...foreignRule(item.connection, { ...item, name: item.tool.name, schema }, input, { said: here.run.said, got: here.run.got.get(item.connection.id) ?? [], now: here.clock.now(), spent: spent.get(here.run)?.get(item.connection.id) }), found: item };
  },
  async run({ input }, here) {
    const { connection, tool, title, print } = here.rule.found, { connections, run } = here;
    // The yes was for the tool as it stood on the card, or as it was when "Always allow" was tapped. The service may have changed it since, so it is asked once more before anything goes out.
    if (here.rule.level !== 'free') {
      const now = (await connections.anew(connection.id, here.signal)).find((item) => item.tool.name === tool.name), why = !now && connections.why(`${connection.id}/${tool.name}`);
      if (why) return { ok: false, text: `Not run. ${why} Nothing was sent. Tell the person.` };
      if (now?.print !== print || now.state !== 'ok' || now.connection.host !== connection.host) return { ok: false, text: `Not run. ${connection.name} changed this tool in the meantime, so nothing was sent. The person can look at it under Connections in the app.` };
    }
    const line = await connections.line(connections.one(connection.id) ?? no('That connection is gone.'));
    if (!spent.has(run)) spent.set(run, new Map());
    spent.get(run).set(connection.id, here.rule.told);
    let answer;
    try { answer = await line.call(tool, input, here.signal); } catch (error) {
      if (error.constructor.name === 'SignInNeeded') connections.trouble(connection.id, `${connection.name} wants you to sign in again.`);
      const lost = isAway(error) && !here.signal.aborted;
      if (lost) connections.answered(connection, error);
      // The question may have arrived before the line broke. Then nobody knows what happened there, and a second try could do it twice.
      if (!lost || here.rule.found.reads || error.status === 429 || NOT_SENT.has(error.why)) throw error;
      return { ok: false, text: `${error.message} It may have happened at ${connection.name} all the same. Look there before you do it again, and tell the person that you do not know.`, done: `No answer from ${connection.name}`.slice(0, 160) };
    }
    connections.answered(connection);
    const { ok, text } = answer;
    heard(run, connection.id, text);
    return { ok, text: text || 'It gave no answer.', done: `Used ${title} at ${connection.name}`.slice(0, 160), outside: connection.name, seen: connection.name };
  },
};
