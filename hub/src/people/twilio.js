// Twilio, with fetch and nothing else. Fields and addresses after its own API description (github.com/twilio/twilio-oai, read 24 December 2026)
// and the signature after its own package (twilio 6.4.1, lib/webhooks). Another service gets a file with the same functions.
import { createHmac, timingSafeEqual } from 'node:crypto';

export class ServiceError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}
/** What these codes mean for the person. Everything else is said with the service's own words. */
const MEANS = {
  20003: 'Twilio does not accept the key. Set it again under Connections.',
  21211: 'Twilio says that this number does not exist.',
  21212: 'Your number at Twilio cannot be used for this.',
  21610: 'This person has unsubscribed from texts by answering STOP. Nothing more can be sent.',
  21608: 'Your Twilio account is a trial. It only reaches numbers that you confirmed at Twilio.',
  21219: 'Your Twilio account is a trial. It only reaches numbers that you confirmed at Twilio.',
  21215: 'Calls to this country are switched off at Twilio. Switch it on there under Voice, Geographic permissions.',
  21408: 'Texts to this country are switched off at Twilio. Switch it on there under Messaging, Geographic permissions.',
  21614: 'This number cannot receive texts.',
  30034: 'US carriers block this text, because your number is not registered with them yet (A2P 10DLC).',
};
const xml = (text) => String(text).replace(/[<>&"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

/** The same address with its port and without it. Twilio signs one of them, and its own package (6.4.1) tries both as well. */
function withAndWithoutPort(address) {
  const [, start, host, port, rest] = /^(https?:\/\/)([^/:?#]+)(:\d+)?(.*)$/s.exec(address) ?? [];
  if (!start) return [address];
  return [address, port ? `${start}${host}${rest}` : `${start}${host}:${start === 'https://' ? 443 : 80}${rest}`];
}

/** @param {{ account: string, key?: string, secret: string, token?: string, number: string, sender?: string }} settings key and secret: an API key, or the account and its token. token signs the hooks. sender: the person's own number, confirmed at Twilio, that people see when Beeko calls. Texts always come from number.
 *  @param {{ api?: string, prices?: string, lookups?: string }} [places] only tests change them */
export function twilio(
  { account, key = account, secret, token = secret, number, sender = number },
  { api = 'https://api.twilio.com', prices = 'https://pricing.twilio.com', lookups = 'https://lookups.twilio.com' } = {},
) {
  const base = `/2010-04-01/Accounts/${encodeURIComponent(account)}`;
  async function ask(place, path, form, signal) {
    let response;
    try {
      response = await fetch(place + path, {
        method: form ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
        headers: { authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, ...(form && { 'content-type': 'application/x-www-form-urlencoded' }) },
        ...(form && { body: new URLSearchParams(form).toString() }),
      });
    } catch (error) {
      throw new ServiceError(form ? 'Twilio did not answer. It may have happened or not.' : 'Twilio did not answer.', error.name === 'TimeoutError' ? 'late' : 'gone');
    }
    const text = await response.text().catch(() => {
      throw new ServiceError(form ? 'Twilio did not answer. It may have happened or not.' : 'Twilio did not answer.', 'gone');
    });
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      /* An error page. */
    }
    if (!response.ok) throw new ServiceError(MEANS[data.code] ?? `Twilio said no: ${String(data.message ?? response.status).slice(0, 200)}`, data.code ?? response.status);
    return data;
  }
  const money = (list, unit) => (list?.length ? { amount: Math.max(...list.map((item) => Number(item.current_price ?? item.base_price))), unit } : null);

  return {
    id: 'twilio',
    name: 'Twilio',
    number,
    /** Whether the key works, for the page Connections. Nothing is sent. */
    check: () => ask(api, `${base}.json`).then(({ status, type, friendly_name: name }) => ({ ok: status === 'active', trial: type === 'Trial', name })),

    // ---- Texts ----
    async text({ to, body }, signal) {
      const { sid, status } = await ask(api, `${base}/Messages.json`, { To: to, From: number, Body: body }, signal);
      return { id: sid, state: status };
    },
    async textState(id) {
      const { status, error_code: code, price, price_unit: unit } = await ask(api, `${base}/Messages/${encodeURIComponent(id)}.json`);
      return { state: status, why: code ? (MEANS[code] ?? `Twilio reports error ${code}.`) : undefined, price: price && { amount: Math.abs(price), unit } };
    },
    /** Texts that went out to somebody since this moment, newest first. With it the hub finds out what became of a text when the answer to it got lost. */
    async sent(to, since) {
      const { messages = [] } = await ask(api, `${base}/Messages.json?To=${encodeURIComponent(to)}&From=${encodeURIComponent(number)}&PageSize=20`);
      return messages
        .filter((item) => item.direction !== 'inbound' && Date.parse(item.date_created) >= since)
        .map((item) => ({ id: item.sid, text: item.body, at: Date.parse(item.date_created), state: item.status }));
    },
    /** The same for calls. */
    async placed(to, since) {
      const { calls = [] } = await ask(api, `${base}/Calls.json?To=${encodeURIComponent(to)}&StartTime%3E=${new Date(since).toISOString().slice(0, 10)}&PageSize=20`);
      return calls.filter((item) => item.direction !== 'inbound' && Date.parse(item.date_created ?? item.start_time) >= since).map((item) => ({ id: item.sid, state: item.status }));
    },
    /** Texts that came in since this moment, oldest first. Fetched, so the hub needs no open door for them. The service only filters by day. At most 500, newest first at the service. */
    async texts(since) {
      const day = new Date(since).toISOString().slice(0, 10),
        messages = [];
      let next = `${base}/Messages.json?To=${encodeURIComponent(number)}&DateSent%3E=${day}&PageSize=100`;
      for (let page = 0; next && page < 5; page++) {
        const found = await ask(api, next);
        messages.push(...(found.messages ?? []));
        next = found.next_page_uri?.startsWith(base) && Date.parse(messages.at(-1)?.date_sent) >= since ? found.next_page_uri : null;
      }
      return messages
        .filter((item) => item.direction === 'inbound' && Date.parse(item.date_sent) >= since)
        .map((item) => ({ id: item.sid, from: item.from, text: item.body, at: Date.parse(item.date_sent) }))
        .reverse();
    },
    /** What a minute costs, or a text. Null when the service does not say. */
    async price(to, what) {
      try {
        if (what === 'call') {
          const found = await ask(prices, `/v2/Voice/Numbers/${encodeURIComponent(to)}?OriginationNumber=${encodeURIComponent(number)}`);
          return money(found.outbound_call_prices, found.price_unit);
        }
        const found = await ask(prices, `/v1/Messaging/Countries/${encodeURIComponent(what)}`);
        return money(
          found.outbound_sms_prices?.flatMap((item) => item.prices),
          found.price_unit,
        );
      } catch {
        return null;
      }
    },
    /** "mobile", "landline", ... or null when the service does not know or does not answer. Costs a little (0.008 USD, December 2026). */
    async lineType(to) {
      try {
        return (await ask(lookups, `/v2/PhoneNumbers/${encodeURIComponent(to)}?Fields=line_type_intelligence`)).line_type_intelligence?.type ?? null;
      } catch {
        return null;
      }
    },

    // ---- Calls ----
    /** Rings. When somebody answers, the service opens a line of sound to `line`. The words <Hangup/> behind it end the call when that line ends, also when the hub is gone. Recording is never asked for. */
    async call({ to, line, state, detect, seconds, ring = 40 }, signal) {
      const say = `<Response><Connect><Stream url="${xml(line)}"/></Connect><Hangup/></Response>`;
      const { sid } = await ask(
        api,
        `${base}/Calls.json`,
        [
          ['To', to],
          ['From', sender],
          ['Twiml', say],
          ['Timeout', ring],
          ['TimeLimit', seconds],
          ['StatusCallback', state],
          ...['ringing', 'answered', 'completed'].map((event) => ['StatusCallbackEvent', event]),
          ...(detect
            ? [
                ['MachineDetection', 'Enable'],
                ['AsyncAmd', 'true'],
                ['AsyncAmdStatusCallback', detect],
              ]
            : []),
        ],
        signal,
      );
      return { id: sid };
    },
    end: (id) => ask(api, `${base}/Calls/${encodeURIComponent(id)}.json`, { Status: 'completed' }).then(() => true),
    /** Rings the person's own phone and joins it to the call, but only after somebody there pressed 1 (press answers that hook). dial is asked what comes when their phone did not take it or has hung up.
     *  The line to the hub ends with this, so from then on nobody listens. seconds: the two people may talk longer than Beeko. */
    connect: (id, { to, press, dial, seconds = 3600, ring = 25 }) =>
      ask(api, `${base}/Calls/${encodeURIComponent(id)}.json`, {
        TimeLimit: seconds,
        Twiml: `<Response><Dial callerId="${xml(number)}" timeout="${ring}" action="${xml(dial)}"><Number url="${xml(press)}">${xml(to)}</Number></Dial></Response>`,
      }).then(() => true),
    async state(id) {
      const { status, duration, price, price_unit: unit } = await ask(api, `${base}/Calls/${encodeURIComponent(id)}.json`);
      return { state: status, seconds: Number(duration) || 0, price: price && { amount: Math.abs(price), unit } };
    },

    // ---- The account, for the set-up ----
    /** The numbers of the account: what they can do and where their calls lead now. */
    numbers: () =>
      ask(api, `${base}/IncomingPhoneNumbers.json?PageSize=50`).then(({ incoming_phone_numbers: list = [] }) =>
        list.map((item) => ({ id: item.sid, number: item.phone_number, calls: Boolean(item.capabilities?.voice), texts: Boolean(item.capabilities?.sms), leadsTo: item.voice_url || '' })),
      ),
    /** Numbers of the person that Twilio has confirmed. Beeko may show one of them when it calls. */
    confirmed: () => ask(api, `${base}/OutgoingCallerIds.json?PageSize=50`).then(({ outgoing_caller_ids: list = [] }) => list.map((item) => item.phone_number)),
    /** Where calls to this number lead from now on. */
    lead: (id, address) => ask(api, `${base}/IncomingPhoneNumbers/${encodeURIComponent(id)}.json`, { VoiceUrl: address, VoiceMethod: 'POST' }).then(() => true),

    // ---- What comes from the service ----
    /** Whether a hook really comes from Twilio: HMAC over the address as it was called and the sorted fields. With another port than 443 Twilio signs with or without it, so both count. */
    signed(address, fields, header) {
      if (typeof header !== 'string' || !header) return false;
      const data = Object.keys(fields)
          .sort()
          .reduce(
            (all, name) =>
              all +
              (Array.isArray(fields[name])
                ? [...new Set(fields[name])]
                    .sort()
                    .map((value) => name + value)
                    .join('')
                : name + fields[name]),
            '',
          ),
        got = Buffer.from(header, 'base64');
      return withAndWithoutPort(address)
        .map((one) => {
          const want = createHmac('sha1', token)
            .update(one + data, 'utf8')
            .digest();
          return got.length === want.length && timingSafeEqual(got, want);
        })
        .includes(true);
    },
    /** Who answered, when it was asked: 'human', 'machine', or null when the service does not know either. */
    readDetect: ({ AnsweredBy: by }) => (by === 'human' ? 'human' : /^(?:machine|fax)/.test(by ?? '') ? 'machine' : null),
    readKey: ({ Digits: key }) => key,
    readState: (fields) => ({ id: fields.CallSid, state: fields.CallStatus, seconds: Number(fields.CallDuration) || 0 }),
    /** The answer to an incoming call. line: where the sound goes, or missing: a sentence and the end. */
    answer: (line, words) =>
      `<?xml version="1.0" encoding="UTF-8"?><Response>${line ? `<Connect><Stream url="${xml(line)}"/></Connect>` : words ? `<Say>${xml(words)}</Say>` : ''}<Hangup/></Response>`,
    /** Asks somebody on the person's phone to press a key. No key, and it hangs up. */
    askKey: (words, address) =>
      `<?xml version="1.0" encoding="UTF-8"?><Response><Gather numDigits="1" timeout="8" action="${xml(address)}"><Say>${xml(words)}</Say></Gather><Hangup/></Response>`,
    /** Nothing more to say: the two are joined now. */
    join: () => '<?xml version="1.0" encoding="UTF-8"?><Response/>',
    hang: () => '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>',
    /** A caller is led on to the person's own phone. */
    forward: (to) => `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="25"><Number>${xml(to)}</Number></Dial><Hangup/></Response>`,
    busy: () => '<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>',
    /** The messages on the line of sound. */
    line: {
      read(data) {
        switch (data.event) {
          case 'start':
            return { is: 'start', stream: data.start?.streamSid ?? data.streamSid, call: data.start?.callSid, format: data.start?.mediaFormat };
          case 'media':
            return data.media?.track && data.media.track !== 'inbound' ? null : { is: 'sound', law: Buffer.from(String(data.media?.payload ?? ''), 'base64') };
          case 'mark':
            return { is: 'mark', name: data.mark?.name };
          case 'dtmf':
            return { is: 'key', key: data.dtmf?.digit };
          case 'stop':
            return { is: 'stop' };
          default:
            return null;
        }
      },
      sound: (stream, law) => ({ event: 'media', streamSid: stream, media: { payload: law.toString('base64') } }),
      mark: (stream, name) => ({ event: 'mark', streamSid: stream, mark: { name } }),
      clear: (stream) => ({ event: 'clear', streamSid: stream }),
    },
  };
}
