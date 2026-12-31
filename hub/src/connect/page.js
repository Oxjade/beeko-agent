// What the phones see of the connections: no password, no token, and no address with a key in it.
import { called } from '../name.js';
import { keyOf } from '../allow.js';
import { known, tested } from './catalogue.js';

/** Letters for what all tools say about themselves. With very many tools each gets less, so that the message stays small. */
const ROOM = 150_000;

/** @param {import('./index.js').Connections} connections */
export function shown(connections) {
  const all = connections.all(), most = Math.floor(ROOM / Math.max(1, all.reduce((sum, { tools = {} }) => sum + Object.keys(tools).length, 0)));
  const always = new Map(connections.parts.store.allowed().map(({ key, id }) => [key, id])), silent = (id) => connections.silent.get(id);
  const short = (text = '') => (text.length > most ? `${text.slice(0, most)} [...]` : text);
  return all.map((one) => ({
    id: one.id, kind: one.kind, name: one.name, may: one.may, text: one.kind === 'mail' ? one.config.address : one.config.url ? new URL(one.config.url).host : `A program on ${called(connections.parts.name)}`,
    ...(one.problem ? { problem: one.problem } : silent(one.id) && { away: silent(one.id) }), ...(one.from && { asks: known.find(({ id }) => id === one.from)?.asks ?? [] }),
    ...(one.tools && { tools: Object.entries(one.tools).map(([name, { state, off, reads, does = reads ? 'reads' : 'changes', odd, text, title, was, print }]) => {
      const saved = state === 'ok' && always.get(keyOf({ kind: 'tool', values: [one.id, name, print] }));
      return { name, title: title ?? name, ...(was && { was: short(was) }), text: short(text), state, reads: Boolean(reads), does, on: !off && state !== 'taken', ...(odd && { odd: true }), ...(saved && { always: saved }) };
    }) }),
  }));
}

/** Where a browser comes back to after a sign-in, or nothing while this server has no address with HTTPS. @param {import('../server.js').Parts} parts */
export const backTo = (parts) => parts.back('/connected') || undefined;

/** The same while there is no such address. Services let a program come back to "localhost". On a phone nobody answers there, so the person brings the address of that page back to the app by hand. Whoever sits at the server itself is done at once. */
export const byHand = (parts) => `http://localhost:${URL.parse(parts.machines?.address?.() ?? '')?.port || 4747}/connected`;

/** Where Beeko says who it is, for services that know a program by such a page. @param {import('../server.js').Parts} parts */
export const paperOf = (parts) => backTo(parts) && `${backTo(parts)}/program.json`;

/** Tells one phone, or all of them. What each tool looked like stays with the phone, so that a yes counts only for what it showed. */
export function tell(parts, only) {
  const { connections } = parts, back = backTo(parts), prints = new Map([...connections.prints(), ...parts.services?.prints() ?? []]);
  const message = { type: 'connections', connections: [...shown(connections), ...parts.services?.shown() ?? []], tested: tested.map(({ id, name, text }) => ({ id, name, text })), known: known.map(({ id, name, text, way, page }) => ({ id, name, text, way, ...(page && { page }) })), ...(back && { back }) };
  for (const phone of only ? [only] : parts.connected()) phone.looked = prints;
  if (only) parts.send(only, message); else parts.sendAll(message);
}

const safe = (text) => text.replace(/[<>&"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** The small page on which the browser lands after a sign-in. It has the colours of the app, and nothing in it needs to be loaded. @param {string} [problem] */
export const backPage = (problem) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#000000"><title>${problem ? 'Not connected' : 'Connected'}</title>
<style>body{min-height:100svh;box-sizing:border-box;margin:0;padding:24px;display:grid;place-content:center;justify-items:center;text-align:center;background:#000000;color:#f6f3fa;font:400 17px/1.42 Geist,system-ui,sans-serif}i{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;background:#24212b}svg{fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}h1{margin:22px 0 6px;font-size:34px;font-weight:500;line-height:1.08;letter-spacing:-.035em}p{max-width:22em;margin:0;color:#9d97a8;text-wrap:balance}</style>
<i><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="${problem ? 'M6 6l12 12M18 6 6 18' : 'M5 12.5l4.5 4.5L19 7.5'}"/></svg></i><h1>${problem ? 'Not connected' : 'Connected'}</h1><p>${problem ? safe(problem) : 'You can close this page and go back to the app.'}</p></html>`;
