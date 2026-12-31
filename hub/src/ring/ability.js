// Rings on a phone whose app is closed.
import { Notify } from './notify.js';

const LONGEST = 1000; // Letters: an id of 64 and a token of 43.
const ANSWERS = { done: 204, over: 410, wrong: 403 };

/** The phone says no without opening the app. The worker of the page has no connection, and it needs none: the token stands for one card on one phone.
 *  @param {import('../server.js').Parts} parts @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
async function no({ ring }, request, response) {
  let text = '', said = null;
  for await (const part of request) { text += part; if (text.length > LONGEST) break; }
  try { said = JSON.parse(text); } catch { /* It is no answer then. */ }
  const right = typeof said?.id === 'string' && typeof said.token === 'string';
  response.writeHead(right ? ANSWERS[ring.no(said)] : 400, { 'cache-control': 'no-store', connection: 'close' }).end();
}

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'ring', ready: () => true,
  parts: { ring: Notify },
  actions: {
    pushOn({ ring }, phone, { try: once, ...given }) {
      const why = ring.add(phone.deviceId, given);
      if (why) return why;
      ring.tellAll();
      if (once) ring.test(phone);
    },
    pushOff({ ring }, phone) { ring.remove(phone.deviceId); ring.tellAll(); },
    looking({ ring, send }, phone, { on }) { ring.looks(phone, on); if (on) send(phone, ring.view(phone.deviceId)); },
  },
  errors: { pushOn: 'settingsError push' },
  secrets: ({ ring }) => ring.secrets(),
  settings: ({ ring }) => ({ push: { key: ring.key() } }),
  doors: { 'POST /push/no': no },
  sent: ({ ring }, message, from) => ring.sent(message, from),
  left: ({ ring }, phone) => ring.left(phone),
};
