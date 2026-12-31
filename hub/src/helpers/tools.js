// The helpers, and keep_skill: what Beeko learned itself, and what the person brings from another agent.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { closedPlace, realPath } from '../allow.js';
import { PlainError, quoted } from '../checks.js';
import { addressesIn, checkDraft, draftRule, keep, nameFor, secretsOf, shown, tidy, words, wrongIn } from './learn.js';

/** @typedef {import('../tools/index.js').ToolBody} ToolBody */
/** @typedef {import('../tools/index.js').Here} Here */

const free = () => ({ level: 'free' });
const refuse = (text) => { throw new PlainError(text); };
const plural = (count, one, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

/** The loop is in run.js. Free, because a helper only sees tools that look, and each of them has its own rule. @type {ToolBody} */
export const helpers = {
  name: 'helpers', verb: 'reading', changes: false, seconds: 7200, where: 'mind', // Only the last net. When it is reached, the results of all of them are lost.
  title: ({ parts }) => `Sending ${plural(parts.length, 'helper')}`, rule: free,
  run: ({ parts }, here) => here.runs.help(parts, here),
};

// ---- What another agent has kept ----

const TEXTS = { 'memory.md': 'memory', 'user.md': 'you' };
const NOT_OURS = new Set(['node_modules', 'dist', 'sessions', 'credentials']);
const MOST_FILES = 3000, DEEPEST = 7, MOST_FACT = 300, NEAR = 0.8;
const KEYS = 'Keys are not copied. Connect the services again under Connections.';

/** The one line that copies the folder over. Beeko has a user of its own on a server and cannot look into the folder of the person. Only the workspace, because keys lie beside it. */
export function copyLine(home, { user = userInfo().username, same = existsSync(join(home, '.openclaw', 'workspace')) } = {}) {
  const to = /^[\w./-]+$/.test(home) ? `${home}/openclaw` : `"${home}/openclaw"`;
  return same ? 'cp -r ~/.openclaw/workspace ~/openclaw' : `sudo cp -r ~/.openclaw/workspace ${to} && sudo chown -R ${user}: ${to}`;
}

/** The two lines for OpenClaw on another computer: one there and one here. The person puts in how they log in on this server. */
export function farLines(home, { user = userInfo().username } = {}) {
  const to = /^[\w./-]+$/.test(home) ? `${home}/openclaw` : `"${home}/openclaw"`;
  return ['scp -r ~/.openclaw/workspace NAME@SERVER:openclaw-copy', `sudo cp -r ~/openclaw-copy ${to} && sudo chown -R ${user}: ${to}`];
}

/** The real place of what the person named, with every link followed, or null when there is nothing. */
async function placeOf(from, { home, store }) {
  const path = await realPath(from, home), closed = closedPlace(path, { home, folder: store.folder });
  if (closed) refuse(/(?:^|\/)\.openclaw/.test(from) ? `Beeko does not read hidden folders, because keys lie there. ${missing({ home })}` : closed);
  return { path, info: await stat(path).catch(() => null) };
}
const missing = ({ home }) => `Give the person this line for the terminal of the server, in the account that OpenClaw runs in. It copies the memory and the skills, and no keys:\n${copyLine(home)}\nOnly if OpenClaw runs on another machine, give these two lines instead. In the terminal over there, with the name and the server they log in with in place of NAME@SERVER:\n${farLines(home).join('\nThen in the terminal of this server, as the same user:\n')}\nThen call this again with from ~/openclaw.`;
/** A path as the person knows it. */
const shortPath = (path, home) => (path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);

/** The files that can be taken over in a folder. */
async function lookIn(folder) {
  const found = [];
  let left = MOST_FILES;
  const walk = async (at, deep) => {
    for (const item of (await readdir(at, { withFileTypes: true }).catch(() => [])).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (left-- <= 0) return;
      const path = join(at, item.name);
      if (item.isFile() && (item.name === 'SKILL.md' || Object.hasOwn(TEXTS, item.name.toLowerCase()))) found.push(path);
      else if (item.isDirectory() && deep < DEEPEST && !item.name.startsWith('.') && !NOT_OURS.has(item.name)) await walk(path, deep + 1);
    }
  };
  await walk(folder, 0);
  return found;
}
async function textOf(path, { size }) {
  if (size > 200_000) refuse('That file is too large to be a memory or a skill.');
  return readFile(path, 'utf8');
}

/** The header of another agent holds more than ours, and in more ways of writing it. */
function readForeign(raw, folder) {
  const [, header = '', text = raw] = /^\uFEFF?---\r?\n([^]*?)\r?\n---(?:\r?\n([^]*))?$/.exec(raw) ?? [], lines = header.split(/\r?\n/);
  const field = (name) => {
    const at = lines.findIndex((line) => line.startsWith(`${name}:`));
    if (at < 0) return '';
    const value = lines[at].slice(name.length + 1).trim(), next = lines.slice(at + 1), end = next.findIndex((line) => /^\S/.test(line));
    return (/^[>|][+-]?$|^$/.test(value) ? next.slice(0, end < 0 ? undefined : end).map((line) => line.trim()).join(' ') : value).trim().replace(/^(["'])(.*)\1$/, '$2');
  };
  const programs = /["']?\bbins["']?\s*:\s*\[([^\]]*)\]/.exec(header)?.[1].match(/[\w.+-]+/g) ?? [];
  const steps = tidy(text), says = tidy(field('description')).replace(/\s+/g, ' ') || steps.replace(/^#+ [^\n]*\n+/, '').split('\n')[0];
  const [first] = says.split(/(?<=[.!?]) (?=\p{Lu})/u), when = first.length <= 120 ? first : `${first.slice(0, 116).replace(/\s+\S*$/, '')}...`;
  return { name: nameFor(field('name') || folder), when, steps, needs: [...new Set(programs)].slice(0, 8) };
}
async function foreignSkill(path, here) {
  const { skills } = here, draft = readForeign(await textOf(path, await stat(path)), basename(dirname(path)));
  if (skills.whole(draft.name)) draft.name = `${draft.name.slice(0, 31)}-openclaw`; // It never takes the place of one that is there.
  const checked = checkDraft(draft, { foreign: true, secrets: secretsOf(here), people: [here.store.options().names.person] });
  const beside = (await readdir(dirname(path)).catch(() => [])).filter((name) => name !== basename(path)).length;
  return { ...checked, name: draft.name, when: draft.when, beside };
}

/** Whether two lines say the same: nearly all their words are the same. */
const alike = (one, other) => { const [a, b] = [one, other].map((text) => new Set(words(text))), both = [...a].filter((word) => b.has(word)).length; return both > 0 && both / Math.max(a.size, b.size) >= NEAR; };
/** The lines of a memory that can stand in ours. Each heading goes into its lines, because a line alone does not say what it is about. */
export function factsIn(raw, { secrets = [], known = [], room = 6000, said = '' }) {
  const facts = [], left = { secret: 0, permission: 0, address: 0, long: 0, known: 0, room: 0 };
  let about = '', fenced = false;
  for (const line of tidy(raw.replace(/^\uFEFF?---\r?\n[^]*?\r?\n---\r?\n/, '').replace(/<!--[^]*?-->/g, '')).split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue; }
    const [, marks, heading] = /^(#{1,6})\s+(.*)$/.exec(line) ?? [];
    if (!fenced && marks) { about = marks.length === 1 || /^(?:about|directives?|facts?|general|index|long|memory|misc|notes?|other|preferences?|profile|the user|user|things)\b/i.test(heading) ? '' : heading.replace(/[*_`:#]+/g, '').trim().slice(0, 60); continue; }
    const text = line.replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/, '').replace(/\*\*|__/g, '').replace(/^\d{4}-\d\d-\d\d:?\s+/, '').trim();
    if (text.length < 4 || /^[-=|:\s]+$/.test(text) || /^(?:stable preferences and profile facts, one directive per line|\(?(?:none|empty)\)?\.?$)/i.test(text)) continue;
    const fact = (about && !text.toLowerCase().includes(about.toLowerCase()) ? `${about}: ${text}` : text).replace(/[{}]/g, ' ').replace(/\s+/g, ' ').trim(), wrong = wrongIn(fact, { secrets });
    if (wrong) left[wrong.about === 'secret' ? 'secret' : 'permission']++;
    else if (addressesIn(fact, said, { home: true }).length) left.address++; // It would stand in every prompt, and Beeko may read a page without asking. So a line could carry something out.
    else if (fact.length > MOST_FACT) left.long++;
    else if ([...known, ...facts].some((other) => alike(other, fact))) left.known++;
    else if ((room -= fact.length + 14) < 0) left.room++;
    else facts.push(fact);
  }
  return { facts, left };
}
const REASONS = { secret: ['looks like a password or a key', 'look like passwords or keys'], permission: ['speaks about needing no yes', 'speak about needing no yes'], address: ['names a web address', 'name web addresses'], long: [`has more than ${MOST_FACT} characters`, `have more than ${MOST_FACT} characters`], known: ['is known already', 'are known already'], room: ['does not fit any more', 'do not fit any more'] };
/** What was left out, for the card. Never the text itself: it is somebody else's. */
const leftOut = (left) => Object.entries(left).filter(([, count]) => count).map(([why, count]) => `${plural(count, 'line')} ${REASONS[why][count === 1 ? 0 : 1]}`).join(', ');

const FILES = { memory: ['memory.md', 6000], you: ['about-you.md', 3000] };
async function foreignFacts(path, here) {
  const { store, memory, run } = here, file = TEXTS[basename(path).toLowerCase()], [name, most] = FILES[file];
  return { file, ...factsIn(await textOf(path, await stat(path)), { secrets: secretsOf(here), known: memory.facts().map((fact) => fact.text), said: run.said.join('\n'), room: most - 100 - (store.text(name) ?? '').length }) };
}

/** What there is, without a card: only names and what each skill says it is for. */
async function overview(folder, here) {
  const all = await lookIn(folder), home = await realpath(here.home), lines = [];
  const days = (await readdir(join(folder, 'memory')).catch(() => [])).filter((name) => /^\d{4}-\d\d-\d\d.*\.md$/i.test(name)).length;
  for (const path of all.slice(0, 40)) {
    try {
      if (basename(path) === 'SKILL.md') {
        const skill = await foreignSkill(path, here);
        lines.push(`- ${shortPath(path, home)}: the skill ${skill.name}. ${skill.ok ? skill.when : `It cannot be kept: ${skill.why.replace(/: ".*$/, '')}.`}`);
      } else {
        const { facts, left } = await foreignFacts(path, here), out = leftOut(left);
        lines.push(`- ${shortPath(path, home)}: ${plural(facts.length, 'line')} to keep.${out ? ` Left out: ${out}.` : ''}`);
      }
    } catch (error) { lines.push(`- ${shortPath(path, home)}: ${error instanceof PlainError ? error.message : 'It cannot be read.'}`); }
  }
  if (days) lines.push(`- ${shortPath(join(folder, 'memory'), home)}: ${plural(days, 'daily note')}. They are not taken over, but you can read them with read_file while the copy is there.`);
  return { ok: true, text: `${lines.join('\n') || 'There is no MEMORY.md, USER.md or SKILL.md in that folder.'}${all.length > 40 ? `\n${all.length - 40} more are not shown. Name a folder inside this one to see them.` : ''}`, outside: `the files in ${shortPath(folder, home)}`, seen: '',
    note: `Tell the person what is there and what cannot be kept, and ask which of it they want. A line with a web address is only kept when the person wrote that address in this chat. For each one call keep_skill with its path in from. The person then sees the whole text on a card. ${KEYS}`, done: `Looked at what is in ${quoted(basename(folder))}` };
}

/** The rule for a file of another agent. The code reads it, so nothing stands between the file and the card. */
async function takeOver(from, here) {
  const { run, store } = here, home = await realpath(here.home); // The path of the file has no links in it.
  if (run.job) return { level: 'refuse', text: 'A scheduled run cannot take over anything. Tell the person what you suggest.' };
  const { path, info } = await placeOf(from, here);
  if (!info) return { level: 'free', found: { say: { ok: true, text: `There is nothing at ${shortPath(path, home)}. ${missing(here)}` } } };
  if (info.isDirectory()) {
    if (!existsSync(join(path, 'SKILL.md'))) return { level: 'free', found: { folder: path } };
    return takeOver(join(path, 'SKILL.md'), here);
  }
  const where = shortPath(path, home), kind = basename(path);
  if (kind === 'SKILL.md') {
    const skill = await foreignSkill(path, here);
    if (!skill.ok) return { level: 'refuse', text: `This skill cannot be kept: ${skill.why}. Leave it out, and tell the person why.` };
    const { draft, raw, addresses, beside } = skill;
    return {
      level: 'serious', same: raw, found: { draft, raw },
      card: {
        about: 'skill', title: 'Keep this as a skill?', exact: shown(draft),
        detail: [`From ${where}.`, draft.needs.length && `It needs ${draft.needs.join(', ')} on this server.`, beside && `${plural(beside, 'other file')} beside it ${beside === 1 ? 'is' : 'are'} not copied.`, 'It cannot allow anything: what needs your yes still asks for it.'].filter(Boolean).join(' '),
        warning: ['Somebody else may have written this. Read it to the end.', addresses.length && `It names ${addresses.slice(0, 5).join(', ')}${addresses.length > 5 ? ` and ${addresses.length - 5} more` : ''}.`].filter(Boolean).join(' '),
      },
    };
  }
  if (!Object.hasOwn(TEXTS, kind.toLowerCase())) return { level: 'refuse', text: 'Only MEMORY.md, USER.md and the SKILL.md of a skill can be taken over.' };
  const { facts, left, file } = await foreignFacts(path, here), out = leftOut(left);
  if (!facts.length) return { level: 'free', found: { say: { ok: true, text: `Nothing in ${where} can be kept.${out ? ` ${out}.` : ''}` } } };
  return {
    level: 'ask', same: facts.join('\n'), found: { facts, file, where },
    card: { about: 'memory', title: `Keep what ${kind} says?`, exact: facts.map((fact) => `- ${fact}`).join('\n'), detail: `${plural(facts.length, 'line')} from ${where}. ${store.agentName()} knows them in every chat from then on.${out ? ` Left out: ${out}.` : ''}` },
  };
}
/** All of them at once, so that "Undo" in the chat takes back what one card brought. */
function keepFacts({ facts, file, where }, { memory }) {
  const lines = plural(facts.length, 'line'), saved = memory.saveAll(file, facts, `${lines} from ${basename(where)}`);
  const there = new Set(memory.facts().map((fact) => fact.text)), missed = facts.filter((fact) => !there.has(fact)).length;
  return { ok: !missed, text: missed ? `${missed} of ${facts.length} lines are not there. ${saved.ok ? '' : saved.text}`.trim() : `Kept ${lines} from ${where}.`, done: missed ? 'Could not keep all lines' : `Kept ${lines} from ${quoted(basename(where))}` };
}

/** What the person keeps for next time. A skill is advice: no rule reads one, so it can never allow anything. @type {ToolBody} */
export const keepSkill = {
  name: 'keep_skill', verb: 'writing', changes: true, seconds: 20, where: 'mind',
  title: ({ name, from, forget }) => (forget ? `Forgetting the skill ${quoted(name)}` : from ? `Looking at ${quoted(basename(from))}` : `Keeping the skill ${quoted(name)}`),
  async rule({ name, when = '', steps = '', from, forget }, here) {
    if (from) return takeOver(from, here);
    if (!forget) return when && steps ? draftRule({ name, when, steps }, here) : { level: 'refuse', text: 'Give name, when and steps. Or from, to take something over from another agent.' };
    if (here.run.job) return { level: 'refuse', text: 'A scheduled run cannot remove a skill.' };
    const old = here.skills.whole(nameFor(name));
    if (!old?.mine) return { level: 'refuse', text: old ? `${here.store.agentName()} brought that skill along, so it stays.` : `There is no such skill. ${here.skills.read(name).text}` };
    return { level: 'ask', same: `${old.description}\n${old.text}`, found: { gone: old.name }, card: { about: 'skill', title: 'Forget this skill?', exact: shown({ name: old.name, when: old.description, steps: old.text }), detail: 'The text stays on the server for 30 more days.' } };
  },
  run(args, here) {
    const { found } = here.rule;
    if (found.say) return { ...found.say, done: 'Found nothing to keep' };
    if (found.folder) return overview(found.folder, here);
    if (found.facts) return keepFacts(found, here);
    if (!found.gone) return keep(found, here);
    const ok = here.skills.forget(found.gone);
    return { ok, text: ok ? `Forgot the skill ${found.gone}.` : 'That skill was gone already.', done: ok ? `Forgot the skill ${quoted(found.gone)}` : 'Could not forget a skill', ...(ok && { did: [[found.gone, { gone: true }]] }) };
  },
  /** Looked at once more before the answer is closed. */
  check(name, { text, gone }, { skills }) {
    const now = skills.whole(name), ok = gone ? !now?.mine : now?.text === text;
    return { ok, text: gone ? `The skill ${quoted(name)} is ${ok ? 'gone' : 'still there'}` : `The skill ${quoted(name)} is ${ok ? 'in your list' : 'not as it was kept'}` };
  },
};
