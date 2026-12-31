// Few tools in sight, the rest in drawers. The list of tools and the prompt never change inside a context, so what the AI service keeps of them stays good.
// A drawer opens in the conversation itself: beside the person's message when its words fit, or as the result of open_tools.
import { HOME_LATER, later } from '../../../shared/later.js';
import { abilities } from '../abilities.js';
import { triggered, words as wordsIn } from '../memory.js';

/** Characters of tool text in sight, as JSON. A model with a small window gets less. A list that is no longer than few is never put away: that would save nothing. */
export const BUDGET = { big: 18_000, small: 10_400, few: 10_400 };

/** name: what the model writes. says: its line in the prompt. when: words in a message that open it at once. Both may be a function of the parts, for a drawer that holds what the person connected. The order is that of the prompt. */
export const DRAWERS = [
  { name: 'home', says: 'lights, plugs, heating, locks, sensors', tools: ['home_list', 'home_set'],
    when: ['light', 'lights', 'lamp', 'heating', 'thermostat', 'lock', 'door', 'blinds', 'plug', 'temperature', 'licht', 'heizung', 'luz', 'lumière'] },
  ...abilities.flatMap((one) => one.drawers ?? []),
].sort((a, b) => (a.name < b.name ? -1 : 1));
/** says and when as they are right now. A name that somebody gave to a service stays on its line. */
const lineOf = ({ says, when, ...drawer }, parts) => ({
  ...drawer, says: typeof says === 'function' ? says(parts).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').slice(0, 200) : says, when: typeof when === 'function' ? when(parts) : when,
});
const drawerOf = new Map(DRAWERS.flatMap((drawer) => drawer.tools.map((name) => [name, drawer.name])));

const KIND = { string: 'text', integer: 'whole number', number: 'number', boolean: 'true or false', array: 'list of texts' };
/** One tool as text. About half as long as its JSON. */
export const describe = ({ name, description, parameters: { properties, required = [] } }) => [
  `${name}: ${description}`,
  ...Object.entries(properties).map(([key, rule]) => `- ${key} (${rule.enum ? `one of ${rule.enum.join(', ')}` : KIND[rule.type]}${required.includes(key) ? ', needed' : ''}): ${rule.description}`),
].join('\n');
const example = (tools, text) => {
  const tool = tools.find(({ parameters: { required = [] } }) => required.length) ?? tools[0];
  const args = Object.fromEntries((tool.parameters.required ?? []).slice(0, 2).map((key) => { const rule = tool.parameters.properties[key]; return [key, rule.enum?.[0] ?? (rule.type === 'array' ? ['...'] : '...')]; }));
  return text ? `${tool.name} with ${JSON.stringify(args)}` : JSON.stringify({ tool: tool.name, args });
};
/** What stands in the conversation when drawers open. text: the model writes its calls as text, and then it uses the real name. */
const opened = (tools, text) => `${text ? 'Call these by their own name' : 'Run these with use_tool'}, for example ${example(tools, text)}.\n\n${tools.map(describe).join('\n\n')}`;

const text = (description, more) => ({ type: 'string', description, ...more });
const definition = (name, description, properties, required) => ({ name, description, parameters: { type: 'object', properties, required } });
const openTools = {
  ...definition('open_tools', 'Open a drawer of more tools and read how to use them. See the list of drawers in your instructions.', { what: text('The name of a drawer, or a few words for what you need.') }, ['what']),
  verb: 'reading', changes: false, seconds: 1, where: 'mind', title: ({ what }) => `Getting the tools for ${what.slice(0, 60)}`, rule: () => ({ level: 'free' }),
  run: ({ what }, { run, ...here }) => {
    const found = search(what, run.tools.filter((tool) => !run.sight.includes(tool)), run.parts);
    if (!found.length && isLater(what)) return { ok: false, text: LATER.text };
    const there = found.length ? [] : run.sight.filter(({ name }) => name === what.trim().toLowerCase());
    if (!found.length && !there.length) there.push(...search(what, run.tools, run.parts));
    if (there.length) return { ok: true, text: `You have this already. Call it by its own name: ${there.map(({ name }) => name).join(', ')}.` };
    if (!found.length) return { ok: false, text: `No drawer fits "${what.slice(0, 60)}". The drawers are: ${drawersIn(run).map(({ name }) => name).join(', ')}.` };
    const names = [...new Set(found.map((tool) => drawerOf.get(tool.name)))];
    for (const name of names) used(here.log, name, here.clock.now());
    return { ok: true, text: [isLater(what) && LATER.text, opened(found, run.mode === 'text')].filter(Boolean).join('\n\n'), drawers: names, done: `Got the tools for ${names.join(' and ')}` };
  },
};
/** calls.js takes this apart before anything runs, so it has no body of its own. */
const useTool = {
  ...definition('use_tool', 'Run a tool from a drawer.', { tool: text('Its exact name.'), args: { type: 'object', description: 'Its fields, as the drawer describes them.' } }, ['tool', 'args']),
  verb: 'running', changes: false, seconds: 1, title: () => 'Using a tool', rule: () => ({ level: 'free' }), run: () => ({ ok: false, text: 'Name the tool.' }),
};

/** The tools of a drawer in the order in which they are mostly used. */
const contents = (name, tools) => DRAWERS.find((drawer) => drawer.name === name).tools.map((wanted) => tools.find((tool) => tool.name === wanted)).filter(Boolean);
/** A drawer by its name, a tool by its name, or the drawer whose texts share the most words with these. */
function search(what, hidden, parts) {
  const plain = what.trim().toLowerCase();
  const inDrawer = (name) => contents(name, hidden);
  const named = DRAWERS.find(({ name }) => name === plain)?.name ?? drawerOf.get(plain) ?? DRAWERS.find(({ name }) => `${name}s` === plain || name === `${plain}s`)?.name; // The tool "service" does not lie in the drawer "services".
  if (named) return inDrawer(named);
  const said = wordsIn(what).filter((word) => word.length > 2), fits = (word, all) => all.some((other) => other === word || (Math.min(other.length, word.length) > 3 && (other.startsWith(word) || word.startsWith(other))));
  const scores = DRAWERS.map((one) => {
    const drawer = lineOf(one, parts);
    const close = wordsIn(`${drawer.name} ${drawer.says} ${drawer.when.join(' ')}`), far = wordsIn(inDrawer(drawer.name).map((tool) => `${tool.name.replaceAll('_', ' ')} ${tool.description}`).join(' '));
    return { name: drawer.name, score: said.reduce((sum, word) => sum + (fits(word, close) ? 2 : fits(word, far) ? 1 : 0), 0) };
  }).filter(({ name, score }) => score && inDrawer(name).length).sort((a, b) => b.score - a.score);
  return scores.length ? inDrawer(scores[0].name) : [];
}

/** The smart home while it is switched off. The instructions of the model say nothing of it. When the words of a message fit, this stands beside it. */
const LATER = {
  name: 'later', text: `${HOME_LATER} You cannot see or change them now, except through a service or plug that the person connected themselves. If this asks for one of them, say plainly that it comes later, and do not try another way.`,
  when: ['light', 'lights', 'lamp', 'lamps', 'heating', 'heater', 'thermostat', 'blinds', 'shutters', 'curtains', 'plug', 'plugs', 'lock', 'locks', 'unlock', 'front door', 'garage door', 'smart home', 'home assistant',
    'licht', 'lichter', 'lampe', 'lampen', 'heizung', 'rollladen', 'steckdose', 'haustür', 'luz', 'luces', 'calefacción', 'persianas', 'lumière', 'lumières', 'chauffage', 'volets', 'luce', 'luci', 'riscaldamento'],
};
/** Whole words only: a plugin is no plug. */
const isLater = (message, said = new Set(wordsIn(message))) => !later.smartHome && LATER.when.some((phrase) => wordsIn(phrase).every((word) => said.has(word)));

/** Whether a model called a drawer as if it were a tool, such as mail(). Then it means open_tools. */
export const isDrawer = (name) => DRAWERS.some((drawer) => drawer.name === name);
const size = (tools) => tools.reduce((sum, { name, description, parameters }) => sum + JSON.stringify({ name, description, parameters }).length + 40, 0);
/** How often each drawer was used, halved every 14 days. */
function used(log, name, now) {
  const all = log.state('drawers', {}), { n = 0, at = now } = all[name] ?? {};
  log.setState('drawers', { ...all, [name]: { n: n * 0.5 ** ((now - at) / 1_209_600_000) + 1, at: now } });
}
export const noteUse = (log, tool, now) => { const name = drawerOf.get(tool); if (name) used(log, name, now); };

/** What a model with a large window has in sight from the start: the search, because a question about prices or news rarely says so, and the services at home, which only exist for who has some. */
const STAYS = ['web', 'lab'];
/** So often a drawer was used lately before it stays open from the start. */
const OFTEN = 2;
/** Which tools the model sees from the start: what is always needed, and then whole drawers, the most used first, while there is room. The rest waits for the words of a message, or for open_tools,
 *  because every tool in sight is paid for with every question, also with "What time is it?". Everything is in sight when there is little of it.
 *  @param {any} parts @param {any[]} tools from toolsFor @param {{ small: boolean, mode: string, keep?: string[]|null }} how keep: the open drawers of this context, which stay as they are */
export function inSight({ log }, tools, { small, mode, keep }) {
  if (mode === 'none' || size(tools) <= BUDGET.few) return { sight: tools, open: DRAWERS.map(({ name }) => name) };
  const own = mode === 'text' ? [openTools] : [openTools, useTool]; // Who writes calls as text can write any name.
  const always = tools.filter((tool) => !drawerOf.has(tool.name));
  const uses = log.state('drawers', {});
  let left = (small ? BUDGET.small : BUDGET.big) - size([...always, ...own]);
  const often = ({ name }) => uses[name]?.n ?? 0, stays = ({ name }) => !small && STAYS.includes(name);
  const open = keep ?? DRAWERS.filter((drawer) => stays(drawer) || often(drawer) >= OFTEN).sort((a, b) => Number(stays(b)) - Number(stays(a)) || often(b) - often(a)).filter((drawer) => {
    const cost = size(tools.filter((tool) => drawer.tools.includes(tool.name)));
    if (!cost || cost > left) return false;
    left -= cost;
    return true;
  }).map(({ name }) => name);
  return { sight: [...tools.filter((tool) => always.includes(tool) || open.includes(drawerOf.get(tool.name))), ...own], open };
}
/** The drawers that are closed, with the line for each. */
const drawersIn = ({ parts, tools, sight }) => DRAWERS.filter(({ tools: names }) => tools.some((tool) => names.includes(tool.name) && !sight.includes(tool))).map((drawer) => lineOf(drawer, parts));
/** The block of the prompt. Empty when nothing is put away. */
export function directory(run) {
  const closed = run.sight ? drawersIn(run) : [];
  return closed.length ? ['More tools, in drawers', `If a drawer fits the task and its tools are not in this chat yet, call open_tools with its name first.${run.mode === 'text' ? '' : ' Run its tools with use_tool.'} Never say that you cannot do something before you have looked here.`, ...closed.map(({ name, says }) => `- ${name}: ${says}`)] : [];
}
/** The drawers that fit what the person wrote, without a question to the model. At most two, and none that is open already. @returns {{ text: string, drawers: string[] }|null} */
export function forMessage(message, run, shown) {
  if (!run.sight) return null;
  const closed = drawersIn(run).filter(({ name }) => !shown.has(name));
  const names = triggered(closed.map(({ name, when }) => ({ name, when })), message).slice(0, 2).map(({ name }) => name);
  const tools = names.flatMap((name) => contents(name, run.tools.filter((tool) => !run.sight.includes(tool))));
  const note = !shown.has(LATER.name) && isLater(message);
  return note || tools.length ? { drawers: [...names, ...(note ? [LATER.name] : [])], text: [note && `(${LATER.text})`, tools.length > 0 && `(Tools that may fit this message. ${opened(tools, run.mode === 'text')})`].filter(Boolean).join('\n\n') } : null;
}

/** Takes use_tool apart. Copes with fields beside "tool", with arguments as a text, and with a wrong wrapper. @returns {{ name: string, args: any }|null} */
export function unwrap(given) {
  if (!given) return null;
  const { tool, name = tool, args, arguments: other = args, ...beside } = given;
  if (typeof name !== 'string') return null;
  let inside = other;
  if (typeof inside === 'string') try { inside = JSON.parse(inside); } catch { inside = null; }
  if (typeof inside?.tool === 'string' && inside.args && typeof inside.args === 'object') return unwrap(inside); // Wrapped twice.
  return { name: name.trim(), args: inside && typeof inside === 'object' && !Array.isArray(inside) ? { ...beside, ...inside } : beside };
}
