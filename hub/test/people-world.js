// A whole made-up world for tests: the service, the door behind it, people, and an ear and a mouth that need no models.
// In place of speech there is hiss of the right length. What it means goes through a list beside it. Everything else is real: mu-law, JSON, WebSockets, marks, timing.
import { Door } from '../src/people/door.js';
import { placeCall } from '../src/people/place-call.js';
import { twilio } from '../src/people/twilio.js';
import { fakeAI, readyPhone, startHub } from './helpers.js';
import { Service } from './stand-in/service.js';

export const ACCOUNT = 'AC00000000000000000000000000000001',
  TOKEN = 'made-up-token-for-tests',
  NUMBER = '+12125550199',
  OWN = '+12125550111',
  PLACE = 'https://beeko.example.org';
const LETTER_MS = 18;
let seed = 1;
const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const hiss = (text) => Int16Array.from({ length: Math.max(300, text.length * LETTER_MS) * 8 }, (_, i) => (chance() - 0.5) * 9000 * (Math.sin(i / 700) ** 2 * 0.7 + 0.3));

/** What a person on the telephone says. It is a hiss: the pretend ear knows the words. */
export const speech = hiss;

export class FakeVoice {
  ready = Promise.resolve();
  made = new Map();
  all = [];
  constructor({ slow = 60 } = {}) {
    this.slow = slow;
  }
  say(text) {
    if (!this.made.has(text)) {
      this.all.push(text);
      this.made.set(text, new Promise((resolve) => setTimeout(() => resolve(hiss(text)), this.slow)));
    }
    return this.made.get(text);
  }
  /** The process is gone: nothing makes a sound any more. */
  break() {
    this.dead = true;
    this.say = async () => new Int16Array(0);
  }
  end() {}
}
export class FakeEar {
  ready = Promise.resolve();
  constructor(spoken) {
    this.spoken = spoken;
  }
  listen(on) {
    let loudMs = 0,
      quiet = 0,
      talks = false,
      still = false;
    this.on = on;
    return {
      close() {},
      sound: (pcm) => {
        let sum = 0;
        for (const v of pcm) sum += v * v;
        const loud = Math.sqrt(sum / pcm.length) > 200,
          ms = pcm.length / 16;
        if (loud) {
          loudMs += ms;
          quiet = 0;
          if (still && this.spoken[0]) on.words?.(`${this.spoken[0]} And`, false); // They go on.
          still = false;
          if (!talks && loudMs >= 60) {
            talks = true;
            on.began();
          }
        } else {
          quiet += ms;
          if (!talks) loudMs = 0;
          if (talks && quiet >= 220 && !still && this.spoken[0]) {
            still = true;
            on.words?.(this.spoken[0], true);
          }
          if (talks && quiet >= 500) {
            talks = still = false;
            loudMs = 0;
            const text = this.spoken.shift();
            if (text) on.heard(text, 0.5);
            else on.nothing();
          }
        }
      },
    };
  }
  end() {}
}

const turns = (messages) => messages.filter(({ role }) => role === 'assistant').length;
/** answers: what the AI says, in order. A function gets the last message, an error is thrown. slow, pace: milliseconds until its first word and between two pieces. voiceMs: until a sentence has its sound. likely: what it writes before anybody answers, when order.ready is on. */
export async function world({ answers = [], likely = '', order = {}, on = {}, own = OWN, slow = 250, pace = 8, voiceMs = 60, route } = {}) {
  let door;
  const service = new Service({
    account: ACCOUNT,
    token: TOKEN,
    number: NUMBER,
    route: route ?? ((address) => address.replace('https://beeko.example.org', `http://127.0.0.1:${door.port}`).replace('wss://beeko.example.org', `ws://127.0.0.1:${door.port}`)),
  });
  await service.open();
  const places = { api: service.api, prices: service.api, lookups: service.api },
    beeko = twilio({ account: ACCOUNT, secret: TOKEN, number: NUMBER }, places);
  door = await new Door({ address: PLACE, service: beeko, port: 0 }).open();
  const spoken = [],
    asked = [],
    states = [],
    voice = new FakeVoice({ slow: voiceMs }),
    ear = new FakeEar(spoken);
  const think = async ({ system, messages, onText, signal }) => {
    if (/^The phone rings/.test(messages.at(-1)?.content ?? '')) return likely;
    const before = asked.at(-1),
      again = before?.dropped && turns(before.messages) === turns(messages); // Nobody heard that one, so it is not used up.
    const next = again ? before.next : answers.shift(),
      text = typeof next === 'function' ? next(messages.at(-1)?.content, messages) : (next ?? '[wait]');
    const one = { system, messages: structuredClone(messages), text, next, at: performance.now() };
    asked.push(one);
    signal.addEventListener('abort', () => (one.dropped ??= !one.whole));
    if (next instanceof Error) {
      one.whole = one.at;
      throw next;
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, slow);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason);
      });
    });
    for (const piece of text.match(/.{1,12}/gs) ?? []) {
      signal.throwIfAborted();
      onText(piece);
      await new Promise((resolve) => setTimeout(resolve, pace));
    }
    one.whole = performance.now();
    return text;
  };
  const all = {
    service,
    beeko,
    door,
    voice,
    ear,
    spoken,
    asked,
    states,
    answers,
    /** What the person at the other end says. */
    says: (phone, text) => {
      spoken.push(text);
      return phone.say(speech(text));
    },
    call: (person, more = {}) => {
      service.people.set('+12125550142', person);
      const handle = placeCall({
        service: beeko,
        door,
        think,
        own,
        talker: () => ({ ear, voice, end() {} }),
        order: {
          to: '+12125550142',
          name: 'Trattoria Sole',
          owner: 'Alex Moreno',
          aim: 'Book a table for four on Friday at 7:30 pm. 8:15 is also fine.',
          first: 'I would like to book a table for four on Friday at seven thirty in the evening.',
          tell: 'the name Alex Moreno',
          agree: 'any time between 7:00 and 8:30 pm',
          callback: '+1 212 555 0111',
          seconds: 60,
          hold: 30,
          ...order,
          ...more,
        },
        on: {
          ...on,
          state: (word, extra) => {
            states.push(word);
            on.state?.(word, extra);
          },
        },
      });
      return handle;
    },
    close: async () => {
      await door.close();
      await service.close();
    },
  };
  return all;
}
export const texts = ({ said }) => said.map(({ who, text }) => `${who}: ${text}`);

// ---- The real engine with a pretend AI, a pretend service and pretend people ----
export const NOON = Date.UTC(2026, 11, 28, 15, 0),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** line: more or other settings, or null for none at all. ready: answers ahead. fast: how quickly the ways back after a lost answer are tried. */
export async function begin({ line = {}, at = NOON, setUp = true, trial = false, zone = 'America/New_York', ready = false, before, hub } = {}) {
  const ai = await fakeAI(),
    shift = at - Date.now(),
    clock = { now: () => Date.now() + shift + (clock.more ?? 0), later: (fn, ms) => setTimeout(fn, ms), cancel: clearTimeout };
  const w = await startHub({ clock, ...hub }),
    { people } = w.parts,
    spoken = [];
  people.port = 0;
  people.ready = ready;
  people.lookUp = [50, 100, 200];
  w.store.changeOptions({ zone });
  const route = (address) => address.replace(PLACE, `http://127.0.0.1:${people.door?.port}`).replace(PLACE.replace('https', 'wss'), `ws://127.0.0.1:${people.door?.port}`);
  const service = await new Service({ trial, now: clock.now, account: ACCOUNT, token: TOKEN, number: NUMBER, route }).open();
  people.places = { api: service.api, prices: service.api, lookups: service.api, fetch: (address, options) => fetch(route(address), options) };
  const voice = new FakeVoice();
  people.talker = () => ({ ear: new FakeEar(spoken), voice, end() {} });
  before?.({ service, people });
  const one = await readyPhone(w, ai);
  one.send({ type: 'phoneInfo', zone, app: 'android', version: 1, can: ['open', 'contact'] });
  const b = {
      ai,
      w,
      people,
      service,
      one,
      spoken,
      voice,
      clock,
      says: (phone, text) => {
        spoken.push(text);
        return phone.say(hiss(text));
      },
      set: async (more) => {
        const from = one.seen.length;
        one.send({ type: 'setLine', ...more });
        for (let i = 0; i < 400; i++) {
          const found = one.seen.slice(from).find(({ type }) => type === 'line' || type === 'settingsError');
          if (found) return found;
          await wait(10);
        }
        throw new Error('No answer to setLine');
      },
      answer: async () => (await one.until('done', ({ message }) => !/^(?:Text from|.* answered "|\d+ more)/.test(message.text))).message,
      /** The next card. choice: what the person taps, did: what the phone did with the links of the card, or null to leave the card open. */
      card: async (choice = 'once', more) => {
        const { card } = await one.until('ask', (m) => !b.seen.has(m.card.id));
        b.seen.add(card.id);
        if (choice) one.send({ type: 'answer', id: card.id, choice, ...more });
        return card;
      },
      seen: new Set(),
      end: async () => {
        one.close();
        w.close();
        ai.close();
        await service.close();
      },
    };
  if (setUp) {
    const got = await b.set({ account: ACCOUNT, secret: TOKEN, number: NUMBER, address: PLACE, owner: 'Alex Moreno', own: OWN, ...line });
    if (got.type !== 'line') throw new Error(got.error);
  }
  return b;
}
export const back = (ai) =>
  ai.calls
    .at(-1)
    .body.messages.filter(({ role }) => role === 'tool')
    .at(-1).content;
export const CALL = {
  to: '+1 212 555 0142',
  name: 'Trattoria Sole',
  aim: 'Book a table for four on Friday at 7:30 pm. Any time from 7 to 8:30 pm is fine.',
  first: 'I would like to book a table for four on Friday at seven thirty in the evening.',
  may_say: 'the name Alex Moreno',
  may_agree: 'any time from 7:00 to 8:30 pm',
};
export const show = (card) =>
  `--- card${card.serious ? ', hold and lock' : ''}\n${card.title}\n${card.exact}\n${card.detail}\n${card.warning ? `! ${card.warning}\n` : ''}${(card.hand?.open ?? []).map(({ label }) => `[${label}] `).join('')}---`;
