// What the sheet of a phone that lends says, and that nothing leaves it beyond what the sheet names. The sheet itself is tried in hub/test/flows/lend.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkFromPhone } from '../../shared/from-phone.js';
import { contactOf, daysOf, eventsOf, factsOf, spotOf, titleOf, troubleOf } from '../src/lend.js';
import { linesOf } from '../src/pages/parts/lend.js';

const server = 'atlas', settings = { baseUrl: 'https://ai.example/v1', local: false, images: true };

test('the title names what and how often, and the days in words', () => {
  assert.equal(titleOf({ what: 'place' }, 'Beeko'), 'Send your place to Beeko, once?');
  assert.equal(titleOf({ what: 'calendar', from: '2026-12-24', to: '2026-12-31' }, 'Beeko').replace(/ \d{4}/, ''), "Your phone's calendar for 24 to 31 December?");
  assert.equal(titleOf({ what: 'contact', name: 'Mia' }, 'Beeko'), 'Choose Mia from your contacts?');
  assert.equal(titleOf({ what: 'contact' }, 'Beeko'), 'Choose one of your contacts?');
  assert.deepEqual([['2026-12-24'], ['2026-12-24', '2026-12-31'], ['2026-11-28', '2026-12-02'], ['2026-12-28', '2027-01-02']].map(([from, to]) => daysOf(from, to, 2026)),
    ['24 December', '24 to 31 December', '28 November to 2 December', '28 December 2026 to 2 January 2027']);
});

test('the box says what goes and to whom, and tells the truth about each kind of AI', () => {
  assert.equal(factsOf({ what: 'place' }, { server, settings }), 'What: Where this phone is, to about 100 m\nGoes to: atlas and the AI service at ai.example');
  assert.match(factsOf({ what: 'place', exact: true }, { server, settings }), /to the metre\n/);
  assert.match(factsOf({ what: 'calendar' }, { server, settings: { ...settings, local: true } }), /Goes to: atlas and your own AI$/);
  assert.match(factsOf({ what: 'photo' }, { server, settings: { ...settings, images: false } }), /Goes to: atlas\. Your AI model cannot see pictures\.$/);
});

test('an error says what helps, in the app and in a browser', () => {
  assert.match(troubleOf('place', 'denied', 'Beeko', true), /settings of your phone/);
  assert.match(troubleOf('photo', 'denied', 'Beeko', false), /^This page may not use the camera\. Tap the sign next to the address/);
  for (const what of ['place', 'photo', 'contact', 'calendar']) for (const why of ['denied', 'none', 'nobody']) assert.match(troubleOf(what, why, 'Beeko', true), /^[A-Z][^-–—]+\.$/);
});

test('a place is rounded before it leaves the phone', () => {
  assert.deepEqual(spotOf({ lat: 52.5200066, lon: -13.4049540, near: 11.2 }), { lat: 52.52, lon: -13.405, near: 100 });
  assert.deepEqual(spotOf({ lat: 52.5200066, lon: -13.4049540, near: 11.2 }, true), { lat: 52.52001, lon: -13.40495, near: 12 });
});

test('whatever the phone gives fits through the line', () => {
  const fits = (more) => assert.deepEqual(Object.keys(checkFromPhone({ type: 'lent', id: 'l1', ok: true, ...more })), ['message']);
  const long = 'x'.repeat(5000);
  fits({ contact: contactOf({ name: long, numbers: [long, ' ', '+49 171 2345678', '+49 171 2345678', ...Array.from({ length: 30 }, (_, i) => `${i}0000`)], mails: [long], notes: long }) });
  assert.deepEqual(contactOf({ name: ' ', numbers: ['+49 171 2345678', '+49 171 2345678'] }), { name: '+49 171 2345678', numbers: ['+49 171 2345678'] });
  assert.equal(contactOf({ name: '', numbers: [] }), null); assert.equal(contactOf(), null);
  const events = eventsOf(Array.from({ length: 300 }, () => ({ title: long, start: '2026-12-24T18:00:00+01:00', end: '', where: long, notes: long })));
  assert.deepEqual([events.length, events[0].end], [100, '2026-12-24T18:00:00+01:00']);
  fits({ events }); fits({ events: eventsOf([{ title: null, start: '2026-12-24', end: '2026-12-25', whole: true }]) }); fits(spotOf({ lat: 1, lon: 1 }));
});

test('the page says what this phone lends, and what needs the phone app', () => {
  const texts = (...all) => linesOf(...all).map(({ text }) => text);
  assert.deepEqual(texts(['place', 'photo'], false).slice(2), ['This needs the phone app.', 'This needs the phone app.']);
  assert.deepEqual(texts([], false).slice(0, 2), ['A browser can do this only over HTTPS.', 'A browser can do this only over HTTPS.']);
  assert.ok(texts(['place', 'photo', 'contact', 'calendar'], true).every((text) => !/needs|HTTPS/.test(text)));
  assert.match(texts(['calendar'], true, true)[3], /without asking/);
});
