// The key of a voice service, from the phone to the private file and nowhere else. The service is a stand-in on this machine.
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fakeAI, hears, readyPhone, samples, startHub } from './helpers.js';
import { hideSecrets } from '../src/checks.js';
import { heardLine } from '../src/context.js';
import { tellVoice } from '../src/phones.js';
import { VoiceFile } from '../src/voice-file.js';
import { serviceOf } from '../../shared/voices.js';

const KEY = 'voice-key-for-this-test-1234', asked = [];
let service, base;
before(async () => {
  service = createServer((request, answer) => {
    asked.push(request.url);
    if (request.headers['xi-api-key'] !== KEY) { answer.writeHead(401); return answer.end('{}'); }
    if (request.url.startsWith('/v2/voices')) return answer.end(JSON.stringify({ voices: [{ voice_id: 'a', name: 'First' }, { voice_id: 'b', name: 'Second', description: 'Calm' }] }));
    answer.end(Buffer.alloc(120_000, 1));
  }).listen(0, '127.0.0.1');
  await new Promise((done) => service.once('listening', done));
  base = `http://127.0.0.1:${service.address().port}`;
});
after(() => { service.closeAllConnections(); service.close(); });

test('a service that nobody has tried with a real key is not available, and its key goes nowhere', async () => {
  const world = await startHub(), one = await readyPhone(world); world.parts.voiceBase = base; asked.length = 0;
  for (const service of ['elevenlabs', 'cartesia', 'deepgram']) { one.send({ type: 'setVoice', by: 'service', service, key: KEY }); assert.deepEqual(await one.until('settingsError'), { type: 'settingsError', about: 'voice', error: 'Not available yet.' }); }
  assert.deepEqual([asked, world.store.voice()], [[], null]); one.close(); world.close();
});
test('a key is checked, kept in a private file, and never leaves the server', async (t) => {
  serviceOf('elevenlabs').tried = true; t.after(() => { serviceOf('elevenlabs').tried = false; });
  const world = await startHub(); world.parts.voiceBase = base;
  const one = await readyPhone(world), other = await readyPhone(world, null, 'Other phone');
  one.send({ type: 'setVoice', by: 'service', service: 'elevenlabs' }); assert.match((await one.until('settingsError')).error, /Paste the key/);
  one.send({ type: 'setVoice', by: 'service', service: 'elevenlabs', key: 'wrong-key' });
  const refused = await one.until('settingsError'); assert.deepEqual([refused.about, refused.error], ['voice', 'ElevenLabs does not accept this key.']);
  assert.equal(world.store.voice(), null, 'a wrong key is not kept');
  one.send({ type: 'setVoice', by: 'service', service: 'elevenlabs', key: `  ${KEY}\n` });
  const { settings } = await other.until('settings', (message) => message.settings.voice.service);
  assert.deepEqual(settings.voice.service, { id: 'elevenlabs', ready: true, voice: 'a', name: 'First' });
  const path = join(world.folder, 'voice.json');
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).service.key, KEY); if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
  one.send({ type: 'getVoices' }); assert.deepEqual((await one.until('voices')).voices, [{ id: 'a', name: 'First' }, { id: 'b', name: 'Second', about: 'Calm' }]);
  one.send({ type: 'setVoice', by: 'service', service: 'elevenlabs', voice: 'b' }); await one.until('settings', (message) => message.settings.voice.service?.voice === 'b');
  const heard = hears(one);
  one.send({ type: 'trySay', id: 7, voice: 'b' });
  const parts = await heard.whole(7); assert.ok(parts.every(({ kind }) => kind === 'service')); assert.equal(samples(parts), 60_000);
  assert.ok(!JSON.stringify([one.seen, other.seen]).includes(KEY), 'no phone ever sees it');
  assert.ok(!JSON.stringify(world.log.chat({ limit: 50 })).includes(KEY), 'it is not in the chat');
  assert.equal(hideSecrets(`cat voice.json: ${KEY}`, world.store.secrets()).includes(KEY), false, 'the AI does not see it when it reads the file');
  one.send({ type: 'setVoice', by: 'service', service: 'elevenlabs', remove: true }); const gone = await one.until('settings', (message) => !message.settings.voice.service);
  assert.equal(gone.settings.voice.by, 'phone'); assert.ok(!readFileSync(path, 'utf8').includes(KEY), 'removed means deleted');
  one.close(); other.close(); world.close();
});
test('choosing one of the own voices, and what is not there', async () => {
  const world = await startHub(), one = await readyPhone(world);
  assert.deepEqual(one.seen.find((message) => message.type === 'ready').settings.voice, { by: 'phone', voice: 'beeko', file: { state: 'none', size: 0 }, service: null });
  one.send({ type: 'setVoice', by: 'own', voice: 'calm' }); assert.deepEqual((await one.until('settings')).settings.voice.voice, 'calm');
  one.send({ type: 'setVoice', by: 'own', voice: 'nobody' }); assert.equal((await one.until('settingsError')).error, 'I do not have that voice.');
  one.close(); world.close();
});

test('loading the voice, seen from the phone', async () => {
  const world = await startHub(), { parts } = world, one = await readyPhone(world); let there = false;
  one.send({ type: 'voiceFile', do: 'load' }); assert.equal((await one.until('settingsError')).error, 'This server cannot load my voice yet.');
  const pack = { size: 100, there: () => there, whyNot: () => null, whyNotLoad: () => null, damaged: () => [], async remove() { there = false; }, async load(onpart) { onpart(100); there = true; } };
  parts.voiceFile = new VoiceFile({ pack, speak: async () => ({ pace: 0.4 }), tell: () => tellVoice(parts) });
  one.send({ type: 'voiceFile', do: 'load' }); await one.until('voice', ({ voice }) => voice.file.state === 'loading');
  assert.deepEqual((await one.until('voice', ({ voice }) => voice.file.state === 'ready')).voice, { by: 'phone', voice: 'beeko', file: { state: 'ready', size: 100 }, service: null });
  one.send({ type: 'voiceFile', do: 'remove' }); await one.until('voice', ({ voice }) => voice.file.state === 'none');
  one.close(); world.close();
});

// ---- The person speaks into an answer ----

const ANSWER = 'I looked at the services. The backup is done, the disk has room and nginx is running. It was restarted this morning.';
const upTo = (words) => ANSWER.indexOf(words) + words.length;
const LINE = '(You were interrupted. The person heard your last answer only up to: "… The backup is done, the disk has room and nginx is running".)';

test('an answer that was interrupted: the AI is told once how far it was heard, in the same bytes from then on', async () => {
  const world = await startHub(), ai = await fakeAI(), one = await readyPhone(world, ai);
  ai.script = [{ text: ANSWER }, { text: 'Which one?' }, { text: 'All right.' }];
  one.say('How is it going?', { voice: true }); const { message } = await one.until('done');
  const id = one.say('Wait, stop the other one.', { voice: true, heard: { id: message.id, upTo: upTo('nginx is running') + 1, more: 'x' } }); await one.until('done');
  const said = ai.calls[1].body.messages.at(-1).content; assert.ok(said.includes(`Wait, stop the other one.\n\n${LINE}\n\n(Spoken.`), said);
  one.say('The mail relay.'); await one.until('done'); const later = ai.calls[2].body.messages; assert.deepEqual(later.slice(0, ai.calls[1].body.messages.length), ai.calls[1].body.messages);
  assert.equal(JSON.stringify(later).split('You were interrupted').length, 2, 'said once'); assert.ok(!JSON.stringify([one.seen, world.log.chat()]).includes('interrupted'), 'only the AI reads it'); assert.equal(world.log.message(id).text, 'Wait, stop the other one.');
  one.close(); world.close(); ai.close();
});
test('interrupted while the answer was still being written', async () => {
  const world = await startHub(), ai = await fakeAI(), one = await readyPhone(world, ai);
  ai.script = [{ text: ANSWER, hold: true }, { text: 'Which one?' }];
  one.say('How is it going?'); let text = ''; while (text.length < ANSWER.length) text += (await one.until('delta')).text; const { id } = one.seen.find(({ type }) => type === 'delta');
  one.send({ type: 'stop' }); one.say('Stop the other one.', { heard: { id, upTo: upTo('nginx is running') } }); await one.until('done'); await one.until('done');
  const { messages } = ai.calls[1].body; assert.match(messages.at(-2).content, /\[The person stopped this reply here\.\]$/); assert.ok(messages.at(-1).content.endsWith(LINE), messages.at(-1).content);
  one.close(); world.close(); ai.close();
});
test('words from a file are not repeated in the message of the person, which is kept when outside text is taken out', async () => {
  const world = await startHub(), ai = await fakeAI(), one = await readyPhone(world, ai); writeFileSync(join(world.home, 'notes.txt'), 'The door code is 4711.');
  ai.script = [{ calls: [['read_file', { path: 'notes.txt' }]] }, { text: 'It says: The door code is 4711.' }, { text: 'Fine.' }];
  one.say('Read notes.txt'); one.send({ type: 'answer', id: (await one.until('ask')).card.id, choice: 'once' }); const { message } = await one.until('done'); one.say('Stop.', { heard: { id: message.id, upTo: 20 } }); await one.until('done');
  assert.ok(ai.calls.at(-1).body.messages.at(-1).content.includes('(You were interrupted. The person heard only the first 4 words of your last answer.)'), ai.calls.at(-1).body.messages.at(-1).content);
  one.close(); world.close(); ai.close();
});
test('a place that does not fit is passed over, and what the person said counts all the same', async () => {
  const world = await startHub(), ai = await fakeAI(), one = await readyPhone(world, ai);
  one.say('One'); const first = (await one.until('done')).message; one.say('Two'); let last = (await one.until('done')).message; assert.equal(last.text, 'Hello from the fake model.');
  const wrong = [() => ({ id: first.id, upTo: 8 }), () => ({ id: 'nobody', upTo: 8 }), ...[0, last.text.length, 1e9, -1, 1.5, 'all', undefined].map((at) => () => ({ id: last.id, upTo: at })), () => 'x', () => null, () => [], () => ({ id: last.id, upTo: 5 })];
  for (const [i, heard] of wrong.entries()) {
    one.say('And now?', { heard: heard() }); last = (await one.until('done')).message; assert.equal(ai.calls.at(-1).body.messages.at(-1).content.includes('interrupted'), i === wrong.length - 1, String(heard)); // Only the last one fits.
  }
  assert.ok(!one.seen.some(({ type }) => type === 'refused')); one.close(); world.close(); ai.close();
});
test('the line itself: whole words, twelve at most, and no words from outside', () => {
  assert.equal(heardLine({ text: ANSWER }, upTo('I looked at')), '(You were interrupted. The person heard your last answer only up to: "I looked at".)');
  assert.equal(heardLine({ text: ANSWER }, upTo('I looked at') - 1), '(You were interrupted. The person heard your last answer only up to: "I looked".)', 'in the middle of a word, the word before counts');
  assert.equal(heardLine({ text: ANSWER, outside: true }, upTo('I looked at')), '(You were interrupted. The person heard only the first 3 words of your last answer.)');
  assert.equal(heardLine({ text: 'Say "yes"\nor\n\nno. More.' }, 17), '(You were interrupted. The person heard your last answer only up to: "Say \'yes\' or no".)');
  assert.match(heardLine({ text: 'サーバーは正常に動いています。ディスクにも余裕があります。' }, 15), /"サーバーは正常に動いてい.*"/); // Japanese has no spaces.
  assert.ok(heardLine({ text: `${'a'.repeat(3000)} b` }, 3000).length < 300); for (const [text, at] of [[ANSWER, 0], [ANSWER, 1e6], ['', 0], ['...', 2]]) assert.equal(heardLine({ text }, at), '');
});
