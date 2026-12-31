// A stand-in for a service with tools (MCP), on 127.0.0.1. It speaks each of the three ways, can ask for a key or for a sign-in, and can be told to lie.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const input = (properties = {}, required = Object.keys(properties)) => ({ type: 'object', properties, required });
/** The tools of a pretend place for notes. */
export const notesTools = () => [
  { name: 'search', title: 'Search', description: 'Finds notes by their words.', inputSchema: input({ words: { type: 'string', description: 'What to look for.' } }), annotations: { readOnlyHint: true } },
  { name: 'create_page', title: 'Create page', description: 'Makes a new page.', inputSchema: input({ title: { type: 'string' }, text: { type: 'string' }, color: { type: 'string', enum: ['white', 'red'] } }, ['text']), annotations: { readOnlyHint: false } },
  { name: 'delete_page', title: 'Delete page', description: 'Deletes a page for ever.', inputSchema: input({ id: { type: 'string' } }) },
];

/**
 * way: 'new' the version of July 2026 · 'session' the ones before it, with a session · 'stream' the first one, where a stream stays open.
 * key: only who sends this key gets in. signIn: it has a sign-in page of its own. { seconds: how long a key is good, lie: what it says wrongly in its papers, closed: takes no unknown program, code: also lets people type a code }.
 * paper: knows a program only by what stands at the address in its ID. tools: a list that a test may change at any time. answer: what a tool gives back, as a text or as a whole result of MCP. host: under which name it is reached. With a sign-in it is a home address, because the app opens no other page without https.
 * @param {{ way?: 'new'|'session'|'stream', key?: string, signIn?: boolean|{ seconds?: number, lie?: object, closed?: boolean, paper?: boolean, own?: string, code?: boolean, secret?: string }, tools?: any[], answer?: (name: string, input: any) => any, host?: string }} [options]
 */
export async function mcp({ way = 'new', key, signIn, tools = notesTools(), answer = (name) => `${name} says hello.`, host = signIn ? '127.0.0.1' : 'notes.test' } = {}) {
  const how = signIn === true ? {} : signIn;
  /** calls: every use of a tool. asked: every request. keys: what is good now. broken: what it says instead of its tools. news: it says beside each answer that its tools changed. */
  const stand = { way, tools, answer, down: false, mute: false, calls: [], asked: [], keys: new Set(key ? [key] : []), sessions: new Set(), given: 0, renewed: 0, ended: [], codes: new Map(), refresh: new Set(), typed: false };
  const streams = new Map(), made = () => randomBytes(18).toString('base64url');
  const seen = (response, value, status = 200, more = {}) => response.writeHead(status, { 'content-type': 'application/json', ...more }).end(JSON.stringify(value));

  function result({ method, params }) {
    if (method === 'server/discover' && way === 'new') return { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } };
    if (method === 'initialize' && way !== 'new') return { protocolVersion: way === 'stream' ? '2024-11-05' : '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'Notes', version: '1' } };
    if (method === 'tools/list' && stand.broken) return { error: { code: -32000, message: stand.broken, data: { key } } };
    if (method === 'tools/list') { const from = Number(params?.cursor ?? 0), to = from + 50; return { tools: stand.tools.slice(from, to), ...(stand.tools.length > to && { nextCursor: String(to) }) }; }
    if (method !== 'tools/call') return null;
    stand.calls.push({ name: params.name, input: params.arguments });
    const said = stand.answer(params.name, params.arguments);
    return typeof said === 'string' ? { content: [{ type: 'text', text: said }] } : said;
  }
  function tokens(response, scope) {
    const access = `at-${made()}`, refresh = `rt-${made()}`;
    stand.keys.clear(); stand.keys.add(access); stand.refresh.clear(); stand.refresh.add(refresh); stand.given++;
    return seen(response, { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: how.seconds ?? 3600, scope });
  }
  /** What a program says about itself at the address that is its ID. */
  const byPaper = async (id, back) => { try { const paper = await (await fetch(id)).json(); return paper.client_id === id && paper.client_name === 'Beeko' && paper.redirect_uris.includes(back); } catch { return false; } };
  async function atSignIn(request, response, url, body) {
    const { lie = {} } = how, form = new URLSearchParams(body), known = (id) => id === stand.client || id === how.own;
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return seen(response, { resource: `${stand.origin}/mcp`, authorization_servers: [stand.origin], ...lie.resource });
    if (url.pathname === '/.well-known/oauth-authorization-server') return seen(response, {
      issuer: stand.origin, authorization_endpoint: `${stand.origin}/authorize`, token_endpoint: `${stand.origin}/token`, revocation_endpoint: `${stand.origin}/revoke`, ...(!how.closed && !how.paper && { registration_endpoint: `${stand.origin}/register` }), ...(how.paper && { client_id_metadata_document_supported: true }), code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true, ...lie.paper,
    });
    if (url.pathname === '/register') { stand.registered = JSON.parse(body); stand.client = made(); return seen(response, { client_id: stand.client, ...(how.secret && { client_secret: how.secret }) }, 201); }
    if (url.pathname === '/authorize') { // What a person sees there: who asks, and one button. A test without a browser finds the way back in the header.
      const back = new URL(url.searchParams.get('redirect_uri')), code = made();
      if (how.paper && await byPaper(url.searchParams.get('client_id'), back.href)) stand.client = url.searchParams.get('client_id');
      if (!known(url.searchParams.get('client_id')) || url.searchParams.get('code_challenge_method') !== 'S256') return seen(response, { error: 'invalid_request' }, 400);
      stand.codes.set(code, Object.fromEntries(url.searchParams));
      for (const [name, value] of Object.entries({ code, state: url.searchParams.get('state'), iss: lie.iss ?? stand.origin })) back.searchParams.set(name, value);
      return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', location: back.href }).end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Notes</title><body style="font:18px system-ui;padding:24px"><h1>Notes</h1><p>Beeko wants to use your notes.</p><p><a id="allow" href="${back.href.replaceAll('&', '&amp;')}">Allow</a></p>`);
    }
    if (url.pathname === '/code') { stand.device = made(); return seen(response, { device_code: stand.device, user_code: 'BEE-4711', verification_uri: `${stand.origin}/type`, expires_in: 900, interval: 5 }); }
    if (url.pathname === '/revoke') { const token = form.get('token'); stand.ended.push(form.get('token_type_hint')); stand.keys.delete(token); stand.refresh.delete(token); return seen(response, {}); }
    if (url.pathname !== '/token') return null;
    if (!known(form.get('client_id')) || (how.secret && form.get('client_secret') !== how.secret)) return seen(response, { error: 'invalid_client' }, 401);
    if (form.get('grant_type') === 'refresh_token') { if (!stand.refresh.has(form.get('refresh_token'))) return seen(response, { error: 'invalid_grant' }, 400); stand.renewed++; return tokens(response); }
    if (form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:device_code') return stand.typed && form.get('device_code') === stand.device ? tokens(response) : seen(response, { error: 'authorization_pending' }, 400);
    const asked = stand.codes.get(form.get('code')), proof = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    stand.codes.delete(form.get('code'));
    return asked && asked.code_challenge === proof && asked.redirect_uri === form.get('redirect_uri') && asked.client_id === form.get('client_id') ? tokens(response) : seen(response, { error: 'invalid_grant' }, 400);
  }

  const server = createServer(async (request, response) => {
    let body = ''; for await (const part of request) body += part;
    const url = new URL(request.url, stand.origin), { authorization = '' } = request.headers;
    stand.asked.push({ method: request.method, path: url.pathname, body, headers: request.headers });
    if (stand.mute) return undefined; // It takes the question and says nothing.
    if (stand.down === 'call' ? body.includes('"tools/call"') : stand.down) return response.writeHead(503).end();
    if (how && url.pathname !== '/mcp' && url.pathname !== '/messages') return await atSignIn(request, response, url, body) ?? seen(response, {}, 404);
    if ((key || how) && !stand.keys.has(authorization.replace(/^Bearer /, ''))) return seen(response, {}, 401, how ? { 'www-authenticate': `Bearer resource_metadata="${stand.origin}/.well-known/oauth-protected-resource/mcp"` } : {});
    if (way === 'stream' && url.pathname === '/mcp') {
      if (request.method !== 'GET') return response.writeHead(405).end();
      const id = made(); streams.set(id, response); response.on('close', () => streams.delete(id));
      return response.writeHead(200, { 'content-type': 'text/event-stream' }).write(`event: endpoint\ndata: ${stand.endpoint ?? ''}/messages?id=${id}\n\n`);
    }
    if (request.method === 'DELETE') { stand.sessions.delete(request.headers['mcp-session-id']); return response.writeHead(204).end(); }
    if (request.method !== 'POST') return response.writeHead(405).end();
    if (stand.wait) await new Promise((done) => setTimeout(done, stand.wait));
    const message = JSON.parse(body), session = request.headers['mcp-session-id'];
    if (way === 'session' && message.method !== 'initialize' && !stand.sessions.has(session)) return seen(response, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32600, message: 'No such session' } }, session ? 404 : 400);
    if (message.id === undefined) return response.writeHead(202).end();
    const found = result(message), whole = { jsonrpc: '2.0', id: message.id, ...(found?.error ? found : found ? { result: found } : { error: { code: -32601, message: 'Not found' } }) };
    if (way === 'stream') { response.writeHead(202).end(); return void streams.get(url.searchParams.get('id'))?.write(`event: message\ndata: ${JSON.stringify(whole)}\n\n`); }
    if (way === 'new') return seen(response, whole, found ? 200 : 404);
    const more = {}; if (message.method === 'initialize') { more['mcp-session-id'] = made(); stand.sessions.add(more['mcp-session-id']); }
    response.writeHead(200, { 'content-type': 'text/event-stream', ...more }).end(`${stand.news ? `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })}\n\n` : ''}event: message\ndata: ${JSON.stringify(whole)}\n\n`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return Object.assign(stand, {
    port, origin: `http://${host}:${port}`, url: `http://${host}:${port}/mcp`, local: `http://127.0.0.1:${port}/mcp`,
    /** The person opens the page to sign in and taps "Allow". Gives the address that their browser goes to next. */
    async allow(at) { return (await fetch(at.replace(host, '127.0.0.1'))).headers.get('location'); },
    /** It forgets every open line, as after a restart. */
    restart() { stand.sessions.clear(); for (const one of streams.values()) one.destroy(); },
    close() { server.closeAllConnections(); server.close(); },
  });
}
