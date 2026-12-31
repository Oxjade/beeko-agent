// A stand-in for Twilio on this machine, written after its API description (twilio-oai) and the pages about media streams. Nothing here reaches a real telephone.
// Made-up numbers with made-up people behind them: people.set('+12125550142', { ring: 800, async talk(phone) {} }), or { busy: true }, or { silent: true }.
// A phone that Beeko's caller is joined to: { press: '1' } presses that key when it is asked to, { talks: 2000 } hangs up after so long, without press it picks up and does nothing, as a voicemail does.
// lose = 'Messages' or 'Calls': the next one is carried out, and the answer to it gets lost on the way.
import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { fromLaw, toLaw } from '../../src/people/sound.js';

const FRAME = 160,
  sid = (kind) => kind + randomBytes(16).toString('hex'),
  attribute = (xml, name) =>
    new RegExp(`${name}="([^"]*)"`)
      .exec(xml)?.[1]
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
      .replace(/&amp;/g, '&');

export class Service {
  people = new Map();
  calls = new Map();
  messages = [];
  hooks = [];
  asked = [];
  blocked = new Set();
  types = new Map();
  lose = null;
  numbers = [];
  callers = [];
  tones = new Map();
  /** @param {{ account: string, token: string, number: string, route: (address: string) => string, trial?: boolean }} options route: leads a public address to the hub, as a reverse proxy or a tunnel does */
  constructor({ account, token, number, route, trial = false, now = Date.now }) {
    this.now = () => new Date(now()).toUTCString();
    Object.assign(this, { account, token, number, route, trial });
    this.numbers = [{ sid: sid('PN'), phone_number: number, friendly_name: number, capabilities: { voice: true, sms: true, mms: true }, voice_url: '', voice_method: 'POST' }];
    this.server = createServer(async (request, response) => {
      let body = '';
      for await (const part of request) body += part;
      const url = new URL(request.url, 'http://x'),
        form = new URLSearchParams(body),
        send = (code, data) => {
          response.writeHead(code, { 'content-type': 'application/json' });
          response.end(JSON.stringify(data));
        };
      this.asked.push(`${request.method} ${url.pathname}`);
      if (request.headers.authorization !== `Basic ${Buffer.from(`${account}:${token}`).toString('base64')}`)
        return send(401, { code: 20003, message: 'Authenticate', more_info: 'https://www.twilio.com/docs/errors/20003', status: 401 });
      const no = (code, message, status = 400) => send(status, { code, message, more_info: `https://www.twilio.com/docs/errors/${code}`, status });
      const lost = request.method === 'POST' && this.lose && url.pathname.endsWith(`/${this.lose}.json`);
      if (lost) this.lose = null;
      return this.#answer(request.method, url, form, lost ? () => request.socket.destroy() : send, no);
    });
  }
  open() {
    return new Promise((resolve) =>
      this.server.listen(0, '127.0.0.1', () => {
        this.api = `http://127.0.0.1:${this.server.address().port}`;
        resolve(this);
      }),
    );
  }
  close() {
    for (const call of this.calls.values()) this.#end(call, 'completed');
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(resolve));
  }

  #answer(method, { pathname, searchParams }, form, send, no) {
    const base = `/2010-04-01/Accounts/${this.account}`;
    if (pathname === `${base}.json`) return send(200, { sid: this.account, status: 'active', type: this.trial ? 'Trial' : 'Full', friendly_name: 'Made-up account' });
    if (pathname === `${base}/Messages.json` && method === 'POST') {
      const [to, from, body] = ['To', 'From', 'Body'].map((name) => form.get(name));
      if (!/^\+[1-9]\d{7,14}$/.test(to)) return no(21211, `The 'To' number ${to} is not a valid phone number.`);
      if (from !== this.number) return no(21606, `The From phone number ${from} is not a valid, SMS-capable inbound phone number or short code for your account.`);
      if (!body) return no(21602, 'Message body is required.');
      if (this.blocked.has(to)) return no(21610, 'Attempt to send to unsubscribed recipient');
      const item = {
        sid: sid('SM'),
        status: 'queued',
        direction: 'outbound-api',
        from,
        to,
        body,
        num_segments: String(Math.ceil(body.length / 160)),
        price: null,
        price_unit: 'USD',
        error_code: null,
        date_sent: null,
        date_created: this.now(),
      };
      this.messages.push(item);
      setTimeout(() => {
        item.status = this.people.get(to)?.off ? 'undelivered' : 'delivered';
        item.error_code = this.people.get(to)?.off ? 30003 : null;
        item.date_sent = this.now();
        item.price = '-0.00830';
        this.people.get(to)?.text?.(body, (answer) => this.textIn(to, answer));
      }, 60);
      return send(201, item);
    }
    if (pathname === `${base}/Messages.json`) {
      const to = searchParams.get('To'),
        from = searchParams.get('From'),
        day = searchParams.get('DateSent>'),
        size = +searchParams.get('PageSize') || 50,
        page = +searchParams.get('Page') || 0;
      const all = this.messages
          .filter((item) => (!to || item.to === to) && (!from || item.from === from) && (!day || new Date(item.date_sent ?? 0).toISOString().slice(0, 10) >= day))
          .toReversed(),
        more = all.length > (page + 1) * size;
      searchParams.set('Page', page + 1);
      return send(200, { messages: all.slice(page * size, (page + 1) * size), next_page_uri: more ? `${pathname}?${searchParams}` : null });
    }
    if (pathname === `${base}/Calls.json` && method === 'GET') {
      const to = searchParams.get('To');
      return send(200, {
        calls: [...this.calls.values()]
          .filter((item) => !to || item.to === to)
          .toReversed()
          .map((call) => ({ sid: call.sid, status: call.status, to: call.to, from: call.from, direction: 'outbound-api', date_created: call.made, start_time: call.made })),
      });
    }
    if (pathname === `${base}/IncomingPhoneNumbers.json`) return send(200, { incoming_phone_numbers: this.numbers });
    if (pathname === `${base}/OutgoingCallerIds.json`) return send(200, { outgoing_caller_ids: this.callers.map((phone_number) => ({ sid: sid('PN'), phone_number })) });
    if (pathname.startsWith(`${base}/IncomingPhoneNumbers/`)) {
      const item = this.numbers.find(({ sid: one }) => pathname.endsWith(`/${one}.json`));
      if (!item) return no(20404, 'The requested resource was not found', 404);
      if (method === 'POST' && form.has('VoiceUrl')) Object.assign(item, { voice_url: form.get('VoiceUrl'), voice_method: form.get('VoiceMethod') ?? 'POST' });
      return send(200, item);
    }
    const one = new RegExp(`^${base}/(Messages|Calls)/(\\w+)\\.json$`).exec(pathname);
    if (one?.[1] === 'Messages') {
      const item = this.messages.find((message) => message.sid === one[2]);
      return item ? send(200, item) : no(20404, 'The requested resource was not found', 404);
    }
    if (pathname === `${base}/Calls.json` && method === 'POST') return this.#call(form, send, no);
    if (one) {
      const call = this.calls.get(one[2]);
      if (!call) return no(20404, 'The requested resource was not found', 404);
      if (method === 'POST') {
        if (call.ended) return no(21220, 'Call is not in-progress. Cannot redirect.');
        if (form.get('Status') === 'completed') this.#end(call, 'completed');
        else if (form.get('Twiml')) {
          if (form.has('TimeLimit')) {
            call.limit = +form.get('TimeLimit');
            clearTimeout(call.limitTimer);
            call.limitTimer = setTimeout(() => this.#end(call, 'completed'), Math.max(0, call.at + call.limit * 1000 - Date.now()));
          }
          call.twiml = form.get('Twiml');
          this.#run(call);
        }
      }
      return send(200, {
        sid: call.sid,
        status: call.status,
        duration: call.ended ? String(call.duration) : null,
        price: call.ended ? '-0.01400' : null,
        price_unit: 'USD',
        to: call.to,
        from: call.from,
        direction: 'outbound-api',
      });
    }
    if (this.noPrice && /^\/v[12]\/(?:Voice|Messaging)\//.test(pathname)) return no(20404, 'The requested resource was not found', 404);
    if (pathname.startsWith('/v2/Voice/Numbers/'))
      return send(200, {
        destination_number: decodeURIComponent(pathname.split('/').at(-1)),
        country: 'United States',
        iso_country: 'US',
        outbound_call_prices: [{ base_price: '0.0140', current_price: '0.0140', origination_prefixes: ['ALL'] }],
        price_unit: 'USD',
      });
    if (pathname.startsWith('/v1/Messaging/Countries/'))
      return send(200, {
        country: 'United States',
        iso_country: 'US',
        price_unit: 'USD',
        outbound_sms_prices: [{ carrier: 'Any', mcc: '310', mnc: '1', prices: [{ base_price: '0.0083', current_price: '0.0083', number_type: 'local' }] }],
      });
    if (pathname.startsWith('/v2/PhoneNumbers/')) {
      const number = decodeURIComponent(pathname.split('/').at(-1));
      return send(200, { phone_number: number, valid: true, line_type_intelligence: { type: this.types.get(number) ?? 'landline', error_code: null } });
    }
    return no(20404, 'The requested resource was not found', 404);
  }

  // ---- Texts that come in ----
  /** Somebody writes to the number. hook: the address the number is set to, or missing when the hub fetches them. */
  textIn(from, body, hook) {
    const item = { sid: sid('SM'), status: 'received', direction: 'inbound', from, to: this.number, body, date_sent: this.now(), price: '-0.00830', price_unit: 'USD' };
    this.messages.push(item);
    if (/^\s*stop\s*$/i.test(body)) this.blocked.add(from);
    return hook ? this.hook(hook, { MessageSid: item.sid, AccountSid: this.account, From: from, To: this.number, Body: body, NumMedia: '0' }) : item;
  }
  /** A hook with the signature, as Twilio sends it. */
  async hook(address, fields, { token = this.token } = {}) {
    const data = Object.keys(fields)
      .sort()
      .reduce((all, name) => all + name + fields[name], address);
    const response = await fetch(this.route(address), {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'user-agent': 'TwilioProxy/1.1',
        'x-twilio-signature': createHmac('sha1', token).update(data, 'utf8').digest('base64'),
      },
      body: new URLSearchParams(fields),
    }).catch((error) => ({ status: 0, text: async () => String(error) }));
    this.hooks.push({ address, fields, status: response.status });
    return { status: response.status, text: await response.text() };
  }

  // ---- Calls ----
  #call(form, send, no) {
    const [to, from, twiml] = ['To', 'From', 'Twiml'].map((name) => form.get(name));
    if (!/^\+[1-9]\d{7,14}$/.test(to)) return no(21211, `The phone number you are attempting to call, ${to}, is not valid.`);
    if (from !== this.number && !this.callers.includes(from)) return no(21210, `The source phone number provided, ${from}, is not yet verified for your account.`);
    if (this.trial && !this.people.get(to)?.confirmed) return no(21219, `The number ${to} is unverified. Trial accounts may only make calls to verified numbers.`);
    if (!twiml || twiml.length > 4000) return no(21205, 'Url is not a valid URL');
    const call = {
      sid: sid('CA'),
      to,
      from,
      twiml,
      status: 'queued',
      hook: form.get('StatusCallback'),
      events: form.getAll('StatusCallbackEvent'),
      limit: +form.get('TimeLimit') || 14_400,
      timeout: +form.get('Timeout') || 60,
      record: form.get('Record'),
      detect: form.get('MachineDetection') && form.get('AsyncAmd') === 'true' ? form.get('AsyncAmdStatusCallback') : null,
      made: this.now(),
      order: 0,
    };
    this.calls.set(call.sid, call);
    this.last = call;
    setTimeout(() => this.#ring(call), 30);
    return send(201, { sid: call.sid, status: 'queued', to, from, direction: 'outbound-api' });
  }
  #tell(call, event, status) {
    call.status = status;
    if (!call.hook || !(call.events.includes(event) || event === 'completed')) return;
    void this.hook(call.hook, {
      CallSid: call.sid,
      AccountSid: this.account,
      From: call.from,
      To: call.to,
      CallStatus: status,
      Direction: 'outbound-api',
      SequenceNumber: String(call.order++),
      Timestamp: this.now(),
      ...(status === 'completed' && { CallDuration: String(call.duration), Duration: '1' }),
    });
  }
  #ring(call) {
    if (call.ended) return;
    const person = this.people.get(call.to);
    if (!person) return this.#end(call, 'failed');
    if (person.busy) return this.#end(call, 'busy');
    this.#tell(call, 'ringing', 'ringing');
    call.timer = setTimeout(
      () => (person.silent ? this.#end(call, 'no-answer') : this.#answered(call, person)),
      person.silent ? Math.min(call.timeout * 1000, person.ring ?? 500) : (person.ring ?? 200),
    );
  }
  #answered(call, person) {
    call.at = Date.now();
    call.limitTimer = setTimeout(() => this.#end(call, 'completed'), call.limit * 1000);
    call.phone = new Phone(() => this.#end(call, 'completed'));
    this.#tell(call, 'answered', 'in-progress');
    this.#run(call);
    if (call.detect)
      setTimeout(() => {
        if (!call.ended) void this.hook(call.detect, { CallSid: call.sid, AccountSid: this.account, AnsweredBy: person.detected ?? 'unknown', MachineDetectionDuration: '1500' });
      }, person.detectedAfter ?? 1500);
    Promise.resolve(person.talk?.(call.phone)).catch((error) => {
      if (error !== GONE) console.error('stand-in:', error);
    });
  }
  /** Works through the words of the hub: <Connect><Stream>, <Dial>, <Say>, <Hangup>. */
  #run(call) {
    call.stream?.close();
    call.stream = null;
    const stream = /<Connect>\s*<Stream\b([^>]*)\/?>/.exec(call.twiml),
      dial = /<Dial\b([^>]*)>\s*<Number\b([^>]*)>([^<]*)<\/Number>/.exec(call.twiml);
    if (dial) return void this.#dial(call, dial);
    if (!stream) return this.#end(call, 'completed');
    const address = attribute(stream[1], 'url');
    call.line = address;
    if (!address.startsWith('wss://')) return this.#end(call, 'completed'); // Twilio only takes wss.
    call.stream = this.stream(call, this.route(address));
  }
  /** Rings a second phone. With an address behind <Number>, whoever answers there is asked first, and only then the two are joined. */
  async #dial(call, [, more, own, number]) {
    const person = this.people.get(number) ?? { silent: true },
      action = attribute(more, 'action'),
      url = attribute(own, 'url'),
      wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      child = sid('CA');
    const over = async (status, bridged = false) => {
      if (call.ended) return;
      call.joined = null;
      if (!action) return this.#end(call, 'completed');
      const { text } = await this.hook(action, {
        CallSid: call.sid,
        AccountSid: this.account,
        DialCallStatus: status,
        DialCallSid: child,
        DialBridged: String(bridged),
        CallStatus: 'in-progress',
      });
      if (call.ended) return;
      call.twiml = text;
      this.#run(call);
    };
    call.dialled = number;
    await wait(person.ring ?? 200);
    if (call.ended) return;
    if (person.busy) return over('busy');
    if (person.silent) {
      await wait(Math.min(person.rings ?? 400, (+attribute(more, 'timeout') || 30) * 1000));
      return over('no-answer');
    }
    if (url) {
      const fields = { CallSid: child, ParentCallSid: call.sid, AccountSid: this.account, To: number, CallStatus: 'in-progress' },
        { text } = await this.hook(url, fields),
        gather = /<Gather\b([^>]*)>\s*<Say>([^<]*)<\/Say>/.exec(text);
      let go = !/<Hangup/.test(text);
      if (gather) {
        person.heard = gather[2];
        await wait(person.press ? 300 : Math.min(600, +attribute(gather[1], 'timeout') * 1000));
        go = person.press ? !/<Hangup/.test((await this.hook(attribute(gather[1], 'action') ?? url, { ...fields, Digits: person.press })).text) : false;
      }
      if (!go) return over('completed');
    }
    if (call.ended) return;
    call.joined = number;
    if (call.phone) call.phone.joined = number;
    if (person.talks) {
      await wait(person.talks);
      return over('completed', true);
    }
  }
  stream(call, address) {
    const ws = new WebSocket(address),
      streamSid = sid('MZ'),
      { phone } = call;
    let order = 1,
      chunk = 0,
      began = 0,
      timer;
    const queue = [],
      sent = (message) => ws.readyState === 1 && ws.send(JSON.stringify(message));
    let mine = true;
    const marks = () => {
      while (queue[0]?.name) sent({ event: 'mark', sequenceNumber: String(++order), streamSid, mark: { name: queue.shift().name } });
    };
    const over = () => {
      if (!mine) return;
      mine = false;
      clearInterval(timer);
      if (call.stream?.ws === ws) this.#end(call, 'completed');
    }; // The next words are <Hangup/>.
    ws.on('open', () => {
      sent({ event: 'connected', protocol: 'Call', version: '1.0.0' });
      sent({
        event: 'start',
        sequenceNumber: '1',
        start: {
          accountSid: this.account,
          streamSid,
          callSid: call.sid,
          tracks: ['inbound'],
          mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000, channels: 1 },
          customParameters: {},
        },
        streamSid,
      });
      began = performance.now();
      timer = setInterval(() => {
        // 20 ms in both directions, and what was late is made up.
        while (performance.now() - began >= chunk * 20) {
          chunk++;
          sent({
            event: 'media',
            sequenceNumber: String(++order),
            media: { track: 'inbound', chunk: String(chunk), timestamp: String(chunk * 20), payload: toLaw(phone.speaks(FRAME)).toString('base64') },
            streamSid,
          });
          marks();
          const law = Buffer.alloc(FRAME, 0xff);
          let filled = 0;
          while (filled < FRAME && queue[0]?.law) {
            const part = queue[0].law.subarray(0, FRAME - filled);
            part.copy(law, filled);
            filled += part.length;
            queue[0].law = queue[0].law.subarray(part.length);
            if (!queue[0].law.length) {
              queue.shift();
              if (queue[0]?.name) break;
            }
          }
          marks();
          phone.hears(fromLaw(law));
        }
      }, 10);
    });
    ws.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.streamSid !== streamSid) {
        call.wrong = message;
        return;
      }
      if (message.event === 'media') queue.push({ law: Buffer.from(message.media.payload, 'base64') });
      else if (message.event === 'mark') {
        queue.push({ name: message.mark.name });
        if (queue.length === 1) marks();
      } else if (message.event === 'clear') {
        const names = queue.filter(({ name }) => name);
        queue.length = 0;
        queue.push(...names);
        marks();
        phone.cleared = performance.now();
      } else call.wrong = message;
    });
    ws.on('close', over);
    ws.on('error', over);
    return {
      ws,
      close: () => {
        mine = false;
        clearInterval(timer);
        sent({ event: 'stop', sequenceNumber: String(++order), streamSid, stop: { accountSid: this.account, callSid: call.sid } });
        ws.close();
      },
    };
  }
  #end(call, status) {
    if (call.ended) return;
    call.ended = Date.now();
    clearTimeout(call.timer);
    clearTimeout(call.limitTimer);
    call.duration = call.at ? Math.max(1, Math.round((call.ended - call.at) / 1000)) : 0;
    call.phone?.gone();
    call.stream?.close();
    this.#tell(call, 'completed', status);
  }
}

const GONE = Symbol('the line is dead'),
  KEYS = { 697: '123A', 770: '456B', 852: '789C', 941: '*0#D' },
  HIGH = [1209, 1336, 1477, 1633];
/** The telephone of a made-up person. It speaks sound files, hears what Beeko says, and knows when that is over. */
export class Phone {
  recorded = [];
  keys = '';
  heardMs = 0;
  #out = [];
  #quiet = 0;
  #spoke = false;
  #waits = [];
  #key = null;
  dead = false;
  loud = [];
  constructor(hang) {
    this.hang = hang;
  }
  /** For the service: the next piece of what this person says. */
  speaks(n) {
    const out = new Int16Array(n);
    let at = 0;
    while (at < n && this.#out.length) {
      const first = this.#out[0],
        part = first.pcm.subarray(0, n - at);
      out.set(part, at);
      at += part.length;
      first.pcm = first.pcm.subarray(part.length);
      if (!first.pcm.length) {
        this.#out.shift();
        first.done();
      }
    }
    return out;
  }
  /** For the service: 20 ms of what Beeko says. */
  hears(pcm) {
    this.recorded.push(pcm);
    this.heardMs += 20;
    let sum = 0;
    for (const v of pcm) sum += v * v;
    const loud = Math.sqrt(sum / pcm.length) > 120;
    if (loud) this.loud.push(performance.now());
    if (loud) {
      this.#spoke = true;
      this.#quiet = 0;
    } else this.#quiet += 20;
    const key = keyIn(pcm);
    if (key && key !== this.#key) this.keys += key;
    this.#key = key;
    this.#waits = this.#waits.filter((wait) => !wait());
    if (this.#waits.length === 0 && !this.#spoke) this.#quiet = 0;
  }
  gone() {
    this.dead = true;
    for (const { done } of this.#out.splice(0)) done();
    this.#waits = this.#waits.filter((wait) => !wait());
  }
  #until(test) {
    return new Promise((resolve, reject) => {
      const wait = () => (this.dead ? (reject(GONE), true) : test() ? (resolve(), true) : false);
      if (!wait()) this.#waits.push(wait);
    });
  }
  /** Says this (8,000 a second). Resolves when it was said. */
  async say(pcm) {
    if (this.dead) throw GONE;
    await new Promise((done) => this.#out.push({ pcm, done }));
    this.saidAt = performance.now();
    if (this.dead) throw GONE;
  }
  pause(ms) {
    return this.say(new Int16Array(ms * 8));
  }
  /** Waits until Beeko has said something and is silent for this long. */
  async listen(ms = 700) {
    this.#spoke = false;
    this.#quiet = 0;
    await this.#until(() => this.#spoke && this.#quiet >= ms);
  }
  async speaking(ms = 400) {
    const from = this.heardMs;
    this.#spoke = false;
    await this.#until(() => this.#spoke);
    await this.#until(() => this.heardMs - from >= ms);
  }
  key(n = 1) {
    return this.#until(() => this.keys.length >= n);
  }
  end() {
    this.hang();
  }
}
/** Which number key sounds in these 20 ms, found like a telephone exchange does it (Goertzel). */
function keyIn(pcm) {
  const power = (hertz) => {
    const c = 2 * Math.cos((2 * Math.PI * hertz) / 8000);
    let a = 0,
      b = 0;
    for (const v of pcm) {
      const s = v + c * a - b;
      b = a;
      a = s;
    }
    return a * a + b * b - c * a * b;
  };
  let all = 0;
  for (const v of pcm) all += v * v;
  if (all / pcm.length < 1e6) return null;
  const low = Object.keys(KEYS)
      .map((hertz) => [power(+hertz), hertz])
      .sort((a, b) => b[0] - a[0]),
    high = HIGH.map((hertz, i) => [power(hertz), i]).sort((a, b) => b[0] - a[0]);
  return ((low[0][0] + high[0][0]) * 2) / pcm.length / all > 0.8 && low[0][0] > 6 * low[1][0] && high[0][0] > 6 * high[1][0] ? KEYS[low[0][1]][high[0][1]] : null;
}
