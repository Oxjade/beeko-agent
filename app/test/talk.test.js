// What is read aloud, and whose turn it is.
import assert from 'node:assert/strict';
import test from 'node:test';
import { COMMAND, LINK, TABLE, notices, toSpeech } from '../src/aloud.js';
import { begin, lines, shown, turn, unfinished } from '../src/turns.js';

const all = (text) => toSpeech(text, true).sentences;

test('sentences, without marks', () => {
  assert.deepEqual(all('Your internet is fine.\n\n- **Download:** 212 Mbit/s\n- **Upload:** 41 Mbit/s\n\nThe router answers at _once_ too.'), ['Your internet is fine.', 'Download: 212 Mbit/s.', 'Upload: 41 Mbit/s.', 'The router answers at once too.']);
  assert.deepEqual(all('## What I found\n1. The disk has 3.1 GB free.\n2) Dr. Bell called at 4 p.m. on Friday. "Call me!" he said.\n- [x] Done'), ['What I found.', 'The disk has 3.1 GB free.', 'Dr. Bell called at 4 p.m. on Friday.', '"Call me!" he said.', 'Done.']);
  assert.deepEqual(all('No. No. No.'), ['No.', 'No.', 'No.']);
  assert.deepEqual(all('Really?! Yes... Wait.'), ['Really?!', 'Yes...', 'Wait.']);
  assert.deepEqual(all('Done 🎉 It works 👍🏽'), ['Done It works.']);
  assert.deepEqual(all('今日は晴れです。明日は雨です。'), ['今日は晴れです。', '明日は雨です。']);
  assert.deepEqual(all('  \n\n***\n---\n'), []);
});

test('addresses, code and tables stay in the chat', () => {
  assert.deepEqual(all('I found it here: https://example.org/a?b=1. Tell me if it helps.'), ['I found it here: https://example.org/a?b=1.', 'Tell me if it helps.']);
  assert.deepEqual(all('See [the timetable](https://example.org/x_y) and [this](https://example.org).'), ['See the timetable and this.', LINK]);
  assert.deepEqual(all('https://example.org'), ['https://example.org.']); // Said as "example dot org", see shared/say.js.
  assert.deepEqual(all('Run this:\n```sh\nrm -rf x. Really\n\nls\n```\nThat is all.'), ['Run this.', COMMAND, 'That is all.']);
  assert.deepEqual(all('I wrote it in `Downloads/What moved.txt`. Then run `brew upgrade --greedy && ls`.'), ['I wrote it in `Downloads/What moved.txt`.', 'Then run `brew upgrade --greedy && ls`.']);
  assert.deepEqual(all('| a | b |\n|---|---|\n| 1 | 2 |\nThere.'), [TABLE, 'There.']);
  assert.deepEqual(all('<b>Hi</b> <script>alert(1)</script>'), ['Hi alert(1).']);
});

test('a long sentence is cut at a comma', () => {
  const long = `${'The kettle in the kitchen is on, '.repeat(20)}and so is the lamp.`, parts = all(long);
  assert.ok(parts.length > 2 && parts.every((part) => part.length <= 201), JSON.stringify(parts.map((part) => part.length)));
  assert.equal(parts.join(' ').replace(/[.,]/g, ''), long.replace(/[.,]/g, ''));
  assert.ok(all('x'.repeat(5000)).length >= 1);
});

test('the same sentences come out however the answer is cut on its way', () => {
  const answers = [
    'Your internet is fine.\n\n- **Download:** 212 Mbit/s\n- **Upload:** 41 Mbit/s\n\nThe router answers at once too, so if something feels slow it is that one site.',
    'I found it here: https://example.org/a?b=1. See [the page](https://example.org/x) or `Downloads/What moved.txt`.\n\n```js\nlet a = 1;\n\nb.c()\n```\nThen Dr. Bell calls at 4 p.m. on Friday. "Call me!" he said (at last). Bye',
    '1. One. Two!\n2. Three? Yes.\n\n---\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n**Bold.** And *more* text… The end', '今日は晴れです。明日は雨です。 OK',
    `${'The kettle in the kitchen is on, '.repeat(20)}and so is the lamp. Good.`,
  ];
  for (const answer of answers) for (const step of [1, 2, 3, 7, 13]) {
    let have = '', given = [], so;
    for (let i = 0; i < answer.length; i += step) {
      const { sentences, rest, so: more } = toSpeech(have += answer.slice(i, i + step), false, so); so = more;
      assert.ok(have.endsWith(rest)); given.push(...sentences); have = rest;
    }
    given.push(...toSpeech(have, true, so).sentences);
    assert.deepEqual(given.filter((one, i) => !(notices.includes(one) && given.indexOf(one) < i)), all(answer), `in steps of ${step}`);
  }
});

test('a hostile answer does not take long', () => {
  const start = process.cpuUsage(); // Not the time on the wall, which also passes while other programs work.
  for (const text of ['['.repeat(20_000), '`'.repeat(20_000), '<'.repeat(20_000), 'https://'.repeat(3000), '.'.repeat(20_000), '- '.repeat(10_000), ' '.repeat(20_000), '1. '.repeat(8000), '*'.repeat(20_000), '_a'.repeat(10_000), `${'a '.repeat(10_000)}`]) { toSpeech(text); toSpeech(text, true); }
  const took = process.cpuUsage(start).user / 1000;
  assert.ok(took < 1500, `${took} ms`);
});

/** Plays events and keeps what was ordered. */
function talking(now) {
  const me = { state: begin(now), at: 0, done: [] };
  me.do = (type, more = {}) => { const { state, orders } = turn(me.state, { type, ...more }, me.at); me.state = state; me.done.push(...orders); return me; };
  me.wait = (seconds) => { for (const end = me.at + seconds; me.at < end - 1e-6;) { me.at += 0.1; me.do('time'); } return me; };
  me.hear = (text) => { me.last = text; return me.do('heard', { id: me.state.ear, text }); };
  me.silence = (text = me.last ?? '') => { me.last = ''; return me.do('silence', { id: me.state.ear, text }); };
  me.spoke = () => me.do('spoken', { id: me.state.mouth }).wait(0.4);
  me.took = () => { const { done } = me; me.done = []; return done.map((one) => (one.text ? `${one.do}: ${one.text}` : one.do)); };
  me.is = () => shown(me.state).is;
  return me;
}
const start = (now) => { const me = talking(now).do('time'); assert.deepEqual(me.took(), ['listen']); return me; };

test('a whole turn: listen, send, speak while it is still being written, listen again', () => {
  const me = start();
  me.hear('Is my').hear('Is my internet fine').silence();
  assert.deepEqual(me.took(), ['send: Is my internet fine']);
  assert.equal(me.is(), 'thinking');
  me.do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'checking', note: true }).wait(1);
  me.do('text', { id: 'a', text: 'It is. The' });
  assert.deepEqual(me.took(), ['say: It is.']);
  assert.equal(me.is(), 'speaking');
  me.do('text', { id: 'a', text: 'It is. The router is quick. An' });
  assert.deepEqual(me.took(), [], 'one sentence at a time');
  me.spoke();
  assert.deepEqual(me.took(), ['say: The router is quick.']);
  me.spoke();
  assert.equal(me.is(), 'thinking', 'the answer is not over yet, so the microphone stays closed');
  me.do('text', { id: 'a', text: 'It is. The router is quick. And so' }).do('done', { id: 'a', text: 'It is. The router is quick. And so are you.' });
  assert.deepEqual(me.took(), ['say: And so are you.']);
  me.do('spoken', { id: me.state.mouth });
  assert.deepEqual(me.took(), [], 'a short breath, so that Beeko does not hear itself');
  me.wait(0.4);
  assert.deepEqual(me.took(), ['listen']);
});

test('while the result is checked the answer is said to its end, and the person may speak', () => {
  const me = start().hear('Sort them').silence().do('reply', { id: 'a' }).do('text', { id: 'a', text: 'All sorted. It took a minute' });
  assert.deepEqual(me.took(), ['send: Sort them', 'say: All sorted.']);
  me.do('whole', { id: 'a' }).do('status', { id: 'a', verb: 'checking' }).spoke();
  assert.deepEqual(me.took(), ['say: It took a minute.'], 'it does not wait for the end of the check');
  me.spoke();
  assert.deepEqual(me.took(), ['listen']);
  me.do('done', { id: 'a', text: 'All sorted. It took two minutes.' });
  assert.deepEqual(me.took(), ['hush', 'say: It took two minutes.'], 'a better answer is said too, but only what is new in it');
  me.spoke();
  const other = start().do('reply', { id: 'a' }).do('text', { id: 'a', text: 'Done.' }).do('whole', { id: 'a' }).spoke();
  other.took();
  other.hear('And the pictures').silence();
  assert.deepEqual(other.took(), ['send: And the pictures']);
  assert.equal(other.do('done', { id: 'a', text: 'Done.' }).is(), 'thinking', 'the new words are still on their way');
});

test('silence ends a turn, also when the ear does not notice it', () => {
  const me = start();
  me.hear('Turn off the lights').wait(1);
  assert.deepEqual(me.took(), []);
  me.wait(1);
  assert.deepEqual(me.took(), ['finish']);
  me.silence('Turn off the light');
  assert.deepEqual(me.took(), ['send: Turn off the light'], 'the last correction counts');

  const deaf = start().hear('Hello').wait(3);
  assert.deepEqual(deaf.took(), ['finish', 'hush', 'send: Hello'], 'an ear that never answers does not hold it up');
});

test('a pause in the middle of a sentence is not the end', () => {
  for (const words of ['find me the', 'call Mum and', 'write to Ada,']) assert.ok(unfinished(words), words);
  for (const words of ['turn it on', 'do that', 'what is this for me', 'remind me at six']) assert.ok(!unfinished(words), words);
  const me = start().hear('Send my budget to').silence();
  assert.deepEqual(me.took(), ['listen']);
  assert.equal(shown(me.state).text, 'Send my budget to');
  me.hear('Ada').silence();
  assert.deepEqual(me.took(), ['send: Send my budget to Ada']);
  const lost = start().hear('Send it to').silence().silence('');
  assert.deepEqual(lost.took(), ['listen', 'send: Send it to'], 'when nothing more comes it goes out as it is');
});

test('when nobody speaks the microphone closes until it is tapped', () => {
  const me = start().silence('').silence('');
  assert.deepEqual(me.took(), ['listen']);
  assert.equal(me.is(), 'resting');
  me.wait(20);
  assert.deepEqual(me.took(), []);
  me.do('tap');
  assert.deepEqual(me.took(), ['listen']);
});

test('it says that it listens, and when it hears nothing', () => {
  const me = start();
  assert.deepEqual(shown(me.state), { is: 'listening', text: 'I am listening. Just talk.', hint: 'first' });
  me.wait(7);
  assert.equal(shown(me.state).hint, 'first');
  me.wait(2);
  assert.deepEqual(shown(me.state), { is: 'listening', text: 'I cannot hear you yet.', hint: 'late' });
  me.hear('Hello');
  assert.deepEqual(shown(me.state), { is: 'listening', text: 'Hello' });
  me.silence().do('reply', { id: 'a' }).do('done', { id: 'a', text: 'Hi.' }); me.spoke();
  assert.equal(shown(me.state).hint, 'first', 'each turn begins anew');
  const closed = start().wait(6).silence('').wait(3); // The ear gives up in between, and is opened again.
  assert.equal(shown(closed.state).hint, 'late');
});

test('a tap means: I am done', () => {
  const me = start().do('tap');
  assert.deepEqual(me.took(), [], 'nothing was said yet');
  me.hear('Send it to').do('tap');
  assert.deepEqual(me.took(), ['finish']);
  me.silence();
  assert.deepEqual(me.took(), ['send: Send it to'], 'no waiting for more after a tap');
});

test('interrupting ends what is only talk, and listens', () => {
  const me = start().hear('Tell me a story').silence();
  me.do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'writing' }).do('text', { id: 'a', text: 'Once there was a king. He' });
  me.took();
  me.do('tap');
  assert.deepEqual(me.took(), ['stop', 'quiet', 'listen']);
  me.do('text', { id: 'a', text: 'Once there was a king. He had a hat. It' }).do('done', { id: 'a', text: 'Once there was a king. He had a hat. It', status: 'stopped' });
  assert.deepEqual(me.took(), [], 'the rest of that answer is not read');
  me.hear('A shorter one').silence().do('reply', { id: 'b' }).do('text', { id: 'b', text: 'A king slept.\n' });
  assert.deepEqual(me.took(), ['send: A shorter one', 'say: A king slept.']);
  me.do('done', { id: 'b', text: 'A king slept.' }).do('tap');
  assert.deepEqual(me.took(), ['quiet', 'listen'], 'nothing to stop on the server any more');
});

test('a tap during work adds words and stops nothing', () => {
  const me = start().hear('Tidy my downloads').silence().do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'running', note: true }).wait(1);
  me.took();
  me.do('tap');
  assert.deepEqual(me.took(), ['listen']);
  me.hear('Leave the photos').silence();
  assert.deepEqual(me.took(), ['send: Leave the photos']);
  me.do('seen').do('text', { id: 'a', text: 'All right.\n' });
  assert.deepEqual(me.took(), ['say: All right.']);

  const other = start().hear('Tidy').silence().do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'running', note: true });
  other.took();
  other.do('tap').silence('');
  assert.deepEqual(other.took(), ['listen']);
  assert.equal(other.is(), 'thinking', 'nothing was added, so it waits for the answer again');
});

test('a draft that was thrown away is not said twice', () => {
  const me = start().hear('How are you').silence().do('reply', { id: 'a' }).do('text', { id: 'a', text: 'I am fine. And' });
  me.took();
  me.do('aside', { id: 'a', keep: false }).do('text', { id: 'a', text: 'I am fine. And you? I' });
  assert.deepEqual(me.state.queue.map(({ text }) => text), ['I am fine.', 'And you?']);
  const other = start().do('reply', { id: 'a' }).do('text', { id: 'a', text: 'The first one is done. The second one too. Th' }).do('done', { id: 'a', text: '**The first one is done.** The second one too. The third one waits.' });
  assert.deepEqual(other.state.queue.map(({ text }) => text), ['The first one is done.', 'The second one too.', 'The third one waits.']);
});

test('what it is doing is said only when it takes long', () => {
  const me = start().hear('Find my budget').silence().do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'searching', note: true });
  me.took();
  me.wait(1.8);
  assert.deepEqual(me.took(), []);
  me.wait(0.4);
  assert.deepEqual(me.took(), ["say: I'm looking."], 'two seconds of silence are enough');
  me.spoke().wait(16);
  assert.deepEqual(me.took(), []);
  me.wait(3);
  assert.deepEqual(me.took(), [`say: ${lines.still}`]);
  me.spoke().wait(60);
  assert.deepEqual(me.took(), [], 'and never again');

  const said = start().hear('Find it').silence().do('reply', { id: 'a' }).do('text', { id: 'a', text: "I'll look for it" }).do('aside', { id: 'a', keep: true });
  assert.deepEqual(said.took().slice(1), ["say: I'll look for it."], 'words before a step are read too');
  said.spoke().wait(8);
  assert.deepEqual(said.took(), [], 'after its own words there is no need for more');
});

test('a card: only a hand can answer it', () => {
  const me = start().hear('Send my budget').silence().do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'waiting' });
  me.took();
  me.do('card', { card: { id: 'c', kind: 'allow', title: 'Send it?' } });
  assert.deepEqual(me.took(), [`say: ${lines.hand}`]);
  me.spoke().wait(30);
  assert.deepEqual(me.took(), [], 'the microphone stays closed and nothing is repeated');
  assert.equal(me.is(), 'asking');
  me.do('card', { card: null }).do('status', { id: 'a', verb: 'sending', note: true }).do('text', { id: 'a', text: 'It is on its way.\n' });
  assert.deepEqual(me.took(), ['say: It is on its way.']);

  const quick = start().do('reply', { id: 'a' }).do('card', { card: { id: 'c', kind: 'allow', serious: true, warning: 'This cannot be undone.' } });
  assert.deepEqual(quick.took(), ['hush', `say: ${lines.hand}`]);
  assert.equal(quick.state.queue[1].text, 'This cannot be undone.');
  quick.do('card', { card: null });
  assert.deepEqual(quick.took(), ['quiet'], 'answered before it was said');
});

test('a question can be answered with words', () => {
  const me = start().do('reply', { id: 'a' }).do('card', { card: { id: 'q', kind: 'question', title: 'Which folder?', options: ['Documents', 'Desktop', 'A new one'] } });
  assert.deepEqual(me.took(), ['hush', 'say: Which folder?']);
  me.spoke();
  assert.deepEqual(me.took(), ['say: You can say “Documents”, “Desktop” or “A new one”.']);
  me.spoke();
  assert.deepEqual(me.took(), ['listen']);
  me.hear('Desktop').silence();
  assert.deepEqual(me.took(), ['send: Desktop']);
  me.do('seen').do('card', { card: null }).do('done', { id: 'a', text: 'Good.' });
  assert.deepEqual(me.took(), ['say: Good.']);
});

test('losing the connection, and finding it again', () => {
  const me = start().hear('Are you').do('lost');
  assert.deepEqual(me.took(), ['hush', 'send: Are you'], 'no words are lost');
  assert.equal(me.is(), 'lost');
  assert.deepEqual([shown(me.state, 'atlas').text, shown(me.state).text], ["atlas is offline. I'll go on when it's back.", "Your server is offline. I'll go on when it's back."]);
  me.wait(3);
  assert.deepEqual(me.took(), [`say: ${lines.gone}`]);
  assert.doesNotMatch(lines.gone, /atlas/, 'a name such as this can be read, but hardly said');
  me.spoke().wait(30);
  assert.deepEqual(me.took(), []);
  me.do('tap');
  assert.deepEqual(me.took(), ['wake']);
  me.do('back', { reply: { id: 'a', text: 'I am here.' }, busy: false });
  assert.deepEqual(me.took(), ['say: I am here.'], 'an answer that came in the meantime is read');
  me.spoke();
  assert.deepEqual(me.took(), ['listen']);

  const half = start().do('reply', { id: 'a' }).do('text', { id: 'a', text: 'The first one is done. The second one too. Th' });
  half.took();
  half.do('lost').do('back', { reply: { id: 'a', text: 'The first one is done. The second one too. The third one waits. Fo' }, busy: true, verb: 'writing' });
  assert.deepEqual(half.state.queue.map(({ text }) => text), ['The first one is done.', 'The second one too.', 'The third one waits.'], 'nothing twice, nothing left out');
  const idle = start().do('lost').wait(3).spoke().do('back', {});
  assert.deepEqual(idle.took(), ['hush', `say: ${lines.gone}`, `say: ${lines.back}`]);
});

test('the app goes to the background, or a phone call comes in', () => {
  const me = start().hear('Find').do('sleep');
  assert.deepEqual(me.took(), ['hush']);
  me.wait(30).do('wake').wait(30);
  assert.deepEqual(me.took(), [], 'the microphone never opens by itself');
  assert.equal(me.is(), 'resting');
  me.do('tap');
  assert.deepEqual(me.took(), ['listen']);

  const speaking = start().do('reply', { id: 'a' }).do('text', { id: 'a', text: 'The first one is done. The second one too. Th' });
  speaking.took();
  speaking.do('spoken', { id: speaking.state.mouth, stopped: true }).wait(5);
  assert.deepEqual(speaking.took(), []);
  assert.equal(speaking.is(), 'resting');
  speaking.do('tap');
  assert.deepEqual(speaking.took(), ['say: The first one is done.'], 'the sentence that was cut off is said again');
});

test('the microphone can be switched off', () => {
  const me = start().hear('Find my').do('mute', { on: true });
  assert.deepEqual(me.took(), ['hush']);
  me.wait(9);
  assert.deepEqual([me.is(), me.took()], ['resting', []]);
  me.do('mute', { on: false });
  assert.deepEqual(me.took(), ['listen']);
  me.hear('budget').silence();
  assert.deepEqual(me.took(), ['send: Find my budget'], 'the words from before are still there');
});

test('trouble with the microphone', () => {
  const me = start().do('deaf', { id: 1, why: 'failed', text: 'Again.' });
  assert.deepEqual(me.took(), ['listen'], 'once is nothing');
  me.do('deaf', { id: me.state.ear, why: 'failed', text: 'I could not hear that.' });
  assert.deepEqual([me.took(), shown(me.state)], [[], { is: 'resting', text: 'I could not hear that.' }]);
  const denied = start().do('deaf', { id: 1, why: 'denied', text: 'It is switched off.' });
  assert.equal(shown(denied.state).text, 'It is switched off.');
});

test('errors, reminders, empty answers, and answers of an old ear', () => {
  const me = start().hear('Go').silence().do('refused', { error: 'Tap Allow on the card, so it is clear what you are allowing.' });
  assert.equal(me.took().at(-1), 'say: Tap Allow on the card, so it is clear what you are allowing.');
  const bad = start().do('reply', { id: 'a' }).do('done', { id: 'a', text: '', status: 'error', error: 'The AI service did not answer. Try again in a minute.' });
  assert.deepEqual(bad.took(), ['hush', 'say: The AI service did not answer.']);
  assert.deepEqual(start().do('reply', { id: 'a' }).do('done', { id: 'a', text: '' }).took(), ['hush', 'say: Done.']);
  const news = start().do('news', { text: 'Time to **call Mum**.' });
  assert.deepEqual(news.took(), ['hush', 'say: Time to call Mum.']);
  const busy = start().hear('Hold on').do('news', { text: 'Time to call Mum.' });
  assert.deepEqual(busy.took(), [], 'it does not talk into your words');
  const old = start().do('heard', { id: 99, text: 'ghost' }).do('silence', { id: 99, text: 'ghost' }).do('spoken', { id: 99 });
  assert.deepEqual([old.took(), old.state.words], [[], '']);
  const over = start().do('end');
  assert.deepEqual(over.took(), ['hush']);
  assert.deepEqual(over.do('tap').wait(9).took(), []);
});
