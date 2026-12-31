// Turns chat log rows into model messages, estimates their size, and knows when they are too long.
import { readFileSync } from 'node:fs';
import { LIMITS, outside as fence } from './checks.js';
import { JOINED } from './lists.js';
import { isLocal } from './model.js';

/** @typedef {import('./log.js').Row} Row */
/** @typedef {import('./store.js').ModelConfig} ModelConfig */
/** @typedef {{ role: 'system'|'user'|'assistant'|'tool', content: any, reasoning_content?: string, tool_calls?: any[], tool_call_id?: string, name?: string }} Message
 *  In OpenAI form. ollama.js turns it into Ollama's. name is on tool results, because Ollama needs it. */

/** The time in front of each message from the person, and of a scheduled task: "[Thu 24 Dec 2026, 09:14, Europe/London]". @param {number} at @param {string} zone @returns {string} */
export function stamp(at, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hourCycle: 'h23', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at).map((part) => [part.type, part.value]));
  return `[${parts.weekday} ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}, ${zone}]`;
}
/** Small models copy the time into their answers. */
export const withoutStamp = (text) => text.replace(/^\s*\[\w{3} \d{1,2} \w{3,4} \d{4}, \d\d:\d\d[^\]\n]{0,60}\]/, '').trimStart();

/** What a message is about, in words for the model. Only what this server made up as a name goes through: a sender or a subject would be outside text. @param {{ mail?: string, event?: string }} thing */
function thingWords({ mail = '', event = '' }) {
  if (/^[\w-]{1,40}\/\d{1,15}\.\d{1,15}\.[^\p{C}()]{1,300}$/u.test(mail)) return `the mail ${mail}`;
  const [, day, clock] = /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?\.[0-9a-f]{16}$/.exec(event) ?? [];
  return day ? `the appointment on ${day}${clock ? ` at ${clock}` : ''}` : '';
}

const WORDS = new Intl.Segmenter('en', { granularity: 'word' }); // Also finds the words of languages that write without spaces.
const HEARD = 12, LETTERS = 200;
/** The line for the model when the person spoke into an answer: its last words that were heard. Empty when upTo is no place inside the text.
 *  outside: the answer used outside text. Its words then stay out of the person's message, which is kept when such text is taken out of the context.
 *  @param {{ text: string, outside?: boolean }} answer @param {number} upTo characters @returns {string} */
export function heardLine({ text, outside }, upTo) {
  if (!(upTo < text.length)) return '';
  const heard = [...WORDS.segment(text)].filter(({ segment, index, isWordLike }) => isWordLike && index + segment.length <= upTo), last = heard.at(-1);
  if (!last) return '';
  if (outside) return `(You were interrupted. The person heard only ${heard.length === 1 ? 'the first word' : `the first ${heard.length} words`} of your last answer.)`;
  const words = text.slice((heard.at(-HEARD) ?? heard[0]).index, last.index + last.segment.length).replace(/\s+/g, ' ').replaceAll('"', "'");
  return `(You were interrupted. The person heard your last answer only up to: "${heard.length > HEARD || words.length > LETTERS ? '… ' : ''}${words.slice(-LETTERS)}".)`;
}

/** The text of a person row, built once and stored (2.2, step 5). heard: from heardLine(). @param {{ text: string, at: number, zone: string, voice?: boolean, mail?: string, event?: string, heard?: string, facts?: { text: string }[], tools?: string }} message @returns {string} */
export function personText({ text, at, zone, voice, heard, facts = [], tools, mail, event }) {
  const about = thingWords({ mail, event });
  return [
    `${stamp(at, zone)} ${text}`,
    heard,
    about && `(They had ${about} open when they wrote this, and mean it. Look at it first, with ${mail ? 'mail_read' : 'calendar_list'}.${mail ? ' For an answer to it, use mail_write with its id in answers and send true.' : ''})`,
    facts.length && `(Facts you saved that may matter here: ${facts.map((fact) => fact.text).join(' ')})`,
    tools,
    voice && '(Spoken. Your answer is read out loud: the result first, one to three short sentences. What is only to be read goes below a line with ---.)',
  ].filter(Boolean).join('\n\n');
}

/** What Beeko wrote to the person without being asked, as the model reads it later. It stands alone with its time: behind an older answer nobody could tell what a "yes" is about.
 *  @param {{ text: string, at: number, outside?: boolean, opens?: { mail?: string, event?: string }[], brief?: { lines: { text: string, open?: { mail?: string } }[], rest?: { text: string, open?: { mail?: string } }[] } }} message @param {string} zone @returns {string} */
export function byItself({ text, at, outside, opens = [], brief }, zone) {
  const things = opens.map(thingWords).filter(Boolean), lines = brief && [...brief.lines, ...brief.rest ?? []].filter(({ open }) => open?.mail).map((line) => `${line.text} [mail ${line.open.mail}]`);
  const about = things.length ? ` It is about ${things.join(', and ')}.` : '';
  const said = lines?.length ? `${text}\n\n${lines.join('\n')}` : text;
  return `${stamp(at, zone)} (Not from the person. You wrote this to them by yourself, and they may answer it.${about})\n${outside ? fence('what you read when you looked around', said) : said}`;
}

const UNKNOWN = 'The hub was interrupted before this result was saved, so it is not known whether it happened. Check the current state first. Repeat it only if repeating is harmless.';
const pieces = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : content);
/** What a model without eyes gets instead of a message with pictures. */
export const wordsOnly = (content) => pieces(content).map((piece) => piece.text ?? '[A picture was here. This AI model cannot see pictures.]').join('\n\n');
function picture(path) {
  try {
    const type = path.endsWith('.png') ? 'png' : 'jpeg';
    return { type: 'image_url', image_url: { url: `data:image/${type};base64,${readFileSync(path, 'base64')}` } };
  } catch {
    return { type: 'text', text: '[picture no longer available]' };
  }
}
/** How a model without tool support writes a call (2.7). */
export const writtenCall = (tag, name, args) => `<call-${tag}>${JSON.stringify({ tool: name, args })}</call-${tag}>`;

/** Rows to messages, without the system prompt. The same rows always give the same bytes (2.3).
 *  @param {Row[]} rows @param {{ thinking: boolean, images: boolean, textCalls?: string }} options
 *   thinking: send reasoning_content back. images: the model can see. textCalls: the tag, for a model that writes its calls as text (2.7).
 *  @returns {Message[]} */
export function toMessages(rows, { thinking, images, textCalls }) {
  /** @type {Message[]} */
  const messages = [];
  // Some local models insist on taking turns, so two messages from the same side become one.
  const say = (role, content, reasoning) => {
    const last = messages.at(-1);
    if (last?.role !== role || last.tool_calls) return void messages.push({ role, content, ...(reasoning !== undefined && { reasoning_content: reasoning }) });
    const both = typeof last.content === 'string' && typeof content === 'string';
    last.content = both ? [last.content, content].filter(Boolean).join('\n\n') : [...pieces(last.content), ...pieces(content)];
    if (reasoning) last.reasoning_content = [last.reasoning_content, reasoning].filter(Boolean).join('\n\n');
  };
  rows.forEach(({ kind, json }, index) => {
    if (kind === 'result') return; // Taken together with its call.
    if (kind !== 'beeko' || json.itself) return say('user', json.text);
    const calls = json.calls ?? [];
    const reasoning = thinking ? json.reasoning ?? '' : undefined;
    if (!calls.length) return say('assistant', json.text, reasoning);
    const end = rows.findIndex((row, at) => at > index && row.kind !== 'result');
    const results = rows.slice(index + 1, end < 0 ? undefined : end).map((row) => row.json);
    const resultOf = (call) => results.find((result) => result.callId === call.id)?.text ?? UNKNOWN;
    if (textCalls) {
      say('assistant', [json.text, ...calls.map((call) => writtenCall(textCalls, call.name, call.args))].filter(Boolean).join('\n'), reasoning);
      for (const call of calls) say('user', `Result of ${call.name}:\n${resultOf(call)}`);
    } else {
      messages.push({
        role: 'assistant', content: json.text, ...(thinking && { reasoning_content: reasoning }),
        tool_calls: calls.map(({ id, name, args, by }) => ({ id, type: 'function', function: { name: by ?? name, arguments: JSON.stringify(by ? { tool: name, args } : args) } })),
      });
      for (const call of calls) messages.push({ role: 'tool', tool_call_id: call.id, name: call.by ?? call.name, content: resultOf(call) });
    }
    // Services reject anything between the results of one reply, so pictures come after the last one.
    const pictures = results.filter((result) => result.image).map((result) => picture(result.image));
    const shown = [{ type: 'text', text: 'The picture from the tool:' }, ...pictures];
    if (pictures.length) say('user', images ? shown : wordsOnly(shown));
  });
  return messages;
}

/** The sizes that depend on the model's window (2.1). @param {ModelConfig} config
 *  @returns {{ window: number, limit: number, keep: number, small: boolean, resultChars: number, resultsChars: number }} */
export function sizes({ baseUrl, context }) {
  const window = context || (new URL(baseUrl).hostname === 'api.deepseek.com' ? 1_000_000 : isLocal(baseUrl) ? 16_384 : 128_000);
  const small = window < 32_000;
  return {
    window, small, limit: Math.min(LIMITS.contextTokens, Math.floor(window * 0.75)), keep: Math.min(LIMITS.keepTokens, Math.floor(window / 8)),
    resultChars: small ? 4000 : LIMITS.resultChars, resultsChars: small ? 8000 : LIMITS.resultsChars,
  };
}

const WIDE = new RegExp(JOINED.source, 'gu');
const tokens = (text = '', perToken = 4) => {
  const wide = text.match(WIDE)?.length ?? 0;
  return wide + (text.length - wide) / perToken;
};
const rowTokens = ({ json }) => 12 + tokens(json.text) + tokens(json.reasoning) + (json.calls?.length ? tokens(JSON.stringify(json.calls), 3) : 0) + (json.image ? 2000 : 0);

/** Estimated tokens of the next request. @param {{ system: string, tools: any[], rows: Row[], last?: { n: number, tokens: number } }} request
 *  last: what the service counted, up to and including row n. @returns {number} */
export function estimate({ system, tools = [], rows, last }) {
  const known = last && last.n >= (rows[0]?.n ?? 0); // After shortening, the old count means nothing.
  const newer = known ? rows.filter((row) => row.n > last.n) : rows;
  const added = newer.reduce((sum, row) => sum + rowTokens(row), 0) + (known ? 0 : 12 + tokens(system) + tokens(JSON.stringify(tools), 3));
  return Math.ceil((known ? last.tokens : 0) + added * 1.2);
}

/** In older versions a message that Beeko wrote by itself had the mark for outside text, but nothing said that it came by itself. It stands alone in its run, without a message of the person. @param {Row} row @param {Row[]} rows */
const oldNews = ({ run, kind, outside, json }, rows) => kind === 'beeko' && outside && !json.came && !json.itself && !json.sources && !json.cut && !json.calls?.length && rows.filter((one) => one.run === run).length === 1;
/** What came into this context from outside although nobody had asked for it, such as a mail in a message of the rounds or a text on the phone, the newest first. name: what it was, for the person, or empty.
 *  @param {Row[]} rows @returns {{ name: string, at: number }[]} */
export function cameIn(rows) {
  const all = rows.filter(({ run, kind, outside, json }) => outside && (json.came || (kind === 'beeko' && (json.itself || json.sources || oldNews({ run, kind, outside, json }, rows))))).flatMap(({ at, json }) => json.came ?? (json.seen?.length ? json.seen : ['']).map((name) => ({ name, at }))).sort((a, b) => b.at - a.at);
  return all.filter(({ name }, i) => all.findIndex((one) => one.name === name) === i);
}
/** What was read from outside further up in this chat because somebody asked for it, such as a mail, a page or a file, the newest first. command: it is what this command printed.
 *  @param {Row[]} rows @returns {{ name: string, at: number, command?: string }[]} */
export function readIn(rows) {
  const commands = new Map(rows.flatMap(({ json }) => json.calls ?? []).map(({ id, name, args }) => [id, name === 'run_command' ? args?.command : undefined])), known = new Set(rows.filter(({ kind, outside }) => kind === 'result' && outside).map(({ run }) => run));
  const all = rows.filter(({ outside }) => outside).flatMap(({ run, kind, at, json, outside }) => {
    if (kind === 'result') return (json.seen ?? ['']).map((name) => ({ name, at, ...(commands.get(json.callId) && { command: commands.get(json.callId) }) }));
    if (kind === 'record') return json.read ?? (json.seen?.length ? json.seen : ['']).map((name) => ({ name, at })); // Records of older versions do not say when.
    return kind !== 'beeko' || json.itself || json.sources || known.has(run) || oldNews({ run, kind, outside, json }, rows) ? [] : [{ name: '', at }]; // Of a run that was made shorter only the answer is left.
  }).sort((a, b) => b.at - a.at);
  return all.filter(({ name, command }, i) => all.findIndex((one) => one.name === name && one.command === command) === i);
}
/** room.outside: true when a row of the context carries the mark. @param {Row[]} rows @returns {boolean} */
export const holdsOutside = (rows) => rows.some((row) => row.outside);
