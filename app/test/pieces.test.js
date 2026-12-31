// How much is asked at once, so that the sound never runs dry, and where a sentence may be cut. Works with numbers and words only: servers that are quick, busy and slow.
import assert from 'node:assert/strict';
import test from 'node:test';
import { forEar } from '../../shared/say.js';
import { soundOf, wide, work } from '../../shared/voices.js';
import { goTogether, leans, toSpeech } from '../src/aloud.js';
import { cut, LEAST, MOST, Pace } from '../src/pieces.js';
import { answers } from './answers.js';

const text = 'The largest folder is the Docker image store, which holds forty old images that no container uses any more, and removing them would give you back about sixty gigabytes.';
const all = (words, most, times) => { const out = []; for (let rest = words; rest;) { const [piece, left] = cut(rest, most, times); out.push(piece); assert.notEqual(left, rest); rest = left; } return out; }, bare = (words) => words.replace(/[\s,;:]/g, '');

test('a piece ends at a comma or before a word like "and", and a sentence without such a place stays whole', () => {
  assert.deepEqual(cut(text, 60), ['The largest folder is the Docker image store,', 'which holds forty old images that no container uses any more, and removing them would give you back about sixty gigabytes.']);
  assert.equal(cut('The photo library restarted at two in the night because the memory was full.', 45)[0], 'The photo library restarted at two in the night,');
  assert.deepEqual(cut('Your home server has been running for forty-one days without a single restart.', LEAST), ['Your home server has been running for forty-one days without a single restart.', '']);
  assert.deepEqual(cut('Somebody opened the login page of your router two hundred times in the last hour from an address in your own network.', 45), ['Somebody opened the login page of your router two hundred times,', 'in the last hour from an address in your own network.'], 'a very long one goes on before a word like "in"');
  assert.deepEqual(all('a'.repeat(400), MOST), ['a'.repeat(400)], 'never inside a word');
  assert.deepEqual(cut('昨夜、二つのサービスが止まりましたが、原因はもう調べてありますので、心配しないでください。', 20, wide('ja')), ['昨夜、二つのサービスが止まりましたが、', '原因はもう調べてありますので、心配しないでください。']);
});
/** Says an answer on a server that needs k times the time of the measured one. Returns its sentences as lists of pieces, and the silences before each piece, those inside a sentence apart. */
function say(k, answer, lang = 'en') {
  const how = { lang }, pace = new Pace(), said = [], inside = [], between = []; let now = 0, end = 0, first = true, ready = 0; const list = toSpeech(answer, true).sentences;
  if (goTogether(...list)) list.splice(0, 2, list.slice(0, 2).join(' '));
  for (const sentence of list) {
    const pieces = []; for (let rest = forEar(sentence, how).say; rest;) {
      const { quick, most } = first ? pace.first(how) : pace.next(Math.max(0, end - now), how), [piece, left] = cut(rest, most, wide(lang)), sound = soundOf(piece.length, how), took = k * work(sound, quick) + 0.05;
      now += took; pace.learn(sound, quick, took); if (first) ready = end = now; else (pieces.length ? inside : between).push(Math.max(0, now + 0.06 - end));
      pieces.push(piece); end = Math.max(end, now) + sound + (left ? 0.12 : 0.42); rest = left; first = false; if (end - now > 8) now = end - 8;
    }
    said.push({ whole: forEar(sentence, how).say, pieces });
  }
  return { said, inside, between, ready };
}
test('hundreds of ordinary answers on quick and slow servers: no broken word, no lone full stop, no short sentence in two, and no stop after "the" or "your"', () => {
  assert.ok(answers.length > 250); let cuts = 0;
  for (const k of [0.4, 0.7, 1, 1.3, 1.8, 3]) for (const [lang, answer] of answers) for (const { whole, pieces } of say(k, answer, lang).said) {
    const told = `${k}: ${pieces.join(' | ')}`, joined = ['ja'].includes(lang) ? '' : ' '; cuts += pieces.length - 1;
    assert.equal(bare(pieces.join('')), bare(whole), told); if (pieces.length < 2) continue;
    assert.deepEqual(pieces.join(joined).replace(/[,;:]/g, '').split(/\s+/), whole.replace(/[,;:]/g, '').split(/\s+/), `a word is broken: ${told}`);
    assert.ok(pieces.every((piece) => /\p{L}{2}/u.test(piece)), `nothing to say in it: ${told}`); assert.ok(whole.length > 60 / wide(lang), `too short to be cut: ${told}`);
    for (const piece of pieces.slice(0, -1)) { assert.ok(whole.includes(piece) || !leans(piece.replace(/,$/, '')), `it stops after a word that leans on the next: ${told}`); assert.ok(piece.length >= 24 / wide(lang), told); }
  }
  assert.ok(cuts > 500, 'and long ones are still cut');
});
test('on a quick and on a normal server there is no silence inside a sentence, on a busy one a short one now and then', () => {
  const inside = (k) => answers.flatMap(([lang, answer]) => say(k, answer, lang).inside);
  for (const k of [0.4, 0.7, 1]) { const worst = Math.max(...inside(k)); assert.ok(worst < 0.15, `${k}: ${worst.toFixed(2)}`); }
  const busy = inside(1.3); assert.ok(busy.filter((gap) => gap > 0.5).length < busy.length * 0.08, `${busy.filter((gap) => gap > 0.5).length} of ${busy.length}`);
  const first = answers.map(([lang, answer]) => say(1, answer, lang).ready); assert.ok(Math.max(...first) < 2.7, `${Math.max(...first)}`); assert.ok(first.reduce((sum, one) => sum + one, 0) / first.length < 1.5);
});
test('a server that is known to be slow begins with the whole first sentence, when it can make it in three seconds', () => {
  const pace = new Pace(), one = 'The website was down for six minutes this morning because the database had to restart.'; assert.equal(cut(one, pace.first().most)[1], 'because the database had to restart.');
  for (let i = 0; i < 4; i++) pace.learn(3, true, 1.45 * work(3, true)); assert.ok(pace.factor > 1.4); assert.equal(cut(one, pace.first().most)[1], ''); assert.ok(pace.first().most < 95);
  for (let i = 0; i < 9; i++) pace.learn(3, true, 3 * work(3, true)); assert.equal(pace.first().most, 45, 'one that is far too slow makes nobody wait still longer');
});
test('Japanese and Korean are measured by their sound: the same server is as quick in them as in English', () => {
  const pace = new Pace(); for (const [sound, took] of [[2.9, 1.56], [9.4, 3.71], [2.4, 1.34], [7.7, 2.76]]) pace.learn(sound, true, took); // Measured, see mouth.test.js.
  assert.ok(pace.factor > 0.75 && pace.factor < 1.1, `${pace.factor}`); assert.ok(pace.next(6, { lang: 'ja' }).most < pace.next(6, { lang: 'en' }).most / 2); assert.equal(pace.first({ lang: 'ko' }).most, 21);
});
test('a very short first sentence is said together with the next one, not one that has a sound of its own', () => {
  assert.equal(goTogether('Yes.', 'The mail server is running again.'), true); assert.equal(goTogether('Yes.'), false); assert.equal(goTogether('Done.', 'The mail server is running again.'), false, 'this one is in the app'); assert.equal(goTogether('The backup is done.', 'Nothing was lost.'), false); assert.equal(goTogether('Yes.', 'The code is in the chat.'), false);
});
