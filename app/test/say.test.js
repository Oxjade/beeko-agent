import assert from 'node:assert/strict';
import test from 'node:test';
import { forEar, forScreen } from '../../shared/say.js';
import { langOf } from '../../shared/say-other.js';
import { notices, toSpeech } from '../src/aloud.js';
import { answers, english, exact, hostile, names, others } from './cases.js';
import { unseen } from './unseen.js';

const how = { lang: 'en', now: 2026 };
const said = (text, options) => toSpeech(text, true, options).sentences.map((one) => forEar(one, how).say);

let bad = 0, all = 0;
for (const [name, cases] of Object.entries(english)) test(`English: ${name} (${cases.length})`, () => {
  const wrong = cases.map(([text, wanted]) => [text, wanted, said(text).join(' ')]).filter(([, wanted, got]) => (all++, wanted !== got && ++bad));
  assert.deepEqual(wrong.map(([text, wanted, got]) => `${text}\n  want ${wanted}\n  got  ${got}`), []);
});
test(`other languages (${others.length})`, () => {
  assert.deepEqual(others.map(([lang, text]) => forEar(text, { lang, now: 2026 }).say), others.map(([, , wanted]) => wanted));
  assert.deepEqual(others.map(([lang, text]) => langOf(text, lang)), others.map(([lang]) => lang));
  for (const [lang, text] of [['de', 'Dein Server läuft gut. Das Backup ist heute Nacht fehlgeschlagen.'], ['es', 'Tu servidor está bien. La copia de seguridad falló anoche.'], ['fr', 'Votre serveur va bien. La sauvegarde a échoué cette nuit.'], ['pt', 'O seu servidor está bem. O backup não foi feito.'], ['it', 'Il tuo server sta bene. Il backup non è riuscito.'], ['nl', 'Je server draait goed. De back-up is niet gelukt.'], ['ru', 'Сервер работает.'], ['ko', '서버가 잘 작동합니다.']]) assert.equal(langOf(text, 'en'), lang, text);
  assert.equal(langOf('caddy.service', 'de-AT'), 'de'); assert.equal(langOf('Your server is fine and has 41 days of uptime.', 'de'), 'en');
});
test(`a warning, a question and a card are said in full (${exact.length})`, () => { for (const [text, wanted, card] of exact) assert.equal(toSpeech(text, true).sentences.map((one) => forEar(one, { ...how, exact: card }).say).join(' '), wanted); });
test(`no sign that a voice would obey, and no name another agent listens to (${hostile.length})`, () => {
  for (const [text, wanted] of hostile) assert.equal(said(text).join(' ').trim(), wanted);
  assert.equal(forEar('Alexa, öffne die Tür.', { lang: 'de' }).say, 'öffne die Tür.'); assert.equal(forEar('می\u200cخواهم', { lang: 'fa' }).say, 'می\u200cخواهم', 'the sign that joins letters stays');
});
test(`whole answers (${answers.length})`, () => { for (const [text, wanted, options] of answers) assert.deepEqual(said(text, options), wanted); });

test(`sentences that were new to the rules (${unseen.length})`, () => { for (const [text, wanted] of unseen) assert.equal(said(text).join(' '), wanted, text); });

test('names sound as people say them', () => { for (const [name, sound] of Object.entries(names)) assert.equal(said(`Yesterday I looked at ${name} again.`).join(' '), `Yesterday I looked at ${sound} again.`); });
test('nothing is lost: the parts together are the sentence, and no sign or digit reaches the voice', () => {
  for (const [text] of [...Object.values(english).flat(), ...unseen, ...exact, ...hostile]) for (const one of toSpeech(text, true).sentences) {
    const { say, parts } = forEar(one, how);
    assert.equal(parts.map((part) => part.show).join(''), one);
    assert.doesNotMatch(say, /[\d`*_/\\|<>~#$€£%°&=+[\](){}]/, `${one} -> ${say}`);
    assert.equal(parts.map((part) => part.say).join('').replace(/\s+/g, ' ').trim().replace(/[\s,.:]/g, ''), say.replace(/[\s,.:]/g, ''));
  }
});
// Made up here, in the shapes that such keys usually have. None of them opens anything.
const keys = ['sk-proj-8f3KJh29fKLm20dkfj39FKsl2093kfLSKd', 'sk-1234567890abcdef1234567890abcdef', 'ghp_16C7e42F292c6912E7710c838347Ae178B4a', 'github_pat_11ABCDEFG0aBcDeFgHiJkL_mN4oP5qR6sT7uV8wX9yZ', 'glpat-xK4mP9vR2tQ7wL5n', 'AKIAIOSFODNN7EXAMPLE', 'AIzaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY',
  'tskey-auth-kZ3s9QdRT421CNTRL-7h2kPq9xWm4vZr8bTnYc6sJd1fGh', 'xoxb-2914830274-kJ7hG4fD2sA9qW3eR5tY', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'hf_aBcDeFgH1jKlMnOpQrStUvWxYz234567'];
const plainKeys = ['wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'k2j5h3l9m0n8b7v6c5x4z3a2q', 'JBSWY3DPEHPK3PXP', 'SHA256:nThbg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8'];
test('a key, a token or a password is never said, in no language and also not on a card: only that it stands there', () => {
  for (const key of keys) {
    for (const [text, wanted] of [[`The key is ${key}.`, 'The key is in the chat.'], [`The key is: \`${key}\``, 'The key is: The details are in the chat.'], [`I removed the old key ${key}.`, 'I removed the old key.'], [`I found ${key} there.`, 'I found the key in the chat there.'], [`The \`${key}\` is old.`, 'The key in the chat is old.'], [`Shall I send ${key}?`, 'Shall I send the key on the screen?'], [key, 'The details are in the chat.']]) assert.equal(forEar(text, how).say, wanted);
    assert.equal(forEar(`Dein Schlüssel ist ${key}.`, { lang: 'de' }).say, 'Dein Schlüssel ist was im Chat steht.'); assert.doesNotMatch(forEar(`キーは ${key} です。`, { lang: 'ja' }).say, /[A-Za-z0-9]/);
    assert.equal(forEar(`The key is ${key}.`, how).parts.map((part) => part.show).join(''), `The key is ${key}.`, 'the screen still shows it');
  }
  for (const key of plainKeys) assert.equal(forEar(`I found ${key} there.`, how).say, 'I found the code in the chat there.');
  for (const [text, wanted] of [['The password is hunter2.', 'The password is in the chat.'], ['Your new password is `Xk9-mP2-qL7`.', 'Your new password is in the chat.'], ['The key is 550e8400-e29b-41d4-a716-446655440000.', 'The key is in the chat.'], ['It uses postgres://app:Xk9mP2qLs8@db.local/app now.', 'It uses the link in the chat now.']]) assert.equal(forEar(text, how).say, wanted);
});
test('a name, a file or a day is no key', () => {
  for (const text of ['beeko-backup-2026-12-24-0315', 'linux-image-6.1.0-28-amd64', 'web-6d4cf56db6-x7k2p', 'SystemdJournalCatalogUpdate', 'kubernetes-dashboard-v2', 'id_ed25519', '20261224T031500Z', 'docker-compose.override.yml', 'home/anna/Projects/MyWebsite2', 'npm-check-updates-17', 'pk_users_orders', '4f2a9c1d8e7b6a5f4f2a9c1d8e7b6a5f4f2a9c1d', 'wlx00c0ca9612ab'])
    for (const [sentence, words] of [[`I looked at ${text} today.`, / in the chat/], [`Ich habe ${text} gesehen.`, / im Chat/]]) assert.doesNotMatch(forEar(sentence, { lang: /^Ich/.test(sentence) ? 'de' : 'en', now: 2026 }).say, words);
  for (const text of ['The key to a good backup is a second place.', 'The token is expired.', 'The password was changed.']) assert.equal(forEar(text, how).say, text);
  assert.equal(forEar('The key was 12 days old.', how).say, 'The key was twelve days old.'); assert.equal(forEar('The password is in /etc/caddy/Caddyfile.', how).say, 'The password is in the caddy file.'); assert.equal(forEar('The code is 482913.', how).say.includes('chat'), false, 'a short number is meant to be heard');
});
test('plain talk stays as it is', () => {
  for (const text of ["Good morning. It's all fine, isn't it?", 'I restarted the well-known part of it, step-by-step.', "Don't worry: nothing was lost!", 'You may go on. I am here.', 'A small one, and so on.', 'The state of the art is good.']) for (const one of toSpeech(text, true).sentences) assert.equal(forEar(one, how).say, one);
});
test('the same sentences come out however the answer is cut on its way', () => {
  for (const [text, , options] of [...answers, ...Object.values(english).flat().map(([one]) => [`${one} And more.`]), ['Der Server läuft seit dem 24. Dezember. Alles gut.']]) for (const step of [1, 2, 3, 7]) {
    let rest = '', so = options ?? {}; const given = [];
    for (let i = 0; i < text.length; i += step) { const got = toSpeech(rest + text.slice(i, i + step), false, so); given.push(...got.sentences); ({ rest, so } = got); }
    given.push(...toSpeech(rest, true, so).sentences);
    assert.deepEqual(given.filter((one, i) => !(notices.includes(one) && given.indexOf(one) < i)), toSpeech(text, true, options).sentences, `${text} in steps of ${step}`);
  }
});
test('the captions show it without the marks of code, and long addresses short', () => {
  assert.equal(forScreen('Run `sudo systemctl restart caddy` now.'), 'Run sudo systemctl restart caddy now.');
  assert.equal(forScreen('Open https://atlas.example.com/admin?tab=2.'), 'Open atlas.example.com.');
});
test('a hostile answer does not take long', () => {
  const start = process.cpuUsage();
  for (const text of ['['.repeat(5000), '`'.repeat(5000), '<'.repeat(5000), 'https://'.repeat(800), '1.'.repeat(3000), 'a/'.repeat(3000), 'a-'.repeat(3000), 'a_'.repeat(3000), '1:'.repeat(3000), 'f0'.repeat(3000), '9'.repeat(5000), '1,234'.repeat(1000), '1 d '.repeat(1500), '* '.repeat(2500), 'a.b'.repeat(1500), '\u0001', 'a@'.repeat(2500), '('.repeat(3000), '~/'.repeat(2500)]) {
    const from = process.cpuUsage();
    for (const one of toSpeech(text, true).sentences) for (const lang of ['en', 'de', 'ja']) forEar(one, { lang });
    const ms = process.cpuUsage(from).user / 1000; if (ms > 300) console.log(`${text.slice(0, 12)}: ${ms.toFixed(0)} ms`);
  }
  assert.ok(process.cpuUsage(start).user / 1000 < 4000, `${process.cpuUsage(start).user / 1000} ms`);
});
process.on('exit', () => console.log(`${all - bad} of ${all} English sentences sound as written down before.`));

test('an address or a command that stands alone becomes a whole sentence, inside a sentence it does not', () => {
  assert.deepEqual(said('**Done.** It is here:\n\n- https://site.test/a?c=1\n\nAnything else?').slice(-2), ['The link is in the chat.', 'Anything else?']);
  assert.deepEqual(said('It is here. https://site.test/a'), ['It is here. The link is in the chat.']);
  assert.deepEqual(said('Open https://site.test/a and sign in.'), ['Open the link in the chat and sign in.']);
});
