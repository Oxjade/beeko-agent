// The made-up server: the own number, texts and calls. Nobody is called and nothing is sent.
import { randomId } from '../../../shared/protocol.js';
import { after } from '../../../look/motion.js';

const DAY = 86_400_000, MIA = '+491712345678', DAN = '+12125550143', SOLE = { name: 'Trattoria Sole', number: '+1 212 555 0142' }, MINE = '+12125550199';
const never = (at) => [{ number: '+12125550177', why: 'They answered "stop".', at: at - 6 * DAY }];
/** What the server knows about the number. A server that was just set up has none. */
const of = (demo) => demo.world.line ??= {
  ready: false, calls: false, cost: 1, today: { calls: 0, texts: 0, mostCalls: 5, mostTexts: 20 }, never: [], voice: 'ready', callVoice: { state: 'ready', size: 0 },
  ...(demo.world.facts.length && { ready: true, calls: true, service: 'twilio', account: 'AC0123', number: MINE, numbers: [{ number: MINE, calls: true, texts: true }], address: 'https://atlas.example.ts.net:8443', way: 'here', own: '+12125550100', owner: demo.world.settings.names?.person || 'Ada', sender: 'number', voicemail: true, incoming: 'forward', detect: false, trial: false, today: { calls: 1, texts: 3, mostCalls: 5, mostTexts: 20 }, never: never(demo.at()) }),
};
const tell = (demo, changed) => demo.tell({ type: 'line', line: of(demo), ...(changed && { changed }) });
const change = (demo, more, changed) => { demo.world.line = { ...of(demo), ...more }; tell(demo, changed); };
const count = (demo, what) => { const { today } = of(demo); change(demo, { today: { ...today, [what]: today[what] + 1 } }); };
const no = (demo, error) => demo.tell({ type: 'settingsError', about: 'line', error });
const digits = (text) => text.replace(/^00/, '+').replace(/[^\d+]/g, '');

/** { [type]: (demo, message) => void }. demo.tell(message) sends to the phone, demo.world holds what it knows. */
export const hears = {
  getLine: (demo) => tell(demo),
  setLine(demo, { type, remove, replace, secret, service, ...given }) {
    const old = of(demo), wanted = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== '' && value !== undefined));
    if (remove) return change(demo, { ready: false, calls: false, account: undefined, number: undefined, numbers: undefined, address: undefined, own: undefined, owner: undefined, incoming: undefined, voicemail: undefined });
    after(secret || wanted.address || wanted.account ? 1700 : 200, () => {
      if (!old.account && !secret) return no(demo, 'Enter the key.');
      if (secret && secret.length < 8) return no(demo, 'Twilio does not accept the key.');
      if (wanted.own && digits(wanted.own).length < 8) return no(demo, 'Your own number: That is too short for a phone number.');
      const line = { service: 'twilio', number: MINE, numbers: [{ number: MINE, calls: true, texts: true }], way: 'here', sender: 'number', voicemail: false, incoming: 'off', detect: false, trial: false, ...old, ...wanted, ...(wanted.own && { own: digits(wanted.own) }) };
      if (!old.address && line.address) line.incoming = line.own ? 'forward' : 'off';
      return change(demo, { ...line, ready: true, calls: Boolean(line.address) });
    });
    return undefined;
  },
  addNever(demo, { number }) {
    const one = digits(number);
    if (!/^\+\d{8,15}$/.test(one)) return no(demo, 'Write the number with its country code, such as +1 212 555 0143.');
    if (!of(demo).never.some((other) => other.number === one)) change(demo, { never: [...of(demo).never, { number: one, why: 'Added by hand.', at: demo.at() }] });
    return undefined;
  },
  callVoice(demo, { do: what }) {
    const world = demo.world, show = (callVoice) => change(demo, { callVoice, voice: callVoice.state === 'ready' ? 'ready' : 'none' }), size = 30_502_413, gone = { state: 'none', size };
    world.callLoad?.(); world.callLoad = null;
    if (what !== 'load') return show(gone);
    const step = (got) => { show({ state: 'loading', size, got }); world.callLoad = after(250, () => (got < size ? step(Math.min(size, got + 4_000_000)) : (show({ state: 'trying', size }), world.callLoad = after(1500, () => show({ state: 'ready', size: 0 }))))); };
    return step(0);
  },
  removeNever: (demo, { number }) => change(demo, { never: of(demo).never.filter((one) => one.number !== number) }),
  callDo(demo, { id, do: what, text }) {
    const { talk } = demo.world;
    if (talk?.call.id !== id) return demo.tell({ type: 'refused', id, about: 'call', error: 'This call is over.' });
    if (what === 'tell') talk.told.push(text); else if (what === 'take' && !of(demo).own) return demo.tell({ type: 'refused', id, about: 'call', error: 'Add your own number under Connections, Calls and texts. Then you can take over.' }); else talk.wish = what;
    return undefined;
  },
};

/** One call. script: [who, text] lines, { question, options } for the person, and what is said after their answer. */
function* talking(me, { name, number }, script) {
  const call = { id: randomId(9), name, number, state: 'preparing', since: me.at(), own: Boolean(of(me).own), lines: [] }, talk = me.world.talk = { call, told: [], wish: '' };
  let from = 0, answer = '';
  const show = (more = {}) => { Object.assign(call, more); for (const [key, value] of Object.entries(more)) if (value === null) delete call[key]; me.tell({ type: 'call', call: { ...call, ...(from && { seconds: Math.round((me.at() - from) / 1000) }) } }); };
  const put = (who, text, more) => show({ part: null, ...more, lines: [...call.lines, { who, text }] });
  /** Lets time pass in small pieces, so that a button works at once. True when the call has to end or go over. */
  function* rest(ms) { for (let left = ms; left > 0 && !talk.wish; left -= 100) yield 100; return Boolean(talk.wish); }
  function* line(who, text) {
    const words = text.split(' ');
    if (who === 'us') show({ part: { who, text } });
    for (let i = 0; i < words.length; i += 3) { if (who === 'them') show({ part: { who, text: words.slice(0, i + 3).join(' ') } }); if (yield* rest(330 * Math.min(3, words.length - i))) return; }
    if (yield* rest(250)) return;
    put(who, text);
    while (talk.told.length && who === 'them') { put('you', talk.told.shift()); if (yield* rest(500)) return; }
    yield* rest(500);
  }
  show();
  for (const [state, ms] of [['preparing', 700], ['calling', 900], ['ringing', 2600]]) { show({ state }); if (yield* rest(ms)) break; }
  if (!talk.wish) { from = me.at(); show({ state: 'greeting' }); count(me, 'calls'); yield* rest(500); show({ state: 'talking' }); }
  for (const part of script) {
    if (talk.wish) break;
    if (Array.isArray(part)) { yield* line(part[0], typeof part[1] === 'function' ? part[1](answer) : part[1]); continue; }
    talk.told = []; put('ask', part.question, { state: 'asking', question: part });
    for (let left = 60_000; left > 0 && !talk.told.length && !talk.wish; left -= 100) yield 100;
    answer = talk.told.shift() ?? part.options[0];
    if (!talk.wish) put('you', answer, { state: 'talking', question: null });
  }
  if (talk.wish === 'take') { talk.wish = ''; put('us', 'One moment, please. I am connecting you with Ada.', { state: 'taken', question: null }); if (!(yield* rest(3500))) { show({ joined: true }); yield* rest(60_000); } }
  const ended = talk.wish === 'stop', seconds = from ? Math.round((me.at() - from) / 1000) : 0;
  show({ state: 'over', question: null, part: null });
  me.world.talk = null;
  return { ended, answer, seconds, taken: call.joined === true, lines: call.lines };
}

const links = { sms: (to, text) => ({ label: 'Open in Messages', url: `sms:${to}?body=${encodeURIComponent(text)}` }), whatsapp: (to, text) => ({ label: 'Open in WhatsApp', url: `https://wa.me/${to.slice(1)}?text=${encodeURIComponent(text)}` }) };
/** An order to write or to call now. Reminders and schedules have a story of their own. */
const plain = (words) => new RegExp(`^(?!.*\\b(remind|every|each)\\b)(?:(?:please|can you|could you|and|then|now),? )*(?:${words})`, 'i'), LATE = /\bi(?: am|'m) (?:about |already )?(.+?) late\b/i, TEXT = '(?:tell|text|sms|whatsapp|(?:send|write) (?:a |an |this )?(?:text|sms|message|whatsapp)(?: to)?)';

/** More stories for demo-stories.js: [words that fit, the story]. */
export const stories = [
  [plain(`${TEXT} dan\\b`), function* (me, words) {
    const text = `Hi Dan, this is Beeko, writing for Ada. She is ${LATE.exec(words)?.[1] ?? 'ten minutes'} late.`, line = of(me);
    if (!line.ready) return yield* own(me, 'Dan', DAN, '+1 212 555 0143, United States', text);
    const { yes } = yield { about: 'message', serious: true, title: 'Send a text to Dan', exact: `To: Dan, +1 212 555 0143, United States\nFrom: +1 212 555 0199, Beeko's number\nCosts: About 0.008 USD plus carrier fees\n\n${text}`, detail: 'You gave Beeko this number.' };
    if (!yes) return yield* me.write('All right. I did not write to Dan.');
    const end = me.step('sending', 'Writing to Dan', 'web');
    yield 1500; count(me, 'texts');
    end('done', 'Texted Dan');
    yield* me.write('Dan has the text. If he answers, you see it here.');
  }],
  [plain(`(?:tell mia\\b|(?!tell)${TEXT} (?!me\\b)\\w+)`), function* (me, words) { const late = LATE.exec(words)?.[1]; return yield* own(me, 'Mia', MIA, '+49 171 234 5678, Germany', late ? `Hi Mia, I am ${late} late.` : 'Hi Mia, tea at 4?'); }],
  [plain('(?:call|phone|ring) (?!me\\b).*\\b(?:sole|trattoria|restaurant|table)\\b'), function* (me, words) {
    const line = of(me), where = /\b(?:outside|outdoors|terrace)\b/i.test(words) ? ' outside' : '', at = where || ' at the bar'; // What the person asked for, and what is still free.
    const goal = `Book a table for four${where} on Friday at 7:30 pm`, first = `I would like to book a table for four${where} on Friday at 7:30 in the evening.`;
    if (!line.calls) {
      const { yes } = yield { about: 'call', title: `Call ${SOLE.name} yourself`, exact: `Number: ${SOLE.number}, United States\nGoal: ${goal}`, detail: 'Beeko has no number of its own for calls yet. Your phone app opens with this number, and you call.', hand: { open: [{ label: 'Open in Phone', url: 'tel:+12125550142' }], copy: [] } };
      return yield* me.write(yes ? `The number is open in your phone app. Ask for a table for four${where} on Friday at 7:30 pm.` : 'All right. I leave it.');
    }
    const { yes } = yield { about: 'call', serious: true, title: `Call ${SOLE.name}`, exact: `Number: ${SOLE.number}, United States\nBeeko says first: "Hello. I am a computer program, calling for Ada. Your words are turned into text, not recorded. ${first}"\nGoal: ${goal}\nMay tell: The name Ada\nMay agree to: Any time from 7:00 to 8:30 pm\nIf a machine answers: Leaves your name and your number\nThey see: +1 212 555 0199, Beeko's number\nCosts at most: 0.11 USD, for 5 minutes`, detail: 'You can read along, help, take over and hang up. Taking over is a second call, to your phone, and costs extra.' };
    if (!yes) return yield* me.write('All right. I did not call.');
    const step = me.step('sending', `Calling ${SOLE.name}`, 'web');
    const { ended, taken, answer, seconds, lines } = yield* talking(me, SOLE, [
      ['them', 'Trattoria Sole, good evening. How can I help you?'],
      ['us', `Hello. I am a computer program, calling for Ada. Your words are turned into text, not recorded. ${first}`],
      ['them', `Friday, for four. Seven thirty is full, I am afraid. Eight fifteen is free, ${where ? 'and that table is outside' : 'but only at the bar'}.`],
      { question: `${where ? 'A table outside is free at eight fifteen' : 'Eight fifteen is free, but only at the bar'}. May I agree to that?`, options: ['Yes, agree', 'No'] },
      ['us', (said) => (/^no/i.test(said) ? 'Thank you, but we leave it for now.' : `Eight fifteen${at} is fine, for four people, under Ada. Is that right?`)],
      ['them', 'Yes, that is right. See you on Friday.'],
      ['us', 'Thank you very much. Goodbye.'],
    ]);
    const done = !ended && !taken && !/^no/i.test(answer);
    step(done || taken ? 'done' : 'stopped', done || taken ? `Called ${SOLE.name}` : `Tried to call ${SOLE.name}`);
    if (lines.length) me.talked({ name: SOLE.name, number: SOLE.number, seconds, outcome: done ? 'done' : taken ? 'taken' : 'stopped', text: '', lines, ...(done && { read: `Eight fifteen${at}, for four people, under Ada` }) });
    if (taken) return yield* me.write('You took over the call, so I do not know how it ended.');
    if (ended) return yield* me.write('You ended the call. Nothing is booked.');
    return yield* me.write(done ? `You have a table for four${at} on **Friday at 8:15 pm**, under Ada.` : `Nothing is booked. Only 8:15 pm${at} was free, and you did not want that.`);
  }],
];
/** The way without a number of its own: the app of the phone opens, and the last step is the person's. */
function* own(me, name, to, shown, text) {
  const { yes } = yield { about: 'message', title: `Text ${name} yourself`, exact: `To: ${name}, ${shown}\n\n${text}`, detail: 'Your own app opens with this text. You send it there. You gave Beeko this number.', hand: { open: [links.sms(to, text), links.whatsapp(to, text)], copy: [] } };
  return yield* me.write(yes ? 'It is ready in your messages app.' : 'All right. I leave it.');
}
