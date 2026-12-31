// The page for texts and calls and the screen of a call: numbers as people write them, which field an error is about, what the rows and the call say, and the made-up server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';
import { examples } from './examples/people.js';
import { checkToPhone } from './shapes.js';

paper();
const { neverSays, numberSays, shown, todaySays, voiceSays } = await import('../src/pages/parts/people.js');
const { comesIn, fieldFor, leadsAway, needsOf, wayOf } = await import('../src/pages/number.js');
const { canDo, clockSays, freshLines, stateSays } = await import('../src/call.js');
const { hears, stories } = await import('../src/demo/people.js');
const { checkFromPhone } = await import('../../shared/from-phone.js');
const [none, some] = examples.filter(({ type }) => type === 'line').map(({ line }) => line);

test('a number stands as people write it, with the right country code', () => {
  for (const [number, wanted] of [
    ['+12125550199', '+1 212 555 0199'], ['+4917123456789', '+49 171 234 567 89'], ['+491712345678', '+49 171 234 5678'], ['+442079460018', '+44 207 946 0018'], ['+35312345678', '+353 123 456 78'], ['+79161234567', '+7 916 123 4567'], ['', ''], ['Unknown', 'Unknown'],
  ]) { assert.equal(shown(number), wanted); assert.equal(shown(number).replace(/ /g, ''), number, 'no figure is lost'); }
});

test('the row of the own number says what is there and what is left to do', () => {
  assert.match(numberSays(none).text, /^Not set up\./); assert.equal(numberSays(none).today, '');
  assert.deepEqual(numberSays(some), { text: '+1 212 555 0199', today: 'Today: 1 of 5 calls, 3 of 20 texts', needs: 'Beeko answers slowly on this server.' });
  assert.equal(numberSays({ ...some, number: undefined }).needs, 'Choose which number Beeko uses.');
  assert.equal(numberSays({ ...some, trouble: 'No texts come in now.' }).needs, 'No texts come in now.', 'what is broken comes first');
  assert.equal(todaySays({ calls: 0, texts: 0, mostCalls: 5, mostTexts: 20 }), 'Today: 0 of 5 calls, 0 of 20 texts');
  assert.deepEqual(['none', 'slow', 'ready', undefined].map((voice) => voiceSays({ calls: true, voice })), ['Beeko has no voice for calls yet, so it only sends texts.', 'Beeko answers slowly on this server.', '', '']);
  assert.equal(voiceSays({ calls: false, voice: 'none' }), '', 'who has not set up calls is not told that they would be slow');
  assert.deepEqual([0, 1, 2].map((length) => neverSays({ length })), ['Nobody is on this list', '1 number', '2 numbers']);
});

test('what a number needs and costs names everything before the first field', () => {
  const all = needsOf('atlas').flat().join(' ');
  for (const word of ['Twilio', 'USD 1.15', 'USD 4', 'USD 15', 'USD 2 a month', 'registration', 'German address', 'no mobile number', 'HTTPS', '2 GB', '700 MB', 'atlas']) assert.ok(all.includes(word), word);
});

test('an error of the server stands at the field that is meant', () => {
  const every = ['account', 'secret', 'owner', 'own', 'address'];
  for (const [error, field, has = every] of [
    ['Twilio does not accept the key.', 'secret'], ['This Twilio account is not active.', 'secret'], ['This Twilio account has no number yet. Get one there first, under Phone Numbers.', 'secret'],
    ['Write the name that people should hear, such as Alex Moreno.', 'owner'], ['Your own number: That is too short for a phone number.', 'own'], ['Twilio has not confirmed +1 212 555 0100 yet. Do that there first, under Phone Numbers, Verified caller IDs.', 'own'],
    ['Write your own number first. Calls to the number are led there.', 'own'], ['The address has to start with https:// and may only have a port behind the name, such as https://atlas.example.ts.net:8443.', 'address'],
    ['This address leads to the app of Beeko itself. Calls need one of their own.', 'address'], ['Something new went wrong.', 'account'], ['Something new went wrong.', 'own', ['own']], ['Write your own number first.', 'address', ['address']],
  ]) assert.equal(fieldFor(error, has), field, error);
  assert.deepEqual(leadsAway('Calls to +1 212 555 0199 lead to phones.example now. Confirm that Beeko takes them over.'), { number: '+1 212 555 0199', to: 'phones.example' });
  assert.equal(leadsAway('Twilio does not accept the key.'), null);
});

test('the rows say whether calls find the way, and what happens when somebody calls', () => {
  assert.equal(wayOf({}), 'Not set. Until then your own phone app opens.'); assert.equal(wayOf({ address: 'https://atlas.example:8443', way: 'here' }), 'It leads here');
  assert.match(wayOf({ address: 'https://atlas.example:8443', way: 'unknown' }), /^atlas\.example could not be tried from here\./, 'nobody says that it works before it was tried');
  assert.equal(comesIn({ incoming: 'forward', own: '+12125550100' }), 'It rings on your own phone.'); assert.equal(comesIn({ incoming: 'forward' }), 'Nobody answers.'); assert.equal(comesIn({ incoming: 'off', own: '+1' }), 'Nobody answers.'); assert.match(comesIn({ incoming: 'message' }), /comes into the chat/);
});

test('the screen of a call has words for every state, and never says that the person talks before they do', () => {
  const states = ['preparing', 'calling', 'ringing', 'greeting', 'talking', 'menu', 'hold', 'asking', 'machine', 'taken', 'answering', 'over'];
  assert.equal(new Set(states.map((state) => stateSays({ state }))).size, states.length);
  assert.equal(stateSays({ state: 'ringing' }), 'Ringing');
  assert.equal(stateSays({ state: 'taken' }), 'Your phone rings. Press 1 there.'); assert.equal(stateSays({ state: 'taken', joined: true }), 'You are on the phone yourself');
  assert.deepEqual([stateSays({ state: 'hold' }, 'Nova'), stateSays({ state: 'answering' })], ['They asked Nova to wait', 'Somebody calls. Beeko takes a message.']); assert.ok(states.every((state) => !/\b(I|me)\b/.test(stateSays({ state }))), 'outside the chat it has its name');
  assert.equal(stateSays({ state: 'from a newer server' }), 'On the phone');
  assert.deepEqual([0, 7.9, 60, 760].map(clockSays), ['0:00', '0:07', '1:00', '12:40']);
  assert.deepEqual(states.filter((state) => canDo({ state }).take), ['greeting', 'talking', 'menu', 'hold', 'asking']);
  assert.deepEqual(states.filter((state) => !canDo({ state }).stop), ['over'], 'hanging up works until the end');
  assert.deepEqual(states.filter((state) => !canDo({ state }).tell), ['taken', 'answering', 'over']);
});

test('only new lines are added, so what a person reads stays where it is', () => {
  const [a, b, c] = ['Hello.', 'Good evening.', 'A table, please.'].map((text, i) => ({ who: i % 2 ? 'them' : 'us', text }));
  assert.deepEqual(freshLines([], [a, b]), [a, b]); assert.deepEqual(freshLines([a, b], [a, b, c]), [c]); assert.deepEqual(freshLines([a, b], [a, b]), []);
  assert.equal(freshLines([a, b], [b, c]), null, 'the oldest one went'); assert.equal(freshLines([a, b, c], [a]), null);
});

// ---- The made-up server ----
const server = (facts = [{}]) => { const got = [], demo = { world: { facts, settings: {} }, at: () => 1_700_000_000_000, tell(message) { checkToPhone(message); got.push(structuredClone(message)); } }; return { got, demo, say(message) { const { message: clean, error } = checkFromPhone(message); assert.equal(error, undefined); hears[clean.type](demo, clean); return got.at(-1); } }; };

test('the made-up server checks a number like a real one, and sends nothing that a real one could not', async () => {
  const { say, got } = server([]);
  assert.equal(say({ type: 'getLine' }).line.account, undefined);
  say({ type: 'setLine', account: 'AC1', secret: 'wrong', owner: 'Ada' }); await pass(2000);
  assert.deepEqual(got.at(-1), { type: 'settingsError', about: 'line', error: 'Twilio does not accept the key.' });
  say({ type: 'setLine', account: 'AC1', secret: 'long-enough', owner: 'Ada', own: '+1 212 555 0100', address: 'https://atlas.example:8443' }); await pass(2000);
  const { line } = got.at(-1);
  assert.deepEqual([line.ready, line.calls, line.own, line.incoming, line.never.length], [true, true, '+12125550100', 'forward', 0]);
  say({ type: 'setLine', incoming: 'message' }); await pass(400); assert.equal(got.at(-1).line.incoming, 'message');
  assert.match(say({ type: 'addNever', number: 'Dan' }).error, /country code/);
  assert.deepEqual(say({ type: 'addNever', number: '+1 212 555 0143' }).line.never.map(({ number }) => number), ['+12125550143']);
  assert.deepEqual(say({ type: 'removeNever', number: '+12125550143' }).line.never, []);
  assert.deepEqual([say({ type: 'setLine', remove: true })].map(({ line: { ready, account } }) => [ready, account]), [[false, undefined]]);
  assert.match(say({ type: 'callDo', id: 'k1', do: 'stop' }).error, /over/);
});

/** Runs a story to its end. answers: what the person says to each card. Every waiting time is 0. during(demo, call) may press a button. */
function play(words, { answers = [{ yes: true }], facts, during } = {}) {
  const { got, demo } = server(facts), cards = [], said = [];
  let time = 0, talk = null;
  Object.assign(demo, { at: () => 1_700_000_000_000 + time, step: () => () => {}, *write(text) { said.push(text); }, talked(found) { talk = found; } });
  const story = stories.find(([fits]) => fits.test(words))[1](demo, words);
  let next = story.next();
  while (!next.done) {
    if (typeof next.value === 'number') { time += next.value; const call = got.findLast(({ type }) => type === 'call')?.call; if (call) during?.((message) => hears.callDo(demo, { type: 'callDo', id: call.id, ...message }), call); next = story.next(); } else { cards.push(next.value); next = story.next(answers.shift()); }
  }
  return { got, cards, said, talk, calls: got.filter(({ type }) => type === 'call').map(({ call }) => call) };
}

test('without a number the own app opens, and nobody ever says that something was sent', () => {
  const { cards: [card], said } = play('Text Mia whether tea at 4 is fine', { facts: [] });
  assert.deepEqual(card.hand.open.map(({ url }) => url), ['sms:+491712345678?body=Hi%20Mia%2C%20tea%20at%204%3F', 'https://wa.me/491712345678?text=Hi%20Mia%2C%20tea%20at%204%3F']);
  assert.deepEqual(said, ['It is ready in your messages app.']);
  assert.match(play('Call Trattoria Sole and book a table', { facts: [] }).cards[0].hand.open[0].url, /^tel:\+12125550142$/);
});

test('the whole call of the demo: ringing, a pale line before each certain one, a question, and one end', () => {
  let answered = false;
  const { calls, talk, said, cards } = play('Call Trattoria Sole and book a table for four', { during(act, call) { if (call.question && !answered) { answered = true; act({ do: 'tell', text: 'Yes, agree' }); } } });
  assert.equal(cards[0].serious, true);
  assert.deepEqual([...new Set(calls.map(({ state }) => state))], ['preparing', 'calling', 'ringing', 'greeting', 'talking', 'asking', 'over']);
  for (const [i, call] of calls.entries()) if (i && call.lines.length > calls[i - 1].lines.length && ['us', 'them'].includes(call.lines.at(-1).who)) assert.equal(calls[i - 1].part?.who, call.lines.at(-1).who, 'it was pale first');
  assert.ok(calls.every((call, i) => !i || freshLines(calls[i - 1].lines, call.lines)), 'no line ever changes');
  assert.equal(calls.at(-1).part, undefined); assert.match(talk.lines.map(({ text }) => text).join(' '), /computer program/); assert.match(said[0], /at the bar on \*\*Friday at 8:15 pm/);
});

test('hanging up and taking over end the talk at once', () => {
  const stop = play('Call Trattoria Sole and book a table', { during(act, call) { if (call.lines.length === 1) act({ do: 'stop' }); } });
  assert.equal(stop.calls.at(-1).state, 'over'); assert.ok(stop.calls.at(-1).lines.length <= 1); assert.match(stop.said[0], /You ended the call\. Nothing is booked/);
  const take = play('Call Trattoria Sole and book a table', { during(act, call) { if (call.lines.length === 1 && call.state === 'talking') act({ do: 'take' }); if (call.joined) act({ do: 'stop' }); } });
  assert.deepEqual([...new Set(take.calls.filter(({ state }) => state === 'taken').map(stateSays))], ['Your phone rings. Press 1 there.', 'You are on the phone yourself']); assert.match(take.said[0], /do not know how it ended/);
});

test('the stories take only an order to write or to call now', () => {
  const taken = (words) => stories.findIndex(([fits]) => fits.test(words));
  assert.deepEqual(['Text Dan that I am ten minutes late', 'Please text Mia whether tea at 4 is fine', 'Send a message to Mia', 'Call Trattoria Sole and book a table for four on Friday at 7:30'].map(taken), [0, 1, 1, 2]);
  for (const words of ['Book a table for two', 'What does the text file say?', 'Change the text in notes.md', 'Remind me to call the restaurant', 'Call the restaurant every Friday', 'Call me when it is done', 'How do I text in this app?', 'Text me every morning']) assert.equal(taken(words), -1, words);
});
