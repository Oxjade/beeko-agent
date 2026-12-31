// The same as model.js, in Ollama's own format.
import { wordsOnly } from './context.js';
import { Answer, ModelError, parsePart } from './model.js';

/** @typedef {import('./model.js').Request} Request */
/** @typedef {import('./model.js').Reply} Reply */
/** @typedef {import('./store.js').ModelConfig} ModelConfig */

const MAX_CONTEXT = 32_768;

/** Asks an address on the home network whether it is Ollama. @param {string} baseUrl with or without /v1 @returns {Promise<string|null>} the address without /v1, or null */
export async function findOllama(baseUrl) {
  const address = baseUrl.replace(/\/v1$/, '');
  try {
    const response = await fetch(`${address}/api/version`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    return response.ok && (await response.json()).version ? address : null;
  } catch {
    return null;
  }
}

/** What this model can do, from /api/show. @param {string} baseUrl @param {string} model
 *  @returns {Promise<Pick<ModelConfig, 'kind'|'tools'|'images'|'context'|'cannot'|'note'>>} Throws a ModelError when the model is not there. */
export async function describeOllama(baseUrl, model) {
  let response;
  try {
    response = await fetch(`${baseUrl}/api/show`, { method: 'POST', body: JSON.stringify({ model }), redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ModelError('Could not reach Ollama. Check that it is running.');
  }
  if (!response.ok) throw new ModelError(`Ollama has no model called "${model}". Download it first with: ollama pull ${model}`);
  const { capabilities = [], model_info: info = {} } = await response.json();
  const length = Object.entries(info).find(([name]) => name.endsWith('.context_length'))?.[1] ?? 16_384;
  return {
    kind: 'ollama', context: Math.min(length, 16_384), images: capabilities.includes('vision'),
    tools: capabilities.includes('tools') ? 'native' : 'text', cannot: capabilities.includes('thinking') ? {} : { thinking: true },
    ...(length < 8000 && { note: 'This model can only hold a short conversation. Tools may not work well.' }),
  };
}

function toOllama({ role, content, name, tool_calls: calls }) {
  if (role === 'tool') return { role, tool_name: name, content };
  const pieces = Array.isArray(content) ? content : [{ text: content }];
  const images = pieces.filter((piece) => piece.image_url).map((piece) => piece.image_url.url.split(',')[1]);
  return {
    role, content: pieces.filter((piece) => piece.text).map((piece) => piece.text).join('\n\n'), ...(images.length && { images }),
    ...(calls && { tool_calls: calls.map((call) => ({ function: { name: call.function.name, arguments: JSON.parse(call.function.arguments) } })) }),
  };
}

/** The body for /api/chat. Ollama has no tool_choice, so the last round goes without tools. @param {ModelConfig} config @param {Request} request */
export function ollamaBody(config, { messages, tools, toolChoice, thinking, maxTokens = 4096 }) {
  const context = Math.min(config.context || 16_384, MAX_CONTEXT);
  return {
    model: config.model,
    messages: messages.map((message) => toOllama(config.images || typeof message.content === 'string' ? message : { ...message, content: wordsOnly(message.content) })),
    ...(tools?.length && toolChoice !== 'none' && { tools }), stream: true, ...(!config.cannot.thinking && { think: thinking }),
    keep_alive: '15m', options: { num_ctx: context, num_predict: Math.min(maxTokens, Math.floor(context / 4)) },
  };
}

/** Reads the answer, one JSON object per line. Calls beat() for each one that carries something, for the silence timer. @param {ReadableStream} body @param {Request} request @param {() => void} beat @returns {Promise<Reply>} */
export function readOllama(body, request, beat) {
  const answer = new Answer(request, beat);
  let index = 0;
  return answer.read(body, (line) => {
    if (!line.trim()) return false;
    const { message, done, done_reason: finish, prompt_eval_count: input = 0, eval_count: output = 0 } = parsePart(line);
    // Its calls arrive whole and without a number, so each one gets its own.
    if (message && answer.add({ text: message.content, reasoning: message.thinking, calls: message.tool_calls?.map((call) => ({ ...call, index: index++ })) })) return true;
    if (!done) return false;
    answer.usage = { input, cached: 0, output };
    return answer.finish = finish || 'stop';
  });
}
