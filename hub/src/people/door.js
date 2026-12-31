// The one place where the calling service comes in. A small server of its own on 127.0.0.1, never the server of the app: the person's reverse proxy or tunnel
// leads only the addresses under /calls/ to it. While no call is wanted it answers nothing but 404.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

const BODY = 32 * 1024,
  MESSAGE = 64 * 1024,
  START_MS = 5000;

export class Door {
  #lines = new Map(); // token: { take(socket), state(fields), detect(fields), press(fields), dial(fields) }
  #hello = null;
  /** @param {{ address: string, service: any, incoming?: (fields: any) => string, port?: number, host?: string }} options address: what the service calls, such as https://beeko.example.org or https://atlas.example.ts.net:8443. incoming: gives the answer to a call that comes in */
  constructor({ address, service, incoming = null, port = 4748, host = '127.0.0.1', fetch: ask = fetch }) {
    Object.assign(this, { address: address.replace(/\/+$/, ''), service, incoming, port, host, ask });
    this.server = createServer((request, response) =>
      this.#hook(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(400);
        response.end();
      }),
    );
    this.server.requestTimeout = 10_000;
    this.server.headersTimeout = 5000;
    this.server.maxConnections = 20;
    this.sockets = new WebSocketServer({ noServer: true, maxPayload: MESSAGE, perMessageDeflate: false });
    this.server.on('upgrade', (request, socket, head) => {
      socket.on('error', () => socket.destroy());
      const token = /^\/calls\/line\/([\w-]{43})$/.exec(request.url ?? '')?.[1],
        wanted = token && this.#lines.get(token);
      if (!wanted?.take) {
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        return;
      }
      const { take } = wanted;
      wanted.take = null; // Each address opens once.
      this.sockets.handleUpgrade(request, socket, head, (ws) => {
        try {
          Promise.resolve(take(ws)).catch(() => ws.terminate());
        } catch {
          ws.terminate();
        }
      }); // A mistake in one call must never end the hub.
    });
  }
  open() {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, this.host, () => {
        this.port = this.server.address().port;
        resolve(this);
      });
    });
  }
  close() {
    for (const socket of this.sockets.clients) socket.terminate();
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(resolve));
  }

  /** Calls its own public address and sees whether that leads back here. Gives 'here', 'app' when the address leads to the app of the hub (then everybody could reach it), or 'unknown':
   *  many home routers do not let a computer reach its own outside address, so that proves nothing. */
  async reached({ time = 8000 } = {}) {
    const { ask: get } = this,
      ask = async (path) => {
        const response = await get(this.address + path, { redirect: 'manual', signal: AbortSignal.timeout(time) });
        return { status: response.status, text: (await response.text()).slice(0, 20_000) };
      };
    try {
      const front = await ask('/');
      if (front.status === 200 && /\/?parts\/main-[\w-]+\.js/.test(front.text)) return 'app';
      this.#hello = { path: `/calls/hello/${randomBytes(32).toString('base64url')}`, answer: randomBytes(32).toString('base64url') };
      const { text } = await ask(this.#hello.path);
      return text === this.#hello.answer ? 'here' : 'unknown';
    } catch {
      return 'unknown';
    } finally {
      this.#hello = null;
    }
  }

  /** Makes the addresses for one call. They hold 256 random bits and end with the call. Every on... but onLine and onState gives the words with which the service goes on. */
  expect({ onLine, onState = () => {}, onDetect = null, onPress = null, onDial = null }) {
    const token = randomBytes(32).toString('base64url'),
      { address } = this,
      at = (what) => `${address}/calls/${what}/${token}`;
    this.#lines.set(token, {
      detect: onDetect,
      press: onPress,
      dial: onDial,
      take: (socket) => {
        const late = setTimeout(() => socket.terminate(), START_MS);
        socket.on('error', () => socket.terminate());
        socket.once('message', () => clearTimeout(late));
        socket.once('close', () => clearTimeout(late));
        return onLine(socket);
      },
      state: onState,
    });
    return {
      line: `${address.replace(/^http/, 'ws')}/calls/line/${token}`,
      state: at('state'),
      detect: at('detect'),
      press: at('press'),
      dial: at('dial'),
      end: () => this.#lines.delete(token),
    };
  }

  async #hook(request, response) {
    const no = (code) => response.writeHead(code).end(),
      url = request.url ?? '';
    if (request.method === 'GET' && this.#hello?.path === url) return response.writeHead(200, { 'content-type': 'text/plain' }).end(this.#hello.answer);
    const [, what, token] = /^\/calls\/(state|detect|press|dial)\/([\w-]{43})$/.exec(url) ?? [],
      wanted = token && this.#lines.get(token)?.[what],
      comes = url === '/calls/in' && this.incoming;
    if (request.method !== 'POST' || !(wanted || comes)) return no(404);
    let body = '';
    for await (const part of request) {
      body += part;
      if (body.length > BODY) {
        request.destroy();
        return undefined;
      }
    }
    const fields = {};
    for (const [name, value] of new URLSearchParams(body)) fields[name] = name in fields ? [fields[name], value].flat() : value;
    if (!this.service.signed(this.address + url, fields, request.headers['x-twilio-signature'])) return no(403);
    const words = wanted ? await wanted(what === 'state' ? this.service.readState(fields) : what === 'detect' ? this.service.readDetect(fields) : fields) : await this.incoming(fields);
    return typeof words === 'string' ? response.writeHead(200, { 'content-type': 'text/xml' }).end(words) : no(204);
  }
}
