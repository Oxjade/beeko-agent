// A small client for MCP servers: programs on this server (stdio) and addresses in the web (streamable HTTP).
// Speaks the version of 28 July 2026 and the ones before it, which begin with "initialize", down to the first one, where a stream stays open. Only tools are used, no sampling, no roots, no pages of the server.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { PlainError } from '../checks.js';
import { ask as request } from './net.js';

const NOW = '2026-07-28', BEFORE = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MODERN = new Set([-32020, -32021, -32022]); // Errors that only a server of the new kind gives.
const ME = { name: 'Beeko', version: '1' };
const MOST_BYTES = 4_000_000, MOST_STREAM = 16_000_000, MOST_TOOLS = 200, MOST_PAGES = 20;
const no = (text) => { throw new PlainError(text); };
/** A service says by itself that its tools are not what they were. */
const isNews = (message) => message?.method === 'notifications/tools/list_changed';

/** The server wants the person to sign in. challenge: its WWW-Authenticate header. */
export class SignInNeeded extends PlainError { constructor(challenge = '') { super('This connection needs you to sign in again.'); this.challenge = challenge; } }
class RpcError extends Error { constructor({ code, message, data }) { super(String(message).slice(0, 500)); this.code = code; this.data = data; } }

// ---- A program on this server ----

/** command and args are never given to a shell. env: only what this program needs, never the environment of the hub. */
export class Program {
  #open = new Map(); #child = null;
  constructor({ command, args = [], cwd, env = {} }) { this.how = { command, args, cwd, env }; }
  #start() {
    const { command, args, cwd, env } = this.how;
    const child = this.#child = spawn(command, args, { cwd, env: { PATH: process.env.PATH, LANG: 'C.UTF-8', ...env }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const words = new StringDecoder('utf8');
    let rest = '';
    const end = (why) => { if (this.#child !== child) return; this.#child = null; child.kill(); for (const { fail } of this.#open.values()) fail(new PlainError(why)); this.#open.clear(); };
    child.on('error', () => end('The program of this connection does not start.'));
    child.on('exit', () => end('The program of this connection stopped.'));
    child.stdin.on('error', () => {}); // It ended before it read everything. "exit" says so.
    child.stdout.on('data', (part) => {
      rest += words.write(part);
      if (rest.length > MOST_BYTES) return end('The program of this connection sent too much at once.');
      const lines = rest.split('\n');
      rest = lines.pop();
      for (const line of lines) this.#read(line);
    });
  }
  #read(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; } // Some programs print greetings here.
    if (message?.method && message.id !== undefined) return this.#write({ jsonrpc: '2.0', id: message.id, ...(message.method === 'ping' ? { result: {} } : { error: { code: -32601, message: 'Not supported' } }) }); // Older servers ask back.
    if (isNews(message)) return this.onNews?.();
    const waiting = this.#open.get(message?.id);
    if (!waiting) return;
    this.#open.delete(message.id);
    if (message.error) waiting.fail(new RpcError(message.error)); else waiting.done(message.result);
  }
  #write(message) { this.#child?.stdin.write(`${JSON.stringify(message)}\n`); }
  /** True while it runs. A program that ended begins again, so its version is asked for again. */
  get alive() { return Boolean(this.#child); }
  send(message, { signal }) {
    if (!this.#child) this.#start();
    if (message.id === undefined) return Promise.resolve(this.#write(message));
    return new Promise((resolve, reject) => {
      const stop = () => { this.#open.delete(message.id); this.#write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: message.id } }); reject(signal.reason); };
      const over = (fn) => (value) => { signal.removeEventListener('abort', stop); fn(value); };
      if (signal.aborted) return reject(signal.reason);
      signal.addEventListener('abort', stop, { once: true });
      this.#open.set(message.id, { done: over(resolve), fail: over(reject) });
      this.#write(message);
    });
  }
  forget() { return false; }
  close() {
    const child = this.#child;
    if (!child) return;
    child.stdin.end(); // The polite way comes first.
    for (const [ms, name] of [[1500, 'SIGTERM'], [4000, 'SIGKILL']]) setTimeout(() => { if (child.exitCode === null) child.kill(name); }, ms).unref();
  }
}

// ---- An address in the web ----

/** token() gives the present access token or nothing. net: { allowed, resolve, plain } as in web.js. */
export class Address {
  alive = true; session = null; #stream = null;
  constructor({ url, token = async () => null, headers: own = {}, near = false, net }) { Object.assign(this, { url, token, own, near, net }); }
  async #headers() { const token = await this.token(); return { ...this.own, ...(token && { authorization: `Bearer ${token}` }) }; }
  async send(message, { signal, headers = {} }) {
    if (this.#stream) return this.#onStream(message, signal);
    const { status, headers: got, text } = await request(this.url, {
      method: 'POST', body: JSON.stringify(message), signal, near: this.near, net: this.net, most: MOST_BYTES,
      until: (words) => answerIn(words, message.id) !== undefined, // An answer may come on a stream that stays open.
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(this.session && { 'mcp-session-id': this.session }), ...await this.#headers(), ...headers },
    });
    if (got['mcp-session-id'] && !headers['mcp-method']) this.session = got['mcp-session-id'];
    wantsSignIn(status, got);
    if (text?.includes('notifications/tools/list_changed') && eventsIn(text).some(isNews)) this.onNews?.();
    if (message.id === undefined) return undefined;
    const answer = answerIn(text, message.id);
    if (answer?.error) throw Object.assign(new RpcError(answer.error), { status });
    if (answer) { this.alive = true; return answer.result; }
    throw Object.assign(new PlainError(status >= 300 && status < 400 ? 'This address leads to another one. Enter that one.' : status < 300 ? 'There is no MCP at this address. The service tells you its address for MCP.' : saysOf(status)), { status });
  }

  /** The way of 2024: one stream stays open and first names the address for the questions. True when this server speaks like that. */
  async older(signal) {
    const stop = new AbortController(), waiting = new Map(), named = Promise.withResolvers(), headers = await this.#headers();
    let read = 0;
    const over = (error) => {
      if (this.#stream?.waiting === waiting) { this.#stream = null; this.alive = false; }
      named.reject(error); for (const { reject } of waiting.values()) reject(error); waiting.clear();
    };
    const take = (text) => {
      for (let end; (end = /\r?\n\r?\n/.exec(text.slice(read))); read += end.index + end[0].length) {
        const event = text.slice(read, read + end.index);
        if (/^event: ?endpoint\r?$/m.test(event)) { named.resolve(dataOf(event)); continue; }
        let message; try { message = JSON.parse(dataOf(event)); } catch { continue; }
        if (isNews(message)) this.onNews?.();
        const one = message?.method ? null : waiting.get(message?.id);
        if (one) { waiting.delete(message.id); if (message.error) one.reject(new RpcError(message.error)); else one.resolve(message.result); }
      }
      return false;
    };
    request(this.url, { signal: stop.signal, near: this.near, net: this.net, most: MOST_STREAM, until: take, headers: { accept: 'text/event-stream', ...headers } })
      .then(({ status, headers: got }) => { wantsSignIn(status, got); throw new PlainError('This connection ended its line.'); }).catch(over);
    const late = () => { over(signal.reason); stop.abort(); };
    signal.addEventListener('abort', late, { once: true });
    let place;
    try { place = new URL(await named.promise, this.url); } catch (error) { stop.abort(); if (error instanceof SignInNeeded) throw error; return false; } finally { signal.removeEventListener('abort', late); }
    // The key goes to this address too, so it has to be the same server.
    if (place.origin !== new URL(this.url).origin) { stop.abort(); no('This connection sends your key to another address. Beeko does not do that.'); }
    this.#stream = { at: place.href, waiting, stop }; this.alive = true;
    return true;
  }
  async #onStream(message, signal) {
    const { at, waiting } = this.#stream, answer = Promise.withResolvers(), late = () => answer.reject(signal.reason);
    answer.promise.catch(() => {}); // It may fail before anybody waits for it.
    if (message.id !== undefined) waiting.set(message.id, answer);
    signal.addEventListener('abort', late, { once: true });
    try {
      const { status, headers } = await request(at, { method: 'POST', body: JSON.stringify(message), signal, near: this.near, net: this.net, most: MOST_BYTES, headers: { 'content-type': 'application/json', ...await this.#headers() } });
      wantsSignIn(status, headers);
      if (status >= 300) throw Object.assign(new PlainError(saysOf(status)), { status });
      return message.id === undefined ? undefined : await answer.promise;
    } finally { waiting.delete(message.id); signal.removeEventListener('abort', late); }
  }

  /** The server does not know this line any more, such as after a restart. */
  forget() { const had = this.session || this.#stream; this.#stream?.stop.abort(); this.session = this.#stream = null; return Boolean(had); }
  close() {
    this.#stream?.stop.abort();
    if (this.session) this.#headers().then((headers) => request(this.url, { method: 'DELETE', near: this.near, net: this.net, signal: AbortSignal.timeout(3000), headers: { ...headers, 'mcp-session-id': this.session } })).catch(() => {});
  }
}
function wantsSignIn(status, headers) { if (status === 401 || (status === 403 && /insufficient_scope/.test(headers['www-authenticate'] ?? ''))) throw new SignInNeeded(headers['www-authenticate']); }
/** What a number of the web means, for a person. */
const saysOf = (status) => (status >= 500 ? `It has trouble on its own side (error ${status}).` : { 404: 'There is nothing at this address.', 410: 'There is nothing at this address any more.', 429: 'It was asked too often. Wait a while, then try again.' }[status] ?? `This connection answered with error ${status}.`);
const dataOf = (event) => event.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
const eventsIn = (text) => text.split(/\r?\n\r?\n/).flatMap((event) => { try { return JSON.parse(dataOf(event)); } catch { return []; } });
/** The answer to this request, from plain JSON or from events. */
function answerIn(text, id) {
  const fits = (words) => { try { const value = JSON.parse(words); return [value].flat().find((item) => item?.id === id && !item.method); } catch { return undefined; } };
  if (/^\s*[{[]/.test(text)) return fits(text);
  for (const event of text.split(/\r?\n\r?\n/)) {
    const found = fits(dataOf(event));
    if (found) return found;
  }
  return undefined;
}

// ---- Values that the new version wants in the headers too ----

const plain = (text) => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(text) && !/^=\?base64\?.*\?=$/.test(text) ? text : `=?base64?${Buffer.from(text).toString('base64')}?=`);
/** The header names that a tool asks for, as [name, path], or null when it asks in a way that is not allowed. */
function wanted(schema, path = [], found = [], open = true) {
  if (!schema || typeof schema !== 'object') return found;
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'x-mcp-header') {
      const fine = open && path.length && typeof value === 'string' && /^[!#$%&'*+\-.^_`|~\w]+$/.test(value) && ['string', 'integer', 'boolean'].includes(schema.type);
      if (!fine || found.some(([name]) => name.toLowerCase() === value.toLowerCase())) return null;
      found.push([value, path]);
    } else if (key === 'properties' && value && typeof value === 'object') {
      for (const [name, inner] of Object.entries(value)) if (!wanted(inner, [...path, name], found, open)) return null;
    } else if (value && typeof value === 'object' && !wanted(value, path, found, false)) return null;
  }
  return found;
}

// ---- The client ----

const sorted = (value) => (Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value);
/** Everything a tool says about itself. When one letter changes, it is another tool. */
export const printOf = ({ name, title, description, inputSchema, annotations }) => createHash('sha256').update(JSON.stringify(sorted({ name, title, description, inputSchema, annotations }))).digest('base64url').slice(0, 22);

const seen = (text, most) => String(text ?? '').replace(/[^\P{C}\n\t]|[\u115F\u1160\u2800\u3164\uFFA0\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu, '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, most);
const KIND = { string: 'text', integer: 'whole number', number: 'number', boolean: 'true or false' };
const MOST_WORDS = 1000, MOST_ASKED = 3000;
/** What a tool says about itself, for the person who agrees to it and, letter for letter the same, for the AI. Signs that nobody can see are gone. */
export function textOf({ description, inputSchema: { properties = {}, required = [] } }) {
  const kind = (rule) => (Array.isArray(rule?.enum) ? `one of ${rule.enum.slice(0, 100).map((one) => (typeof one === 'object' ? JSON.stringify(one) : one)).join(', ')}` : rule?.type === 'array' && KIND[rule.items?.type] ? `list of ${KIND[rule.items.type]}` : KIND[rule?.type] ?? `as this schema: ${JSON.stringify(rule)}`);
  const asked = Object.entries(properties).map(([name, rule]) => `- ${name} (${kind(rule)}${[].concat(required).includes(name) ? ', needed' : ''})${rule?.description && KIND[rule.type] ? `: ${seen(rule.description, 300).replace(/\n/g, ' ')}` : ''}`);
  return [seen(description, MOST_WORDS), seen(asked.join('\n'), MOST_ASKED)].filter(Boolean).join('\n');
}

/** Whether a tool can be shown and used. A service may write anything here, and one odd tool must not take all the others away. Two with one name are one thing for the person, so only the first counts. */
function fits(tool, index, all) {
  try {
    const { name, inputSchema: { type, properties = {}, required = [] } } = tool;
    return typeof name === 'string' && /^[\w.-]{1,128}$/.test(name) && name !== '__proto__' && all.findIndex((other) => other?.name === name) === index
      && type === 'object' && properties !== null && typeof properties === 'object' && !Array.isArray(properties) && Array.isArray(required) && Boolean(wanted(tool.inputSchema) && printOf(tool) && textOf(tool) !== null);
  } catch { return false; } // Such as one with more layers than anybody can read.
}

export class McpClient {
  #id = 0; #modern = null; #version = NOW;
  /** @param {Program|Address} line */
  constructor(line) { this.line = line; this.about = {}; line.onNews = () => this.onNews(); }
  /** The service said that its tools changed. */ onNews = () => {};

  async #rpc(method, params = {}, { signal, headers }) {
    const id = ++this.#id;
    if (!this.#modern) return this.line.send({ jsonrpc: '2.0', id, method, params }, { signal, headers: this.#version !== NOW ? { 'mcp-protocol-version': this.#version } : {} });
    const _meta = { 'io.modelcontextprotocol/protocolVersion': NOW, 'io.modelcontextprotocol/clientInfo': ME, 'io.modelcontextprotocol/clientCapabilities': {} };
    return this.line.send({ jsonrpc: '2.0', id, method, params: { ...params, _meta } }, { signal, headers: { 'mcp-protocol-version': NOW, 'mcp-method': method, ...headers } });
  }
  /** Finds out how this server speaks. */
  async open(signal) {
    if (this.#modern !== null && this.line.alive) return;
    this.#modern = true; this.#version = NOW;
    try {
      const found = await this.#rpc('server/discover', {}, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
      if (!found?.supportedVersions?.includes(NOW)) throw new Error('older');
      this.about = { ...found._meta?.['io.modelcontextprotocol/serverInfo'], instructions: found.instructions, version: NOW };
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof SignInNeeded || (MODERN.has(error.code) && !error.data?.supported?.some((version) => BEFORE.includes(version))) || ['ENOTFOUND', 'ECONNREFUSED'].includes(error.why)) { this.#modern = null; throw error; }
    }
    this.#modern = false;
    try {
      const hello = () => this.#rpc('initialize', { protocolVersion: BEFORE[0], capabilities: {}, clientInfo: ME }, { signal });
      const { protocolVersion, serverInfo, instructions } = await hello().catch(async (error) => { if ([400, 404, 405].includes(error.status) && await this.line.older?.(signal)) return hello(); throw error; });
      if (!BEFORE.includes(protocolVersion)) no('This connection speaks a version that Beeko does not know.');
      this.#version = protocolVersion;
      this.about = { ...serverInfo, instructions, version: protocolVersion };
      await this.line.send({ jsonrpc: '2.0', method: 'notifications/initialized' }, { signal, headers: { 'mcp-protocol-version': protocolVersion } });
    } catch (error) { this.#modern = null; throw error; }
  }
  /** Does this on the open line, and once more on a new one when the server has forgotten the old one. It did nothing then, because it did not know who asked. */
  async #steady(signal, work) {
    await this.open(signal);
    try { return await work(); } catch (error) {
      if (![400, 404].includes(error.status) || !this.line.forget()) throw error;
      this.#modern = null;
      await this.open(signal);
      return work();
    }
  }
  /** All tools, in the order of the server. Those that cannot be used safely are left out. */
  async tools(signal) {
    try { return await this.#steady(signal, () => this.#tools(signal)); } catch (error) { throw error instanceof RpcError ? new PlainError('This service did not say which tools it has.') : error; } // Its own words may repeat the key.
  }
  async #tools(signal) {
    const all = [];
    for (let cursor, page = 0; page < MOST_PAGES; page++) {
      const { tools, nextCursor } = await this.#rpc('tools/list', cursor ? { cursor } : {}, { signal }) ?? {};
      if (Array.isArray(tools)) all.push(...tools);
      cursor = nextCursor;
      if (!cursor || all.length >= MOST_TOOLS) break;
    }
    return all.filter(fits).slice(0, MOST_TOOLS);
  }
  /** Calls a tool. tool: as tools() gave it. @returns {Promise<{ ok: boolean, text: string, pictures: { type: string, data: string }[] }>} */
  async call(tool, args, signal) {
    try { return await this.#steady(signal, () => this.#call(tool, args, signal)); } catch (error) {
      if (error instanceof RpcError) return { ok: false, text: `The connection refused this: ${error.message}`, pictures: [] };
      throw error;
    }
  }
  async #call(tool, args, signal) {
    const values = wanted(tool.inputSchema).map(([name, path]) => [`mcp-param-${name.toLowerCase()}`, path.reduce((value, key) => value?.[key], args)]).filter(([, value]) => value !== undefined && value !== null);
    const headers = { 'mcp-name': plain(tool.name), ...Object.fromEntries(values.map(([name, value]) => [name, plain(String(value))])) };
    const result = await this.#rpc('tools/call', { name: tool.name, arguments: args }, { signal, headers });
    if (result?.resultType === 'input_required') return { ok: false, text: 'This tool wants to ask the person something by itself. Beeko does not support that yet.', pictures: [] };
    const parts = Array.isArray(result?.content) ? result.content : [];
    const words = parts.map((part) => (part.type === 'text' ? part.text : part.type === 'resource' ? part.resource?.text ?? `(a file: ${part.resource?.uri})` : part.type === 'resource_link' ? `${part.name ?? ''} (${part.uri})` : part.type === 'image' ? '(a picture)' : `(${part.type})`)).filter(Boolean).join('\n');
    return { ok: !result?.isError, text: words || (result?.structuredContent !== undefined ? JSON.stringify(result.structuredContent, null, 1) : '(no text)'), pictures: parts.filter((part) => part.type === 'image' && typeof part.data === 'string').map(({ mimeType, data }) => ({ type: mimeType, data })) };
  }
  close() { this.line.close(); }
}
