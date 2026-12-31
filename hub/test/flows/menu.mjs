// The menu and its pages against a real server, with a second phone that changes the same things.
import assert from 'node:assert/strict';
import { pair } from '../../../shared/connection.js';
import { later } from '../../../shared/later.js';
import { fakeHome, phone } from '../helpers.js';

export const about = 'menu, memory, schedules, skills, home, phones, settings, two phones at once';

export default async function menu(t) {
  const { page, hub } = t;
  const line = (words) => t.here.locator('.slot:not(.going) .lane', { hasText: words }).first();
  const undo = () => page.locator('.toast:not(.gone) button', { hasText: 'Undo' }).last().click();
  const open = async (name) => { if (await page.evaluate(() => document.querySelector('.app').dataset.place) !== 'home') await t.button('Back').click(); await t.at('home'); await t.button('Menu').click(); await t.at('menu'); assert.deepEqual(await t.covered(), []); await t.button(name).click(); await page.waitForTimeout(800); }; // Until the page stands.
  const facts = () => hub.parts.memory.facts().map((fact) => fact.text);
  const focused = async () => { await page.waitForTimeout(100); return page.evaluate(() => document.activeElement.textContent); };
  /** A question that asks for a careful yes. */
  const sure = async (yes) => { await t.at('sheet'); await page.waitForFunction(() => document.querySelector('.sure.is-ready')); await t.button(yes).click(); };
  /** Boxes that must never scroll, and did. */
  const moved = () => page.evaluate(() => [...document.querySelectorAll('html, body, .app, .column, .place, .screen')].filter((box) => box.scrollLeft || box.scrollTop).map((box) => `${box.className} ${box.scrollLeft} ${box.scrollTop}`));
  /** Waits until look() is true on the server. */
  const soon = async (look, what) => { for (let i = 0; i < 600; i++) { if (look()) return; await page.waitForTimeout(50); } assert.fail(`${what} did not happen on the server`); };

  // The handshake has a flow of its own. This phone is paired already.
  await page.goto(t.origin);
  await page.evaluate((saved) => localStorage.setItem('beeko:hub', JSON.stringify(saved)), await pair(t.link(), 'My phone'));
  await page.reload();
  await t.at('home');
  await t.text('What do you need done?').waitFor();
  const other = phone(await pair(t.link(), 'Kitchen tablet'));
  await other.until('ready');

  // ---- The menu ----
  await t.button('Menu').click();
  await t.at('menu');
  assert.equal(await t.button('Chat').getAttribute('aria-current'), 'page');
  assert.match(await t.here.locator('.machine').textContent(), /Test\sPC\s*Connected/);
  await t.shot('menu');
  // The finger slides along the words and lets go on another one.
  await page.waitForTimeout(700);
  const middle = async (name) => { const box = await t.button(name).boundingBox(); return [box.x + 60, box.y + box.height / 2]; };
  await page.mouse.move(...await middle('Chat')); await page.mouse.down(); await page.mouse.move(...await middle('Skills'), { steps: 6 }); await page.mouse.move(...await middle('Memory'), { steps: 4 }); await page.mouse.up();
  await t.at('memory');

  // ---- Memory ----
  await t.button('Add something about you').click();
  await t.field('Add something about you').fill('I take the train on Tuesdays');
  await t.shot('memory-add');
  await t.button('Add').click();
  await t.text('Beeko remembers that now.').or(page.getByText('Beeko remembers that now.')).first().waitFor();
  await line('I take the train on Tuesdays').waitFor();
  assert.deepEqual(facts(), ['I take the train on Tuesdays']);

  // A line of the other phone comes in while the page is open.
  other.send({ type: 'addFact', id: 'other-1', file: 'memory', text: 'The spare key is with Ada' });
  await line('The spare key is with Ada').waitFor();

  await line('I take the train on Tuesdays').getByRole('button').click();
  await t.field('Edit').fill('I take the train on Fridays');
  await t.button('Save').click();
  await line('I take the train on Fridays').waitFor();
  await undo();
  await line('I take the train on Tuesdays').waitFor();
  await soon(() => facts().includes('I take the train on Tuesdays'), 'undoing the change');

  // The other phone forgets the line that is being changed here. The new words are offered, not lost.
  assert.deepEqual(await moved(), []);
  await page.waitForTimeout(600);
  await line('The spare key is with Ada').getByRole('button').click();
  await t.field('Edit').fill('The spare key is with Ben');
  other.send({ type: 'editFact', id: hub.parts.memory.facts().find((fact) => fact.text.includes('Ada')).id, text: '' });
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await line('The spare key is with Ben').waitFor();

  await page.waitForTimeout(600);
  await line('The spare key is with Ben').getByRole('button').click();
  await t.button('Forget').click();
  await soon(() => !facts().some((text) => text.includes('Ben')), 'forgetting');
  await undo();
  await line('The spare key is with Ben').waitFor();
  assert.match(await focused(), /The spare key is with Ben/, 'the focus is on what came back');
  assert.equal(await t.here.getByRole('searchbox').isVisible(), false, 'no search for a few lines');
  for (let i = 0; i < 12; i++) other.send({ type: 'addFact', id: `many-${i}`, file: 'memory', text: `Plant ${i} stands in the ${i % 2 ? 'hall' : 'kitchen'}` });
  await line('Plant 11').waitFor();
  await t.here.getByRole('searchbox').fill('hall plant 7');
  await page.waitForFunction(() => document.querySelectorAll('.place:not([inert]) .slot:not([inert])').length === 1);
  await t.here.getByRole('searchbox').fill('unicorn');
  await t.text('Nothing with “unicorn”.').waitFor();
  await t.here.getByRole('searchbox').fill('');
  await t.shot('memory');

  // ---- Schedules ----
  await open('Schedules');
  await t.text('Ask Beeko to check something every day, or to remind you.').last().waitFor(); // For a moment the page shows the text of a server that does nothing by itself, too.
  await t.shot('schedules-empty');
  await t.text('Remind me every Sunday', { exact: false }).click();
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .composer textarea')?.value.startsWith('Remind me every Sunday'));
  await t.field('Message').fill('');
  hub.parts.schedule.add({ kind: 'reminder', name: 'Water the plants', what: 'water the plants', at: '10:00', days: ['sun'] });
  await open('Schedules');
  await line('Water the plants').waitFor();
  assert.deepEqual(await moved(), []);
  const job = () => hub.parts.schedule.list().find((one) => one.name === 'Water the plants');
  await line('Water the plants').getByRole('switch').click({ force: true });
  await soon(() => job()?.on === false, 'switching off');
  await t.text('Paused').waitFor();
  // The other phone switches it on again.
  other.send({ type: 'setJob', id: job().id, on: true });
  await line('Water the plants').getByRole('switch', { checked: true }).waitFor();
  await line('Water the plants').locator('.hit').click();
  await t.text('The words: water the plants').waitFor();
  await t.shot('schedules-open');
  await t.button('Run now').click();
  await page.getByText('It is in the chat.').waitFor();
  assert.deepEqual(await moved(), []);
  await t.button('Remove').click();
  await undo();
  await line('Water the plants').waitFor();
  assert.ok(job(), 'Undo comes before anything was removed');
  assert.match(await focused(), /Water the plants/, 'the focus is on what came back');
  hub.parts.schedule.add({ kind: 'reminder', name: 'Call the garage', what: 'call the garage', at: '11:00', days: ['mon'] });
  await line('Call the garage').waitFor();
  // Pulled to the left it is removed.
  await page.waitForTimeout(900);
  const box = await line('Call the garage').boundingBox(), y = box.y + box.height / 2;
  await page.mouse.move(box.x + 220, y); await page.mouse.down(); await page.mouse.move(box.x + 20, y, { steps: 8 }); await page.waitForTimeout(80); await page.mouse.up();
  await page.waitForFunction(() => ![...document.querySelectorAll('.place:not([inert]) .slot:not(.going)')].some((slot) => slot.textContent.includes('Call the garage')));
  await soon(() => !hub.parts.schedule.list().some((one) => one.name === 'Call the garage'), 'removing'); // Only after the time for Undo.
  assert.equal(hub.parts.schedule.list().length, 1);

  // The first run of a new task comes at once, and its result stands in the row.
  hub.parts.schedule.add({ kind: 'task', name: 'Morning overview', what: 'Tell me what matters today', at: '08:00', days: ['every day'] });
  await line('Morning overview').waitFor();
  await page.waitForTimeout(600);
  await line('Morning overview').locator('.hit').click();
  await t.text('Done today', { exact: false }).waitFor();
  await t.text('Hello from the fake model.').waitFor();
  await t.shot('schedules-result');

  // ---- Skills ----
  await open('Skills');
  await t.here.locator('.slot').first().waitFor();
  assert.equal(await t.here.locator('.slot').count(), hub.parts.skills.list().length);
  await t.shot('skills');

  // ---- Home ----
  if (!later.smartHome) {
    await t.button('Back').click(); await t.at('home'); await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').waitFor(); assert.equal(await t.button('Lights and home').count(), 0); await t.shot('menu-without-home');
    await page.goBack(); await t.at('home');
  } else {
  const house = await fakeHome({ 'light.kitchen': { state: 'off', room: 'Kitchen' } });
  await open('Lights and home');
  await t.text('Home Assistant is a free program', { exact: false }).waitFor();
  await t.shot('home-empty');
  await t.field('Address').fill(house.url.replace('http://', '')); // As people type it.
  await t.field('Home Assistant token').fill('wrong');
  await t.button('Check and save').click();
  await t.here.getByRole('alert').filter({ hasText: /token/i }).waitFor();
  assert.equal(await t.field('Address').inputValue(), house.url);
  await t.shot('home-wrong');
  await t.field('Home Assistant token').fill('home-token');
  await t.button('Check and save').click();
  await t.text('Connected', { exact: true }).waitFor();
  await line('127.0.0.1').getByRole('button').click();
  await t.button('Disconnect').click();
  await sure('Disconnect');
  await t.at('house');
  await t.text('Home Assistant makes the token', { exact: false }).waitFor();
  house.close();
  }

  // ---- Settings ----
  await open('Settings');
  await t.at('settings');
  const options = () => hub.store.options();
  await line('Think longer').getByRole('switch').click({ force: true });
  await soon(() => options().thinking === false, 'thinking shorter');
  await line('Agent: Beeko').locator('.hit').click();
  await t.field('Your name').fill('Robin');
  await t.field('The name of your agent').fill('');
  await t.button('Save').click();
  await t.text('Enter a name.').waitFor();
  await t.field('The name of your agent').fill('Momo');
  await t.button('Save').click();
  await t.text('Agent: Momo').waitFor();
  await t.text('Your name: Robin').waitFor();
  // The quiet hours stand with everything else that comes by itself, and this row leads there.
  await line('Quiet hours').locator('.hit').click(); await t.at('schedules');
  await t.field('From').fill('23:15');
  await soon(() => options().quiet?.from === '23:15', 'changing the quiet hours');
  // The row says it as the field above does: in the style of this phone.
  const styled = await page.evaluate(() => new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).format(new Date(2026, 0, 1, 23, 15)).replace(/\s/g, '\u00A0'));
  await line('Quiet hours').getByText(styled, { exact: false }).waitFor();
  await t.shot('settings-quiet');
  // The other phone switches them off.
  other.send({ type: 'setOptions', quiet: null });
  await page.waitForFunction(() => [...document.querySelectorAll('.place:not([inert]) .slot')].find((slot) => slot.textContent.includes('Quiet hours')).querySelector('input').checked === false);
  await line('Check-ins').locator('.hit').click();
  await t.field('First time').fill('07:45');
  await t.shot('settings-times');
  await soon(() => options().checkIn[0] === '07:45', 'a check-in');
  await t.button('Back').click(); await t.at('settings'); await page.waitForTimeout(700);
  hub.store.setAllowed([{ id: 'a1', label: 'Read everything in Music', kind: 'folder', at: Date.now(), lastUsed: Date.now(), rule: {} }]);
  other.send({ type: 'removeAllowed', id: 'nothing' });
  await line('Read everything in Music').getByRole('button').click();
  await t.text('Nothing yet').waitFor();
  assert.deepEqual(hub.parts.allow.list(), []);
  await t.shot('settings');
  const chat = t.here.getByRole('button', { name: 'Clear the chat' });
  assert.equal(await chat.evaluate((node) => node.closest('.group').querySelector('h2').textContent), 'Chat');

  // Away: it says so, and a switch that cannot be changed goes back.
  t.away();
  await t.text('Test PC is offline.', { exact: false }).waitFor();
  const think = line('Think longer').getByRole('switch');
  await page.waitForTimeout(1200); // The sentence pushes the rows down.
  await think.click({ force: true });
  await page.locator('.toast.bad').waitFor();
  assert.equal(await think.isChecked(), false);
  await t.shot('settings-away');
  t.back();
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .away').closest('.reveal').inert, null, { timeout: 40_000 });

  // ---- Phones ----
  await open('Phones');
  await line('Kitchen tablet').locator('.hit').click();
  await t.field('Name').fill('My phone');
  await t.button('Save').click();
  await t.text('Another phone already has that name.').waitFor();
  await t.shot('phones-name');
  await t.field('Name').fill('Tablet by the stove');
  await t.button('Save').click();
  await line('Tablet by the stove').waitFor();
  assert.ok(hub.store.devices().some(({ name }) => name === 'Tablet by the stove'));
  await page.waitForTimeout(700);
  await t.button('Remove Tablet by the stove').click();
  await t.at('sheet');
  await t.shot('phones-sure');
  await sure('Remove');
  await t.at('phones');
  await other.link('denied');
  await page.waitForFunction(() => document.querySelectorAll('.place:not([inert]) .slot:not(.going):has(.tile)').length === 1);
  await t.here.locator('.slot:not(.going):has(.tile) .hit').click();
  await t.button('Disconnect this phone').click();
  await sure('Disconnect');
  await t.at('welcome');
  await soon(() => hub.store.devices().length === 0, 'disconnecting');

  // A note lies over no button of a plain sheet, whichever of the two came first.
  await t.demo('chat', 'home');
  const free = async (first) => {
    await page.evaluate((notes) => {
      const app = window.beeko, two = ['One', 'Two'].map((name) => Object.assign(document.createElement('button'), { className: 'wide', textContent: name })), note = () => app.toast('I can use them now.'), open = () => { window.plain = app.sheet({ title: 'A plain sheet', children: two }); };
      if (notes) { note(); open(); } else { open(); note(); }
    }, first === 'note');
    await t.button('Two').waitFor(); await page.waitForTimeout(700); assert.equal(await page.locator('.toast:not(.gone)').count(), 1, 'the note is still there');
    assert.deepEqual(await t.covered(), []); await t.shot(`note-${first}-first`);
    const [note, sheet] = await page.evaluate(() => ['.toast:not(.gone)', '.place:not([inert]) .sheet'].map((one) => { const { top, bottom } = document.querySelector(one).getBoundingClientRect(); return { top, bottom }; }));
    assert.ok(note.bottom <= sheet.top, `the note ends at ${note.bottom}, and the sheet begins at ${sheet.top}`);
    await page.evaluate(() => window.plain.close()); await page.waitForTimeout(900);
  };
  await free('note'); await free('sheet');
}
