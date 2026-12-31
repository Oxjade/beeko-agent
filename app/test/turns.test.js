// When a turn ends, how far an interrupted answer was heard, and that Beeko never answers itself.
import { pass } from './still.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { LINES } from '../../shared/lines.js';
import { answers, begin, below, echoes, patience, shown, turn, unfinished } from '../src/turns.js';

/** Plays events and keeps what was ordered. */
function talking(now) {
  const me = { state: begin(now), at: 0, done: [] };
  me.do = (type, more = {}) => { const { state, orders } = turn(me.state, { type, ...more }, me.at); me.state = state; me.done.push(...orders); return me; };
  me.wait = (seconds) => { for (const end = me.at + seconds; me.at < end - 1e-6;) { me.at += 0.1; me.do('time'); } return me; };
  me.hear = (text) => me.do('heard', { id: me.state.ear, text });
  me.silence = (text) => me.do('silence', { id: me.state.ear, text });
  me.spoke = () => me.do('spoken', { id: me.state.mouth }).wait(0.4);
  me.took = () => { const { done } = me; me.done = []; return done.map((one) => (one.text ? `${one.do}: ${one.text}` : one.do)); };
  return me;
}
/** Seconds until the ear is told to finish. */
const waits = (words) => { const me = talking().do('time').hear(words); me.took(); while (me.at < 5 && !me.done.length) me.wait(0.1); return Math.round(me.at * 10) / 10; };

test('yes, no and stop go out at once, a finished sentence soon, an open one waits', () => {
  for (const words of ['Yes', 'yes.', 'No', 'No, thanks', 'Stop!', 'Ja', 'nein, danke', 'Stopp', 'Sí', 'si', 'para', 'Oui', 'non merci', 'Arrête']) { assert.ok(answers(words), words); assert.ok(waits(words) <= 0.6, `${words}: ${waits(words)}`); }
  for (const words of ['How full is the disk', 'Restart the web server', 'Turn on', 'Wie voll ist die Festplatte', 'Reinicia el servidor', 'Combien de place reste-t-il', 'No backups today', 'Yes, but only the first one']) { assert.ok(!answers(words) && !unfinished(words), words); assert.ok(waits(words) > 1.1 && waits(words) <= 1.4, `${words}: ${waits(words)}`); }
  for (const words of ['Restart the', 'Delete', 'I want you to', 'Copy it from the server and', 'Check the logs of', 'Starte bitte', 'Lösch die Datei und', 'Kopiere das von', 'Reinicia el', 'Copia esto para', 'Supprime le', 'Regarde dans', 'The disk, the memory,', 'Yes,', 'I think…']) { assert.ok(unfinished(words), words); assert.ok(waits(words) > 2.7 && waits(words) <= 3, `${words}: ${waits(words)}`); }
  assert.deepEqual([patience('yes'), patience('Do it'), patience('and')], [0.4, 1.2, 2.8]);
});

const TEXT = 'The work is done. The **backup** ran at `09:30`, and nothing was lost. Shall I repeat it?';
function answering() {
  const me = talking().do('time').hear('Is the backup done').silence('Is the backup done').do('reply', { id: 'a' }).do('status', { id: 'a', verb: 'writing' }).do('text', { id: 'a', text: `${TEXT} I can` });
  me.took(); return me;
}
test('a tap in the middle: the next words say how far the answer was heard', () => {
  const me = answering().spoke(), id = me.state.mouth; me.took();
  me.do('tap'); assert.deepEqual(me.took(), ['stop', 'quiet', 'listen']);
  me.do('quieted', { id, part: 0.5 }).do('done', { id: 'a', text: TEXT, status: 'stopped' });
  me.hear('Wait, which files').silence('Wait, which files'); const [send] = me.done;
  assert.equal(send.do, 'send'); assert.equal(send.heard.id, 'a');
  const whole = TEXT.indexOf(' Shall'), from = TEXT.indexOf(' The'); assert.equal(send.heard.upTo, Math.round(from + (whole - from) / 2)); assert.match(TEXT.slice(0, send.heard.upTo), /^The work is done\. The \*\*backup\*\* ran at/);
  me.took(); me.do('reply', { id: 'b' }).do('done', { id: 'b', text: 'These.' }).spoke(); me.took(); me.hear('Thanks').silence('Thanks'); assert.equal('heard' in me.done.at(-1), false, 'it is said once');
});
test('nothing is said about how far it was heard when that is not known', () => {
  const heard = (me) => { me.hear('Hello there').silence('Hello there'); return me.done.at(-1).heard; };
  const news = talking().do('time').do('news', { text: 'The backup is done.' }), id = news.state.mouth; news.do('tap').do('quieted', { id, part: 0.5 }); assert.equal(heard(news), undefined, 'a message is no answer');
  const step = answering(), said = step.state.mouth; step.do('aside', { id: 'a', keep: true }).do('tap').do('quieted', { id: said, part: 0.5 }); assert.equal(heard(step), undefined, 'the text that was being read is not the text of the answer any more');
  const over = answering(); over.do('done', { id: 'a', text: TEXT }).spoke().spoke().spoke(); assert.equal(heard(over), undefined, 'nobody interrupted');
});

test('below the words: how to interrupt while Beeko speaks, and at once that only the microphone is off', () => {
  const me = answering(), under = (teach) => below({ ...shown(me.state), muted: me.state.muted }, teach);
  assert.deepEqual([under('how'), under('howSmall'), under(false)], ['Tap to interrupt.', 'Tap the microphone to interrupt.', '']);
  me.do('mute', { on: true }); assert.ok(me.state.mouth, 'Beeko goes on'); assert.equal(under('how'), 'Your microphone is off.');
  me.do('tap').wait(1); assert.deepEqual([me.state.mouth, me.state.ear, me.state.muted, under('how')], [0, 0, true, 'Your microphone is off.'], 'the button that stops Beeko does not switch the microphone on');
  me.do('mute', { on: false }).wait(0.2); assert.ok(me.state.ear, 'and it listens as soon as it is on again'); assert.equal(under('how'), '');
  const quiet = talking().do('time').do('mute', { on: true }).do('tap').wait(0.2); assert.ok(quiet.state.ear, 'while nobody speaks a tap means that the person wants to speak');
});

test('one answer has one number, whatever is said in it, and every message its own', () => {
  const me = talking().do('time').hear('Is it done').silence('Is it done'), turns = [], look = () => { const [one] = me.state.queue; if (one) turns.push([one.text, one.turn]); return me; };
  me.wait(2.5); look(); me.do('reply', { id: 'a' }).do('text', { id: 'a', text: 'Yes. All of it. ' }).spoke(); look(); me.do('card', { card: { id: 'c', kind: 'allow' } }); while (me.state.queue[0].text !== LINES.confirm) me.spoke(); look(); me.do('card', { card: null }).do('done', { id: 'a', text: 'Yes. All of it. ' }).spoke();
  me.do('news', { text: 'The disk is full.' }); look();
  assert.deepEqual(turns.map(([text]) => text), [LINES.thinking, 'Yes.', LINES.confirm, 'The disk is full.']); const numbers = turns.map(([, n]) => n);
  assert.equal(new Set(numbers.slice(0, 3)).size, 1); assert.notEqual(numbers[3], numbers[0]);
});
test('"Yes." and what is there already are said as one sentence, and a tap still tells how far that was heard', () => {
  const from = (text) => { const me = talking().do('time').do('reply', { id: 'a' }).do('text', { id: 'a', text }); return me; }, texts = (me) => me.state.queue.map(({ text }) => text);
  const text = 'Yes. The backup ran at two in the night. Nothing was lost. Sh', me = from(text); assert.deepEqual(texts(me), ['Yes. The backup ran at two in the night.', 'Nothing was lost.']); assert.deepEqual([me.state.queue[0].from, text.slice(0, me.state.queue[0].to)], [0, 'Yes. The backup ran at two in the night.']);
  const late = from('Yes. The back'); assert.deepEqual(texts(late), ['Yes.'], 'nobody waits for it'); late.do('text', { id: 'a', text: 'Yes. The backup ran. It is fine. I' }); assert.deepEqual(texts(late), ['Yes.', 'The backup ran.', 'It is fine.'], 'only at the beginning');
  me.do('done', { id: 'a', text: '**Yes.** The backup ran at two in the night. Nothing was lost.' }); assert.equal(texts(me).length, 2, 'and nothing of it twice');
});
test('before a new paragraph there is more silence, and the words of a card are said exactly', () => {
  const me = talking().do('time').do('reply', { id: 'a' }).do('done', { id: 'a', text: 'The first part ends here.\n\nThe second part follows. It is short.' });
  assert.deepEqual(me.state.queue.map(({ pause }) => pause), [0.7, undefined, undefined]);
  me.do('card', { card: { id: 'c', kind: 'allow', serious: true, warning: 'This deletes 12,345 files.' } }); assert.deepEqual(me.state.queue.filter(({ exact }) => exact).map(({ text }) => text), [LINES.confirm, 'This deletes 12,345 files.']);
  // The names of commands stay on the screen. Whatever else the warning says is heard.
  const said = (warning) => { const one = talking().do('card', { card: { id: 'c', kind: 'allow', serious: true, warning } }); return one.state.queue.map(({ text }) => text).slice(1); };
  assert.deepEqual(said('This can change how atlas works: systemctl.'), ['This can change how atlas works.']);
  assert.deepEqual(said('This can delete files. This can change how Test PC works: apt-get -y install, docker-compose.exe and 3 more. It has a long gap in it. Read it to the end.'), ['This can delete files.', 'This can change how Test PC works.', 'It has a long gap in it.', 'Read it to the end.']);
  assert.deepEqual(said('This command touches a private place: ~/.ssh/id_ed25519.'), ['This command touches a private place: ~/.ssh/id_ed25519.']);
});

test('a card while Beeko speaks: it finishes its sentence, says where the answer is given, and waits', () => {
  const me = answering().do('card', { card: { id: 'c', kind: 'allow' } }); assert.deepEqual(me.took(), [], 'the sentence is said to its end');
  me.spoke().spoke().spoke(); assert.deepEqual(me.took().at(-1), `say: ${LINES.confirm}`); me.spoke().wait(3); assert.deepEqual(me.took(), [], 'the microphone stays closed'); assert.equal(shown(me.state).is, 'asking');
});
test('the connection is lost and found again', () => {
  const me = talking().do('time').do('lost').wait(3); assert.ok(me.took().includes(`say: ${LINES.gone}`)); me.spoke().wait(1); assert.equal(shown(me.state, 'Atlas').text, "Atlas is offline. I'll go on when it's back.");
  me.do('back', {}); assert.deepEqual(me.took(), [`say: ${LINES.back}`]); me.spoke(); assert.deepEqual(me.took(), ['listen']);
});
test('the sound card is closed in the middle of an answer: it rests, and a tap goes on with the same sentence', () => {
  const me = answering().spoke(), { text } = me.state.queue[0]; me.took(); me.do('spoken', { id: me.state.mouth, stopped: true }).wait(20);
  assert.deepEqual([me.took(), shown(me.state).text], [[], 'Tap the microphone to go on.']); me.do('tap'); assert.deepEqual(me.took(), [`say: ${text}`]); me.spoke(); assert.deepEqual(me.took(), ['say: Shall I repeat it?'], 'and then with the rest');
});

test('words that only repeat what Beeko has just said are its own', () => {
  const said = 'The backup of `web-01` is done, and nothing was lost.';
  for (const words of ['nothing was lost', 'and nothing was lost.', 'The backup of web-01 is done', 'is done and nothing']) assert.ok(echoes(words, said), words);
  for (const words of ['was lost', 'nothing was really lost', 'was nothing lost', 'nothing was lost thank you', 'The backup']) assert.ok(!echoes(words, said), words);
  for (const [words, line] of [['yes do it', 'You can say yes do it or no.'], ['stop the server now', 'I will stop the server now.'], ['wait for me please', 'Please wait for me please.']]) assert.ok(!echoes(words, line), `${words} always counts`);
});
test('they are dropped, and the ear opens again; when the person really says the same, it counts', () => {
  const me = talking().do('time').do('reply', { id: 'a' }).do('done', { id: 'a', text: 'I can start the backup now.' }).spoke(); me.took();
  me.hear('start the backup'); assert.equal(me.state.words, '', 'they are not shown'); me.silence('start the backup'); assert.deepEqual(me.took(), ['listen']);
  me.wait(0.5).hear('Start the backup'); assert.equal(me.state.words, 'Start the backup'); me.silence('Start the backup'); assert.deepEqual(me.took(), ['send: Start the backup']);
  const late = talking().do('time').do('news', { text: 'I can start the backup now.' }).spoke().wait(4); late.took(); late.hear('Start the backup').silence('Start the backup'); assert.deepEqual(late.took(), ['send: Start the backup'], 'after a while nobody hears Beeko any more');
  const more = talking().do('time').do('news', { text: 'I can start the backup now.' }).spoke(); more.took(); more.hear('start the backup').hear('start the backup at six').silence('start the backup at six'); assert.deepEqual(more.took(), ['send: start the backup at six']);
  const card = talking().do('time').do('card', { card: { id: 'c', kind: 'question', title: 'Which one?', options: ['The first of them', 'None of them'] } }).spoke().spoke(); card.took(); card.hear('The first of them').silence('The first of them'); assert.deepEqual(card.took(), ['send: The first of them'], 'an answer that was offered counts');
});

test('the microphone opens after the small sound of the beginning', () => { const me = talking({ openAt: 0.3 }).do('time'); assert.deepEqual(me.took(), []); me.wait(0.2); assert.deepEqual(me.took(), []); me.wait(0.2); assert.deepEqual(me.took(), ['listen']); });

/** A conversation at work: the rules, the real state of the app, a server of a few lines, and an ear and a voice that only do what the test says. */
async function working({ voice = { by: 'own', voice: 'beeko', file: { state: 'ready', size: 1 }, service: null } } = {}) {
  const { createHub } = await import('../src/hub.js'), { run } = await import('../src/talk-run.js'), hub = createHub({ lang: 'en' }), sent = [], did = []; let give = null, ear = null, mouth = null, place = null;
  hub.connect((_, onMessage) => { give = onMessage; return { send(message) { sent.push(message); return true; }, close() {}, wake() {} }; });
  give({ type: 'ready', version: 3, hubName: 'atlas', settings: { ready: true, names: { person: '', agent: '' }, ...(voice && { voice }) }, history: [], more: false, busy: false, status: null, cards: [], jobs: [], upcoming: [] });
  const speaking = { wake: () => did.push('wake'), answer: () => did.push('answer'), prepare: (all) => did.push(`prepare ${all.map(({ text }) => text).join(' ')}`), hush() { did.push('hush'); return place; }, speak(one, on) { did.push(`say ${one.text}`); mouth = { ...one, ...on }; } };
  const me = run({ hub }, { listen: (on) => { did.push('listen'); ear = on; return () => did.push('ear closed'); }, speaking, wait: 0.3 });
  return { me, hub, sent, did, give, wait: pass, took: () => did.splice(0), async hear(text) { ear.onwords(text); ear.onend(text); await pass(1500); }, get mouth() { return mouth; }, heardTo(part) { place = { key: mouth.key, part }; }, reply(id, text) { give({ type: 'message', message: { id, role: 'assistant', text: '', at: 1 } }); give({ type: 'delta', id, text }); } };
}
test('one conversation at work: the microphone waits for the small sound, the next two sentences are made ahead, and a tap tells the server how far it was heard', async () => {
  const it = await working(); assert.deepEqual(it.took(), []); await it.wait(200); assert.deepEqual(it.took(), [], 'the small sound is still heard'); await it.wait(300); assert.deepEqual(it.took(), ['wake', 'listen']);
  await it.hear('How is my server?'); const [first] = it.sent.filter(({ type }) => type === 'send'); assert.deepEqual([first.text, first.voice, first.heard], ['How is my server?', true, undefined]); it.took();
  it.reply('a1', 'The disk is almost full. The backup ran. Two services failed. Shall I look? Or'); await it.wait(200);
  assert.deepEqual(it.took(), ['answer', 'say The disk is almost full.', 'prepare The backup ran. Two services failed.']);
  it.mouth.onend(); await it.wait(200); assert.deepEqual(it.took(), ['say The backup ran.', 'prepare Two services failed. Shall I look?']);
  it.heardTo(0.5); it.me.tell('tap'); await it.wait(600); const after = it.took(); assert.equal(after[0], 'hush'); assert.ok(after.includes('listen'));
  await it.hear('No, tell me about the disk.'); const { heard } = it.sent.findLast(({ type }) => type === 'send'); assert.equal(heard.id, 'a1'); assert.ok(heard.upTo > 'The disk is almost full. '.length && heard.upTo < 'The disk is almost full. The backup ran.'.length, `${heard.upTo}`); it.me.end();
});
test('an older server, which has no voice, is not told how far an answer was heard', async () => {
  const it = await working({ voice: null }); await it.wait(500); await it.hear('How is my server?'); it.reply('a1', 'The disk is almost full. The backup ran. '); await it.wait(200); it.heardTo(0.5); it.me.tell('tap'); await it.wait(600); await it.hear('Tell me more.');
  const last = it.sent.findLast(({ type }) => type === 'send'); assert.equal(last.text, 'Tell me more.'); assert.equal('heard' in last, false); it.me.end();
});
