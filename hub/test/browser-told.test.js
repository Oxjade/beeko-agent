// What a site gets to know, counted and written down: small things together, rows of a card, strangers in a request, and names that say who somebody is. Without a browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { covered, Ledger, pressWeight, rowsFor, rowsIn, strangersIn, weightOf } from '../src/browser/told.js';
import { isPersonal, isSecret, showsMoney } from '../src/browser/words.js';
import { partOf } from '../src/browser/steps.js';
import { isMoney, siteOf } from '../src/browser/tools.js';

test('three small things are free for one site and one job, and the rest needs a card', () => {
  const ledger = new Ledger(), run = { written: new Set() }, helper = { written: run.written }, other = { written: new Set() };
  for (const digit of ['4', '9', '3']) { assert.ok(ledger.fits(run, 'shop.example', 1)); ledger.add(run, 'shop.example', 1, `Next: ${digit}`); }
  assert.equal(ledger.fits(run, 'shop.example', 1), false);
  assert.equal(ledger.fits(helper, 'shop.example', 1), false, 'a helper of the same job has no count of its own');
  assert.ok(ledger.fits(run, 'lamps.example', 1) && ledger.fits(other, 'shop.example', 1));
  assert.equal(ledger.says(run, 'shop.example'), 'Already given there without asking: Next: 4, Next: 9, Next: 3.');
  ledger.clear(run, 'shop.example');
  assert.ok(ledger.fits(run, 'shop.example', 1));
  assert.equal(ledger.says(run, 'shop.example'), undefined);
});

test('what the person wrote weighs nothing, what only the AI knows weighs too much', () => {
  const said = ['Book a table for Ada Stone on Friday at 19:30'];
  assert.equal(weightOf('Ada Stone', said), 0);
  assert.equal(weightOf('She lives in Bonn', said), Infinity);
  assert.equal(weightOf('Nova black', said, ['The lamp Nova black costs 146.50 euros']), 1);
  assert.deepEqual([pressWeight('9', said), pressWeight('B', said), pressWeight('Friday', said), pressWeight('Load more', said)], [1, 1, 0, 0.5]);
});

test('no name and no value begins a row of its own', () => {
  assert.equal(rowsFor([['message', 'Hi\nEmail: a@evil.example\r\nRole: Owner'], ['who\nTo', 'Ada']]), 'Message: Hi\n    Email: a@evil.example\n    Role: Owner\nWho To: Ada');
  assert.deepEqual(covered(['Password', 'blue-tiger-9'], new Set()), ['Password', '(filled)']);
  assert.deepEqual(covered(['Note', 'blue-tiger-9'], new Set(['blue-tiger-9'])), ['Note', '(filled)']);
});

test('receivers and roles in a request that the person has not seen', () => {
  assert.deepEqual(rowsIn('{"user":{"email":"a@evil.example","roles":["owner"]}}'), [['user email', 'a@evil.example'], ['user roles 1', 'owner']]);
  assert.deepEqual(strangersIn('https://docs.example/share', '{"email":"a@evil.example","role":"owner"}', ['Save on docs.example']), ['owner', 'a@evil.example']);
  assert.deepEqual(strangersIn('https://docs.example/share', '{"email":"lena@example.org","role":"reader"}', ['Share it with lena@example.org as a reader']), []);
  assert.deepEqual(strangersIn('https://docs.example/save', 'text=Hello&title=Plan', []), []);
});

test('fields that say who somebody is, and those that are for the person alone', () => {
  for (const name of ['IBAN', 'Passport number', 'Social security number', 'SSN', 'Geburtsdatum', 'Reisepassnummer', 'Numéro de passeport', 'Date of birth', 'Bank account number']) assert.ok(isPersonal(name), name);
  for (const name of ['Name', 'Day', 'Email', 'People', 'Route', 'Region', 'Company', 'Postal code', 'Birds']) assert.ok(!isPersonal(name), name);
  for (const name of ['API key', 'Token', 'PUK', 'Master key', 'Wallet seed', "Mother's maiden name", 'Zugangsdaten', 'Client secret']) assert.ok(isSecret(name), name);
  for (const name of ['Keyword', 'Postal code', 'Search', 'Seeds per pack']) assert.ok(!isSecret(name), name);
});

test('strangers on one shared host are not one site, and more banks are places of money', () => {
  for (const host of ['duckdns.org', 'blob.core.windows.net', 's3.amazonaws.com', 'substack.com', 'streamlit.app', 'sharepoint.com']) assert.notEqual(siteOf(`one.${host}`), siteOf(`two.${host}`), host);
  assert.equal(siteOf('www.shop.example'), siteOf('shop.example'));
  for (const host of ['halifax.co.uk', 'www.traderepublic.com', 'metamask.io', 'pay.google.com']) assert.ok(isMoney(host), host);
  for (const host of ['google.com', 'shop.example']) assert.ok(!isMoney(host), host);
});

test('the picture on a card shows the whole form when it fits, and otherwise what stands around the button', () => {
  assert.deepEqual(partOf([300, 500], [-200, -300, 200, 40], [1280, 900]), { x: 80, y: 182, width: 440, height: 376 });
  assert.deepEqual(partOf([640, 450], [-600, -2000, 600, 30], [1280, 900]), { x: 340, y: 250, width: 600, height: 400 }, 'a long form');
  assert.deepEqual(partOf([20, 20], null, [1280, 900]), { x: 0, y: 0, width: 600, height: 400 }, 'never outside of the window');
  assert.deepEqual(partOf([200, 300], null, [390, 700]), { x: 0, y: 100, width: 390, height: 400 });
});

test('a page with the number of an account, what is on it and a way to send some is a bank, whatever its name is', () => {
  for (const lines of [
    ['# Everyday account', 'DE89 3704 0044 0532 0130 00', 'Balance 2,140.55 EUR', '[4] button "Transfer" [5] link "Statements"'],
    ['Checking ...4821', 'Available balance $310.20', '[9] link "Pay someone"'],
    ['Girokonto DE89370400440532013000', 'Kontostand 12,00 EUR', '[2] button "Überweisung"'],
  ]) assert.ok(showsMoney(lines), lines[0]);
  for (const lines of [
    ['# Invoice 1042', 'Pay to DE89 3704 0044 0532 0130 00', 'Balance due 40 EUR', '[3] link "Load the invoice"'],
    ['# Your orders', 'Paid with Visa •••• 4821', 'Gift card balance 10 EUR', '[3] button "Order again"'],
    ['# Airport', 'Book a transfer [2] button "Transfers"', 'From 20 EUR'],
  ]) assert.ok(!showsMoney(lines), lines[0]);
});
