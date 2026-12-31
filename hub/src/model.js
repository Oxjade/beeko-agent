// Talks to any AI service that speaks the OpenAI chat format, such as DeepSeek. Ollama has its own file.
import { fullAddress, isHomeHost } from '../../shared/address.js';
import { LIMITS, PlainError } from './checks.js';
import { sizes, wordsOnly } from './context.js';
import { describeOllama, findOllama, ollamaBody, readOllama } from './ollama.js';

/** @typedef {import('./store.js').ModelConfig} ModelConfig */

/** The AI service could not answer. The message is written for the person. again: trying later may help.
 *  setting: the key, the account or the name of the model is the reason, so trying again does not help and the settings do. */
export class ModelError extends PlainError {
  /** @param {string} message @param {boolean} [again] @param {boolean} [setting] */
  constructor(message, again = false, setting = false) {
    super(message);
    Object.assign(this, { again, setting });
  }
}
/** The request did not fit. The window is already saved in model.json, so shorten the context and ask once more. */
export class TooLongError extends ModelError {}
/** The model cannot take tools. tools is already 'text' in model.json, so build the prompt again and ask once more. */
export class NoToolsError extends ModelError {}

/**
 * @typedef {{
 *   messages: import('./context.js').Message[],     // the system prompt first
 *   tools?: any[],                                   // from toolSchemas() in tools/index.js
 *   toolChoice?: 'auto'|'none',
 *   signal: AbortSignal,                             // Stop, and the working time
 *   onText?: (text: string) => void,                 // each piece, as it comes
 *   onThinking?: () => void,                         // reasoning arrives
 *   onCall?: () => void,                             // a piece of a tool call arrives
 *   onRetry?: (why: string) => void,                 // the text so far is void, and it waits before it tries again. why: for the phone, in a few words
 *   thinking?: boolean, maxTokens?: number,          // when missing: from the options, and LIMITS.replyTokens in checks.js
 *   retries?: number                                 // when missing: LIMITS.retries
 * }} Request
 */
/**
 * One answer. calls hold the raw text of their arguments, also when it is not complete JSON.
 * @typedef {{ text: string, reasoning: string, calls: { id: string, name: string, text: string }[],
 *   finish: 'stop'|'tool_calls'|'length'|'content_filter'|'runaway'|string,
 *   usage: { input: number, cached: number, output: number } }} Reply
 */

/** Sends one request and streams the answer (2.4): the body for this service, retries, silence, runaway text, and what the model cannot do, which it saves
 *  with store.changeModel. Uses ollama.js when config.kind is 'ollama'.
 *  @param {import('./server.js').Parts} parts @param {Request} request @returns {Promise<Reply>}
 *  Throws ModelError, TooLongError, NoToolsError, or the reason of the signal when stopped. */
export async function askModel(parts, request) {
  const { store, clock } = parts;
  let failedAt;
  for (let tries = 0; ;) {
    const config = store.model();
    const whole = { ...request, thinking: request.thinking ?? store.options().thinking };
    const body = (config.kind === 'ollama' ? ollamaBody : bodyFor)(config, whole);
    try {
      return await send(config, body, whole);
    } catch (error) {
      request.signal.throwIfAborted();
      const learned = error.answer && learn(config, body, error.answer);
      if (learned) {
        store.changeModel(learned);
        if (learned.context) throw new TooLongError('This conversation is too long for the AI model. Pick a model that can hold more, or delete the chat.');
        parts.sendAll({ type: 'settings', settings: parts.settings() });
        if (learned.tools) throw new NoToolsError('This AI model cannot use tools.');
        continue;
      }
      if (!error.again || tries === (request.retries ?? LIMITS.retries)) throw error;
      const wait = error.wait ?? 1000 * 2 ** tries * (0.5 + Math.random());
      failedAt ??= clock.now();
      if (clock.now() - failedAt + wait > LIMITS.retryWindowMs) throw error;
      tries++;
      request.onRetry?.(`${error.short ?? 'The AI service had a problem.'} I will try again.`);
      await pause(clock, wait, request.signal);
    }
  }
}

/** A single request without tools, streaming or thinking, for tidy.js. @param {import('./server.js').Parts} parts
 *  @param {{ system: string, user: string, signal?: AbortSignal }} request @returns {Promise<string>} Throws ModelError. */
export async function askHelper(parts, { system, user, signal = new AbortController().signal }) {
  const { text } = await askModel(parts, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], signal, thinking: false });
  if (!text.trim()) throw new ModelError('The AI service sent an empty reply. Try again.', true);
  return text;
}

const isDeepSeek = (config) => new URL(config.baseUrl).hostname === 'api.deepseek.com';
/** True when the service is DeepSeek and thinking is on, so the reasoning must be sent back. @param {ModelConfig} config @param {boolean} thinking */
export const keepsReasoning = (config, thinking) => thinking && isDeepSeek(config) && !config.cannot.thinking;

/** The body for /chat/completions. @param {ModelConfig} config @param {Request} request */
export function bodyFor(config, { messages, tools, toolChoice = 'auto', thinking, maxTokens = LIMITS.replyTokens }) {
  const { cannot } = config;
  const keep = keepsReasoning(config, thinking);
  const withTools = tools?.length && !(toolChoice === 'none' && cannot.tool_choice);
  return {
    model: config.model,
    messages: messages.map(({ name, reasoning_content: reasoning = '', content, ...message }) => ({
      ...message, content: config.images || typeof content === 'string' ? content : wordsOnly(content), ...(keep && message.role === 'assistant' && { reasoning_content: reasoning }),
    })),
    ...(withTools && { tools }), ...(withTools && !cannot.tool_choice && { tool_choice: toolChoice }),
    stream: true, ...(!cannot.stream_options && { stream_options: { include_usage: true } }),
    [cannot.max_tokens_name ? 'max_completion_tokens' : 'max_tokens']: Math.min(maxTokens, cannot.max_tokens ?? maxTokens, Math.floor(sizes(config).window / 4)),
    ...(isDeepSeek(config) && !cannot.thinking && (thinking ? { thinking: { type: 'enabled' }, reasoning_effort: 'high' } : { thinking: { type: 'disabled' } })),
  };
}

/** What an error says about the model, as changes for model.json, or null. A fix counts only when the request held the thing the error is about, so each one is tried once. */
function learn(config, body, text) {
  const cannot = (name, value = true) => ({ cannot: { ...config.cannot, [name]: value } });
  // Not every "too long" is about the window: it can also be the id of a call.
  if (/context.{0,3}(length|size|window)|maximum context|(prompt|input|context|conversation|request)( is| was)? too (long|large)|too many (input |prompt )?tokens/i.test(text)) {
    const [, after, over] = /(?:length|size|window|maximum|limit)\D{0,20}(\d[\d,]{3,9})|> ?(\d[\d,]{3,9})/i.exec(text) ?? [];
    const failed = Math.floor((JSON.stringify(body).length / 4) * 0.75);
    return { context: Math.max(2000, Number((after ?? over ?? '').replaceAll(',', '')) || Math.max(8000, failed)) };
  }
  if (/tool_choice/i.test(text) && body.tool_choice) return cannot('tool_choice');
  if (/stream_options/i.test(text) && body.stream_options) return cannot('stream_options');
  if (/max_(completion_)?tokens/i.test(text)) {
    const most = Number(/(?:at most|up to|maximum|less than|<=?|\[\d,)\D{0,20}(\d{2,6})/i.exec(text)?.[1]);
    if (most < (body.max_tokens ?? body.max_completion_tokens)) return cannot('max_tokens', most);
    if (body.max_tokens) return cannot('max_tokens_name');
  }
  if (/image|vision|multimodal/i.test(text) && body.messages.some((message) => message.images || Array.isArray(message.content))) return { images: false };
  if (/thinking|reasoning/i.test(text) && (body.thinking || body.think)) return cannot('thinking');
  if (/(tool|function).{0,60}support|support.{0,60}(tool|function)/i.test(text) && body.tools) return { tools: 'text' };
  return null;
}

/** Waits, unless it is stopped. */
const pause = (clock, ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clock.cancel(timer); reject(signal.reason); };
  const timer = clock.later(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

/** Sends one request, once. */
async function send(config, body, request) {
  const [path, read] = config.kind === 'ollama' ? ['/api/chat', readOllama] : ['/chat/completions', readAnswer];
  // One plain signal for both. What AbortSignal.any() gives can be cleared away while the answer comes in, and then Stop does nothing.
  const over = new AbortController(), stop = () => over.abort();
  let late = false;
  const giveUp = () => { late = true; over.abort(); };
  const most = setTimeout(giveUp, isLocal(config.baseUrl) ? LIMITS.requestLocalMs : LIMITS.requestMs);
  let silence;
  const beat = (ms = isLocal(config.baseUrl) ? LIMITS.silenceLocalMs : LIMITS.silenceMs) => { clearTimeout(silence); silence = setTimeout(giveUp, ms); };
  beat();
  if (request.signal.aborted) stop(); else request.signal.addEventListener('abort', stop, { once: true });
  try {
    const response = await fetch(config.baseUrl + path, {
      method: 'POST', headers: headers(config), redirect: 'error', signal: over.signal,
      body: JSON.stringify(body, (key, value) => (typeof value === 'string' ? value.toWellFormed() : value)), // Services refuse a text with half an emoji, and it would stay in the chat.
    });
    if (response.ok && response.body) return await read(response.body.pipeThrough(new TextDecoderStream(), { signal: over.signal }), request, beat);
    throw await refusal(response, config);
  } catch (error) {
    if (error instanceof ModelError) throw error;
    if (late) throw Object.assign(new ModelError('The AI service took too long to answer. Try again.', true), { short: 'The AI service is slow.' });
    throw Object.assign(new ModelError(noAnswer(config.baseUrl, { saved: true }), true), { short: `No connection to the AI${isLocal(config.baseUrl) ? '' : ' service'}.` });
  } finally {
    request.signal.removeEventListener('abort', stop);
    clearTimeout(most);
    clearTimeout(silence);
  }
}

/** An error code as an error, with what askModel needs: answer, what the service wrote, and wait, how long it asks for. */
async function refusal({ status, headers: got, body }, config) {
  let answer = '';
  if (body) for await (const piece of body.pipeThrough(new TextDecoderStream())) if ((answer += piece).length > 4096) break;
  const after = got.get('retry-after');
  const wait = after ? (Number(after) * 1000 || Date.parse(after) - Date.now()) : 0;
  const error = new ModelError(explain(status, config.model), status === 408 || status === 409 || status === 429 || status >= 500, [401, 402, 403, 404].includes(status));
  return Object.assign(error, { ...(error.again && { short: 'The AI service is busy.' }), answer: status === 400 || status === 422 ? answer.slice(0, 4096) : '', wait: wait > 0 ? wait : undefined });
}

/** The lines of a stream, as they arrive. */
async function* linesOf(body) {
  let waiting = '';
  for await (const piece of body) {
    const lines = (waiting + piece).split(/\r?\n/);
    waiting = lines.pop();
    yield* lines;
  }
  yield waiting;
}
/** One line or event of a stream as an object. */
export function parsePart(text) {
  let part;
  try { part = JSON.parse(text) ?? {}; } catch { throw new ModelError('The AI service sent a reply that could not be read.', true); }
  if (part.error) throw new ModelError('The AI service stopped with an error. Try again.', true);
  return part;
}

/** Gathers one answer while it streams, for both formats. */
export class Answer {
  text = ''; reasoning = ''; finish = ''; usage = { input: 0, cached: 0, output: 0 };
  #parts = new CallParts();
  #look = { text: 4000, reasoning: 4000 };
  constructor(request, beat) { Object.assign(this, { request, beat }); }

  /** Takes the next piece. Returns true when nothing more should be read. */
  add({ text, reasoning, calls }) {
    if (!text && !reasoning && !calls?.length) return false;
    this.beat();
    this.#parts.add(calls);
    if (reasoning) { this.reasoning += reasoning; this.request.onThinking?.(); }
    if (text) { this.text += text; this.request.onText?.(text); }
    if (calls?.length) this.request.onCall?.();
    if (this.#runsAway('text') || this.#runsAway('reasoning')) this.finish = 'runaway';
    else if (this.text.length + this.reasoning.length > LIMITS.replyChars || this.#parts.list.length > 100 || this.#parts.list.some((call) => call.text.length > LIMITS.argumentChars)) this.finish = 'length';
    return Boolean(this.finish);
  }
  /** Every 4,000 characters: do the last 200 occur 5 times in the last 8,000? */
  #runsAway(field) {
    if (this[field].length < this.#look[field]) return false;
    this.#look[field] = this[field].length + 4000;
    return this[field].slice(-8000).split(this[field].slice(-200)).length > 5;
  }
  /** Reads a stream line by line, until take() returns true. After the end of the answer only the count of tokens is missing, so nothing that goes wrong then matters. */
  async read(body, take) {
    try {
      for await (const line of linesOf(body)) {
        if (take(line)) break;
        if (this.finish) this.beat(3000);
      }
    } catch (error) { if (!this.finish) throw error; }
    return this.whole();
  }
  /** @returns {Reply} */
  whole() {
    if (!this.finish) throw new ModelError('The reply was cut off. Try again.', true);
    if (this.finish === 'insufficient_system_resource') throw new ModelError('The AI service is having problems. Try again shortly.', true);
    const { text, reasoning, finish, usage } = this;
    return { text, reasoning, finish, usage, calls: this.#parts.list.map((call) => ({ id: call.id, name: call.name, text: call.text })) };
  }
}

/** The words of one kind. Some services send a list of parts instead of a text: [{ type: 'thinking', thinking: [...] }, { type: 'text', text }]. */
const wordsIn = (content, kind) => (Array.isArray(content) ? content.map((part) => (part?.type !== kind ? '' : typeof part[kind] === 'string' ? part[kind] : wordsIn(part[kind], 'text'))).join('')
  : kind === 'text' && typeof content === 'string' ? content : '');

const readAnswer = (body, request, beat) => {
  const answer = new Answer(request, beat);
  return answer.read(body, (line) => {
    if (!line.startsWith('data:')) return false;
    const data = line.slice(5).trim();
    if (data === '[DONE]') return answer.finish ||= 'stop';
    const { choices, usage } = parsePart(data);
    const { delta, finish_reason: finish } = choices?.[0] ?? {};
    if (delta && answer.add({ text: wordsIn(delta.content, 'text'), reasoning: delta.reasoning_content ?? delta.reasoning ?? wordsIn(delta.content, 'thinking'), calls: delta.tool_calls })) return true;
    if (finish) answer.finish = finish;
    if (!usage) return false;
    beat();
    const cached = usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0;
    answer.usage = { input: usage.prompt_tokens ?? 0, cached, output: usage.completion_tokens ?? 0 };
    return false;
  });
};

const complete = (text) => { try { JSON.parse(text); return true; } catch { return false; } };
/** Collects tool calls that arrive in pieces. Copes with missing or repeated ids, and with servers that send index 0 every time. */
export class CallParts {
  list = [];
  add(parts) {
    for (const { index, id, function: { name, arguments: args } = {} } of parts ?? []) {
      let call = this.list.findLast((item) => (index ?? item.index) === item.index && (!id || !item.id || item.id === id));
      if (!call || (name && args && complete(call.text))) this.list.push(call = { index, id: '', name: '', text: '' });
      if (id) call.id = id;
      if (name && name !== call.name) call.name += name;
      if (args) call.text += typeof args === 'string' ? args : JSON.stringify(args);
    }
  }
}

/** Cleans up the address and puts a missing http:// or https:// in front, or throws a ModelError that explains what is wrong with it. home.js uses it too, with its own words for the service. */
export function checkBaseUrl(text, service = 'AI service') {
  let url;
  try {
    url = new URL(fullAddress(text));
  } catch {
    throw new ModelError(`That ${service} address is not a valid web address.`);
  }
  if (url.username || url.password || url.search || url.hash) throw new ModelError(`Use only the plain address of the ${service}.`);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isHomeHost(url.hostname))) {
    throw new ModelError(`The ${service} address must start with https:// unless it runs on your own network.`);
  }
  return url.href.replace(/\/+$/, '');
}

/** @param {string} baseUrl */
export const isLocal = (baseUrl) => isHomeHost(new URL(baseUrl).hostname);
/** @param {ModelConfig} config */
export const isReady = (config) => Boolean(config.model && (config.key || isLocal(config.baseUrl)));

/** What setModel saves: the address and key are checked with the service, and what was learned about another model is forgotten.
 *  An address on the home network that turns out to be Ollama is used in Ollama's own way.
 *  @param {{ baseUrl: string, model: string, key?: string }} wanted @param {ModelConfig} current @returns {Promise<ModelConfig>} Throws ModelError. */
export async function connectModel(wanted, current) {
  const baseUrl = checkBaseUrl(wanted.baseUrl);
  const model = wanted.model.trim();
  const typed = (wanted.key ?? '').trim();
  if (!model) throw new ModelError('Enter the name of the model to use.');
  if (/[^\x21-\x7e]/.test(typed)) throw new ModelError('That key has spaces or unusual characters in it. Copy it again.');
  // A saved key only ever goes to the service it was saved for.
  const key = typed || (baseUrl === current.baseUrl ? current.key : '');
  if (!key && !isLocal(baseUrl)) throw new ModelError('Enter your key for this AI service.');
  const ollama = isLocal(baseUrl) && await findOllama(baseUrl);
  if (ollama) return { baseUrl: ollama, model, key, ...await describeOllama(ollama, model) };
  const config = { baseUrl, model, key };
  await testModel(config);
  return config;
}

const headers = (config) => ({ 'content-type': 'application/json', ...(config.key ? { authorization: `Bearer ${config.key}` } : {}) });

function explain(status, model) {
  if (status === 401 || status === 403) return 'The AI service did not accept your key. Check it in Settings.';
  if (status === 402) return 'Your AI account is out of credit. Top it up, then try again.';
  if (status === 404) return `The AI service has no model called "${model}", or its address is wrong. Check Settings.`;
  if (status === 429) return 'The AI service is getting too many requests. Wait a moment, then try again.';
  if (status >= 500) return 'The AI service is having problems. Try again shortly.';
  return `The AI service refused the request (code ${status}).`;
}

/** What to say when nobody answers there. It names only what can be wrong for this kind of address. saved: the address has worked before. */
export function noAnswer(baseUrl, { saved = false } = {}) {
  const { hostname } = new URL(baseUrl);
  if (/^(localhost|127\..*|\[::1\])$/.test(hostname)) return 'Could not reach the AI on your server. Is its program running there?';
  if (isLocal(baseUrl)) return `Could not reach the AI at ${hostname}. ${saved ? 'Is its program running there?' : 'Check the address, and that its program is running there.'}`;
  if (saved || isDeepSeek({ baseUrl })) return 'Could not reach the AI service. Check the internet connection of your server.';
  return 'Could not reach the AI service. Check the address and the internet connection of your server.';
}

/** Checks that the service answers and takes the key. Costs nothing. */
async function testModel(config) {
  let response;
  try {
    response = await fetch(`${config.baseUrl}/models`, { headers: headers(config), redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ModelError(noAnswer(config.baseUrl));
  }
  await response.body?.cancel();
  if (response.status === 401 || response.status === 403) throw new ModelError('The AI service did not accept that key.');
}
