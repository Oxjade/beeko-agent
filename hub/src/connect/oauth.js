// Signing in at a connection in the web (OAuth 2.1 with PKCE, as MCP asks for it), or with a code that the person types there. The hub never sees the person's password.
import { createHash, randomBytes } from 'node:crypto';
import { PlainError } from '../checks.js';
import { no } from './common.js';
import { ask } from './net.js';

const SOON_MS = 60_000, OPEN_MS = 10 * 60_000, MOST_OPEN = 20;
const secret = () => randomBytes(32).toString('base64url');
const isWeb = (text, plain) => { const url = URL.parse(text); return Boolean(url && (url.protocol === 'https:' || (plain && url.protocol === 'http:'))); };

/** near: the host in the person's own network that they typed. Only this one may be there, and only it may do without https. */
const isNear = (address, near) => Boolean(near) && URL.parse(address)?.hostname === near;
async function json(address, { signal, net, near }) {
  const { status, text } = await ask(address, { signal, net, near: isNear(address, near), most: 200_000, headers: { accept: 'application/json' } });
  if (status !== 200) return null;
  try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : null; } catch { return null; }
}
/** The value of one word in a WWW-Authenticate header. */
const from = (challenge, word) => new RegExp(`(?:^|[\\s,])${word}="([^"]{1,2000})"`, 'i').exec(challenge ?? '')?.[1];
const wellKnown = (address, name) => { const url = new URL(address), path = url.pathname.replace(/\/$/, ''); return [`${url.origin}/.well-known/${name}${path}`, ...(path ? [`${url.origin}/.well-known/${name}`] : [])]; };

/** Where to sign in for this address. @returns {Promise<{ issuer: string, resource: string, scope?: string, authorize: string, token: string, register?: string, documents: boolean, says: boolean }>} */
export async function whereToSignIn(server, challenge, { signal, net = {}, near }) {
  const safe = (address) => isWeb(address, net.plain || isNear(address, near)), given = from(challenge, 'resource_metadata');
  let about = null;
  for (const address of [...(given && safe(given) ? [given] : []), ...wellKnown(server, 'oauth-protected-resource')]) if ((about = await json(address, { signal, net, near }))) break;
  // What the paper says must be about this server. Otherwise a stranger's server could get a key that opens another one.
  const resource = about?.resource ?? server, mine = new URL(server), its = URL.parse(resource);
  if (!its || its.origin !== mine.origin || !`${mine.pathname.replace(/\/$/, '')}/`.startsWith(`${its.pathname.replace(/\/$/, '')}/`)) no('This connection sends you to sign in for another address. Beeko does not do that.');
  const issuer = about?.authorization_servers?.[0] ?? mine.origin; // Servers from before June 2025 have no paper and sign in at their own address.
  if (!safe(issuer)) no('This connection does not say where to sign in.');
  const url = new URL(issuer), path = url.pathname.replace(/\/$/, '');
  const papers = path ? [`${url.origin}/.well-known/oauth-authorization-server${path}`, `${url.origin}/.well-known/openid-configuration${path}`, `${url.origin}${path}/.well-known/openid-configuration`] : [`${url.origin}/.well-known/oauth-authorization-server`, `${url.origin}/.well-known/openid-configuration`];
  let paper = null;
  for (const address of papers) if ((paper = await json(address, { signal, net, near }))) break;
  if (!paper) no('This connection does not say how to sign in.');
  const same = (one, other) => one === other || (new URL(one).href === new URL(other).href && !path); // "https://a.org" and "https://a.org/" are written both ways.
  if (!URL.parse(paper.issuer) || !same(paper.issuer, issuer)) no('The sign-in page of this connection says that it is another one. Beeko stopped there.');
  if (!paper.code_challenge_methods_supported?.includes('S256')) no('The sign-in of this connection is not safe enough (it has no PKCE).');
  for (const name of ['authorization_endpoint', 'token_endpoint']) if (!safe(paper[name])) no('The sign-in page of this connection has no safe address.');
  // A service could show the real sign-in page of another one, and have the key sent to itself. That fails when the page says who it is in its answer, or when both are at one place.
  const says = paper.authorization_response_iss_parameter_supported === true, [page, keys] = [paper.authorization_endpoint, paper.token_endpoint].map((address) => new URL(address).hostname);
  if (!says && page !== keys && !page.endsWith(`.${keys}`) && !keys.endsWith(`.${page}`)) no(`You would sign in at ${page}, but the key would go to ${keys}. Beeko does not do that. Use a key instead, if you can make one there.`);
  const ends = safe(paper.revocation_endpoint) && new URL(paper.revocation_endpoint).origin === new URL(paper.token_endpoint).origin; // A key goes to no place but the one that gave it.
  return {
    issuer: paper.issuer, resource, scope: from(challenge, 'scope') ?? about?.scopes_supported?.join(' '), authorize: paper.authorization_endpoint, token: paper.token_endpoint,
    ...(safe(paper.registration_endpoint) && { register: paper.registration_endpoint }), ...(ends && { end: paper.revocation_endpoint }), documents: paper.client_id_metadata_document_supported === true, says,
    ...(near && { near }), ...(paper.token_endpoint_auth_methods_supported && !paper.token_endpoint_auth_methods_supported.includes('client_secret_post') && { basic: true }), // How this service wants the secret of a program.
  };
}

/** What a sign-in service has to know about Beeko. */
export const aboutMe = (back) => ({ client_name: 'Beeko', redirect_uris: [back], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', application_type: /^https:/.test(back) ? 'web' : 'native' });

/** Gives Beeko a name at the sign-in service. known: { issuer, id, secret, back } from before. own: { id, secret } that the person made there. paper: the web address where Beeko says who it is. The service has to reach it, so a name that it gives itself comes first. */
async function clientFor(place, { known, own, paper, back, signal, net }) {
  if (own) return { issuer: place.issuer, id: own.id, back, ...(own.secret && { secret: own.secret }) };
  if (known?.issuer === place.issuer && known.back === back) return known;
  if (!place.register && place.documents && paper) return { issuer: place.issuer, id: paper, back };
  if (!place.register) no('This connection wants an ID that you make there first. Enter it under "Client ID".');
  const { status, text } = await ask(place.register, {
    method: 'POST', signal, net, near: isNear(place.register, place.near), headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ ...aboutMe(back), ...(place.scope && { scope: place.scope }) }),
  });
  let made; try { made = JSON.parse(text); } catch {}
  if (status >= 300 || typeof made?.client_id !== 'string') no('This connection did not accept Beeko. It may allow only programs that it knows.');
  return { issuer: place.issuer, id: made.client_id, back, ...(made.client_secret && { secret: made.client_secret }) };
}

/** One question to the page that gives the keys. error: its short word for what is wrong. */
async function form(address, place, client, fields, { signal, net }) {
  const hidden = client.secret && place.basic ? { authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64')}` } : null;
  const { status, text } = await ask(address, {
    method: 'POST', signal, net, near: isNear(address, place.near), most: 200_000, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', ...hidden },
    body: new URLSearchParams({ ...fields, ...(place.resource && { resource: place.resource }), ...(!hidden && { client_id: client.id, ...(client.secret && { client_secret: client.secret }) }) }).toString(),
  });
  let got; try { got = JSON.parse(text); } catch {}
  return { status, got: got && typeof got === 'object' ? got : {} };
}
async function tokens(place, client, fields, { signal, net, now }) {
  const { status, got } = await form(place.token, place, client, fields, { signal, net });
  if (status !== 200 || typeof got.access_token !== 'string') throw Object.assign(new PlainError('The sign-in did not work. Try again.'), { error: got.error, gone: got.error === 'invalid_grant' || status === 401 });
  return { access: got.access_token, ...(got.refresh_token && { refresh: got.refresh_token }), until: now + (Number(got.expires_in) || 3600) * 1000 };
}

/** Sign-ins that are open now, and fresh tokens for those that are done. save(id, auth, keep) puts { client, place, tokens } into connections.json. keep: what the one who began it wants to have back, with nothing the first time a token is only made new. */
export class SignIns {
  #open = new Map(); #busy = new Map(); #codes = new Map();
  constructor({ net, clock, save }) { Object.assign(this, { net, clock, save }); }
  /** @param {string} id of the connection @param {{ server?: string, challenge?: string, near?: string, place?: any, back: string, own?: any, known?: any, paper?: string, keep?: any }} how   back: where the browser comes back to. place: a service that is known already
   *  @returns {Promise<string>} the address for the browser of the phone */
  async begin(id, { server, challenge, near, place, back, own, paper, known, keep }, signal) {
    place ??= await whereToSignIn(server, challenge, { signal, net: this.net, near });
    const client = await clientFor(place, { known, own, paper, back, signal, net: this.net }), state = secret(), proof = secret();
    for (const [other, one] of this.#open) if (one.id === id || one.until < this.clock.now()) this.#open.delete(other);
    if (this.#open.size >= MOST_OPEN) this.#open.delete(this.#open.keys().next().value);
    this.#open.set(state, { id, place, client, back, proof, keep, until: this.clock.now() + OPEN_MS });
    const url = new URL(place.authorize);
    for (const [name, value] of Object.entries({ response_type: 'code', client_id: client.id, redirect_uri: back, state, code_challenge: createHash('sha256').update(proof).digest('base64url'), code_challenge_method: 'S256', ...(place.resource && { resource: place.resource }), ...(place.scope && { scope: place.scope }), ...place.more })) url.searchParams.set(name, value);
    return url.href;
  }
  /** The browser came back with these fields. Each state works once. @returns {Promise<string>} the id of the connection */
  async finish({ state, code, iss, error }, signal) {
    const one = this.#open.get(state);
    this.#open.delete(state);
    if (!one || one.until < this.clock.now()) no('This sign-in is over. Start it again in the app.');
    if (iss !== undefined ? iss !== one.place.issuer : one.place.says) no('The answer came from another sign-in page. Beeko stopped there.');
    if (error || !code) no(error === 'access_denied' ? 'You did not allow it there.' : 'The sign-in did not work. Try again.');
    const got = await tokens(one.place, one.client, { grant_type: 'authorization_code', code, redirect_uri: one.back, code_verifier: one.proof }, { signal, net: this.net, now: this.clock.now() });
    await this.save(one.id, { client: one.client, place: one.place, tokens: got }, one.keep);
    return one.id;
  }

  /** For services that know Beeko and let the person type a short code on their page (RFC 8628). It needs no address of this server. place: { code, token, scope }.
   *  @returns {Promise<{ url: string, code: string }>} where to type which code. When it was typed, save() gets the keys. */
  async beginCode(id, { place, client, keep }, signal) {
    const { status, got } = await form(place.code, place, client, { scope: place.scope }, { signal, net: this.net }), url = got.verification_uri ?? got.verification_url;
    if (status !== 200 || typeof got.device_code !== 'string' || typeof got.user_code !== 'string' || !isWeb(url, this.net.plain)) no('The sign-in did not work. Try again.');
    this.clock.cancel(this.#codes.get(id));
    const until = this.clock.now() + Math.min(Number(got.expires_in) || 900, 1800) * 1000;
    let pause = Math.max(Number(got.interval) || 5, 1) * 1000;
    const look = async () => {
      this.#codes.delete(id);
      try {
        const fresh = await tokens(place, client, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: got.device_code }, { signal: AbortSignal.timeout(20_000), net: this.net, now: this.clock.now() });
        await this.save(id, { client, place, tokens: fresh }, keep);
      } catch (error) {
        if (error.error === 'slow_down') pause += 5000;
        else if (error.error && error.error !== 'authorization_pending') return; // The person said no there, or took too long.
        else if (!(error instanceof PlainError)) return void console.error('Could not finish a sign-in:', error.message);
        if (this.clock.now() + pause < until) this.#codes.set(id, this.clock.later(look, pause));
      }
    };
    this.#codes.set(id, this.clock.later(look, pause));
    return { url, code: got.user_code };
  }

  /** The present access token, made new a minute before it ends. Two calls at once share one request, because a refresh token may work only once. */
  async token(id, auth) {
    if (!auth?.tokens) return null;
    if (auth.tokens.until - this.clock.now() > SOON_MS || !auth.tokens.refresh) return auth.tokens.access;
    if (!this.#busy.has(id)) this.#busy.set(id, tokens(auth.place, auth.client, { grant_type: 'refresh_token', refresh_token: auth.tokens.refresh }, { signal: AbortSignal.timeout(20_000), net: this.net, now: this.clock.now() })
      .then(async (got) => { await this.save(id, { ...auth, tokens: { refresh: auth.tokens.refresh, ...got } }); return got.access; })
      .catch((error) => { if (error.gone || auth.tokens.until < this.clock.now()) throw error; return auth.tokens.access; }) // It is still good for a moment.
      .finally(() => this.#busy.delete(id)));
    return this.#busy.get(id);
  }
  /** The person disconnected it. The service hears that these keys are over, when it has a place for that. What is stored here is gone in any case. */
  async end({ place, client, tokens: had } = {}) {
    if (!place?.end || !had) return;
    for (const [kind, token] of [['refresh_token', had.refresh], ['access_token', had.access]]) if (token) await form(place.end, place, client, { token, token_type_hint: kind }, { signal: AbortSignal.timeout(8000), net: this.net }).catch(() => {});
  }
  close() { for (const timer of this.#codes.values()) this.clock.cancel(timer); this.#codes.clear(); }
}
