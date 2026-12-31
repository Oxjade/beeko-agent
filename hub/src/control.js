// The way in for the command beeko, over SSH and while the hub runs: a socket in the data folder. Only the user of the hub and root can open it.
// Each line is one JSON object, a question from the command and then one or more answers. It holds no keys, and it needs no password: whoever can open it could read the data folder too.
import { chmodSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import brand from '../../brand.json' with { type: 'json' };
import program from '../../package.json' with { type: 'json' };
import { codeOf } from '../../shared/code.js';
import { keysOf } from './machines/trust.js';
import { called } from './name.js';
import { promptText } from './prompt.js';

const LONGEST = 4096, MOST = 8, WAIT_MS = 5000, LONGEST_ANSWER = 1_000_000;
/** Longer paths do not fit into the address of a socket. */
const LONGEST_PATH = 100;
export const controlPath = (folder) => join(folder, 'control.sock');

/** @typedef {{ do: 'status'|'phones'|'prompt' } | { do: 'machine' } | { do: 'remove', id: string } | { do: 'pair', wait?: boolean }} Request */

/** @param {import('./start.js').Started} beeko @param {{ problem?: (text: string) => void, path?: string }} [options] problem: gets a line when there can be no socket
 *  @returns {Promise<{ event: (event: import('./start.js').StartEvent | { type: 'code' }) => void, close: () => void }>} event: pass on everything that onEvent gets, and "code" when somebody else made a new code */
export async function openControl(beeko, { problem = () => {}, path = controlPath(beeko.folder) } = {}) {
  const { parts } = beeko.hub, since = parts.clock.now();
  /** The command that waits until somebody uses its code. */
  let waiting = null;
  const over = (answer) => { const one = waiting; waiting = null; one?.end(answer); };

  const phones = () => {
    const here = new Set(parts.connected().map((phone) => phone.deviceId));
    return parts.store.devices().map(({ id, name, pairedAt, lastSeen = pairedAt }) => ({ id, name, pairedAt, lastSeen, connected: here.has(id) }));
  };
  const ANSWERS = {
    status() {
      const all = phones();
      return {
        ok: true, version: program.version, name: parts.name, since, folder: beeko.folder, way: beeko.way(), container: Boolean(process.env.BEEKO_CONTAINER),
        phones: { paired: all.length, connected: all.filter((phone) => phone.connected).length }, ai: parts.settings().ready,
      };
    },
    phones: () => ({ ok: true, phones: phones() }),
    prompt: () => ({ ok: true, text: promptText(parts) }), // Only the running hub knows its settings, such as its name and what it may do.
    remove({ id }) {
      const found = findPhone(phones(), id);
      return found.ok && !parts.removePhone(found.phone.id) ? { ok: false, why: 'unknown' } : { ...found, phone: undefined, name: found.phone?.name };
    },
    /** The line that adds another machine. Whoever can ask this could read the data folder too, so it may name the phones that this server knows. */
    machine() {
      const way = beeko.way();
      if (!way.at) return { ok: false, why: 'way', way };
      const known = parts.store.devices().filter(({ keys }) => keys?.tap).map(({ name, keys }) => ({ name, ...keysOf(keys) }));
      const { link, until } = parts.machines.word({ origin: way.at, phones: known.slice(0, 20) });
      return { ok: true, link, until, phones: known.slice(0, 20).map((one) => ({ name: one.name, code: codeOf(one), ...(one.app && { app: true }) })) };
    },
    pair({ wait }, line) {
      const way = beeko.way();
      if (!way.at && !(way.mode === 'none' && !process.env.BEEKO_CONTAINER)) return { ok: false, why: 'way', way };
      over({ over: 'other' });
      const { link, until } = beeko.newCode();
      if (parts.store.devices().length) beeko.hub.say({ text: `A pairing code was made on ${called(parts.name)}.` }, false); // So nobody is let in unseen.
      const answer = { ok: true, link, until, mode: way.mode, name: parts.name };
      if (!wait) return answer;
      line.write(answer);
      waiting = line;
      const timer = parts.clock.later(() => { if (waiting === line) over({ over: 'time' }); }, until - parts.clock.now());
      line.closed(() => { parts.clock.cancel(timer); if (waiting === line) { waiting = null; beeko.endCode(); } }); // The command was stopped, so its code ends too.
      return null;
    },
  };

  const server = createServer((socket) => {
    let text = '';
    socket.on('error', () => {}).setTimeout(WAIT_MS, () => socket.destroy()).setEncoding('utf8');
    const line = {
      write: (answer) => { socket.write(`${JSON.stringify(answer)}\n`); },
      end: (answer) => { socket.end(`${JSON.stringify(answer)}\n`); },
      closed: (then) => { socket.setTimeout(0); socket.on('close', then); },
    };
    const read = (part) => {
      text += part;
      if (!text.includes('\n') && text.length <= LONGEST) return;
      socket.off('data', read).resume();
      let answer;
      try {
        const [question] = text.split('\n', 1), request = question.length <= LONGEST ? JSON.parse(question) : null;
        answer = Object.hasOwn(ANSWERS, request?.do) ? ANSWERS[request.do](request, line) : { ok: false, why: 'request' };
      } catch (error) { answer = { ok: false, why: 'broken', text: error instanceof SyntaxError ? 'That is no request.' : error.message }; } // Such as a damaged file.
      if (answer) line.end(answer);
    };
    socket.on('data', read);
  });
  server.maxConnections = MOST;

  const nothing = { event: () => {}, close: () => {} };
  if (process.platform === 'win32') return nothing; // There Enter in the terminal makes a new code.
  if (path.length > LONGEST_PATH) { problem(`The command ${brand.slug} cannot reach this copy, because the path of its data folder is too long: ${beeko.folder}`); return nothing; }
  const before = process.umask(0o177); // Nobody else can open it, not even for a moment.
  try {
    rmSync(path, { force: true }); // Left over from a crash. No other copy runs here, because beeko.lock is ours.
    await new Promise((resolve, reject) => { server.on('error', reject).listen(path, resolve); process.umask(before); });
    chmodSync(path, 0o600);
  } catch (error) { problem(`The command ${brand.slug} cannot reach this copy: ${error.message}`); return nothing; } finally { process.umask(before); }
  server.unref();
  return {
    event: ({ type, name }) => { if (type === 'paired') over({ paired: name }); else if (type === 'code') over({ over: 'other' }); },
    close: () => server.close(),
  };
}

/** The phone with this id, or with an id that begins like this. @param {{ id: string, name: string }[]} phones */
export function findPhone(phones, id) {
  const wanted = String(id ?? ''), exact = phones.find((phone) => phone.id === wanted);
  const found = exact ? [exact] : wanted.length < 4 ? [] : phones.filter((phone) => phone.id.startsWith(wanted));
  return found.length === 1 ? { ok: true, phone: found[0] } : { ok: false, why: found.length ? 'several' : 'unknown' };
}

/** For cli.js: asks the running hub, and yields each answer. Throws an error with the code ENOENT or ECONNREFUSED when it does not run, EACCES when it runs as somebody else, and ETIMEDOUT or EPROTO when what answers is no hub.
 *  @param {string} path @param {Request} request */
export async function* askHub(path, request) {
  const socket = connect(path), wrong = (code) => Object.assign(new Error('Whatever answers there is not Beeko.'), { code });
  const timer = setTimeout(() => socket.destroy(wrong('ETIMEDOUT')), WAIT_MS);
  socket.setEncoding('utf8').write(`${JSON.stringify(request)}\n`);
  let text = '', size = 0;
  for await (const part of socket) {
    if ((size += part.length) > LONGEST_ANSWER) throw wrong('EPROTO');
    const lines = (text + part).split('\n');
    text = lines.pop();
    for (const line of lines) {
      let answer;
      try { answer = JSON.parse(line); } catch { throw wrong('EPROTO'); }
      clearTimeout(timer);
      yield answer;
    }
  }
  clearTimeout(timer);
}
