// Every way to answer a card, and every way not to answer it by accident. Real taps, a real hub, and the commands it would run.
import assert from 'node:assert/strict';
import { readyPhone } from '../helpers.js';

export const about = 'cards: tap, hold, tap too early, twice, why, pull away, second phone, question, offline';

const run = (command, more) => ({ calls: [['run_command', { why: 'Try something', command, ...more }]] });

export default async function cards(t) {
  const { page, ai, hub } = t, { ran } = hub.platform;
  await t.pair();
  const finger = await t.context.newCDPSession(page);
  const touch = (type, spot) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: spot ? [spot] : [] });
  const middle = async (name) => { const box = await t.button(name).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  /** Waits until the card may be answered: it has arrived and nothing moved for a moment. */
  const ready = async (words) => { await t.text(words, { exact: false }).first().waitFor(); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); };
  const ask = async (turn, words) => { for (let n = 0; n < 200 && hub.parts.runs.view().busy; n++) await page.waitForTimeout(50); ai.script.push(turn); await t.say('Please do it'); await t.at('sheet'); if (words) await ready(words); };
  const calm = async () => { await t.at('chat'); await page.waitForFunction(() => !document.querySelector('.asking')); };

  // Tapping wildly where the button will be, while the card is still coming, allows nothing.
  await ask(run('echo first'));
  for (let i = 0; i < 25; i++) await page.touchscreen.tap(195, 650 + (i % 4) * 25);
  assert.deepEqual(ran, []);
  await ready('echo first');
  assert.deepEqual(await t.covered(), []);
  await t.shot('command');
  await t.button('Run').tap();
  await calm();
  assert.deepEqual(ran.map(({ command }) => command), ['echo first']);

  // Pages that come straight from the server have no clipboard in most browsers. Copying works all the same.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await t.button('Copy this reply').tap();
  await page.waitForTimeout(200);
  await t.field('Message').focus();
  await page.keyboard.press('Control+V');
  assert.equal(await t.field('Message').inputValue(), 'Hello from the fake model.');
  await t.field('Message').fill('');

  // Two cards in a row. Tapping on and on answers only the first, and nothing below it opens. The taps come on time, however slow the page is.
  await ask({ calls: [['run_command', { why: 'One', command: 'echo one' }], ['run_command', { why: 'Two', command: 'echo two' }]] }, 'echo one');
  const spot = await middle('Run');
  await Promise.all(Array.from({ length: 8 }, async (_, i) => { await page.waitForTimeout(i * 90); await page.touchscreen.tap(spot.x, spot.y); }));
  await ready('echo two');
  assert.deepEqual(ran.map(({ command }) => command).slice(1), ['echo one']);

  // No, and why. The AI hears the reason.
  await t.button("Deny").tap();
  await t.text('Tell Beeko why').waitFor();
  assert.deepEqual(hub.parts.allow.cards(), [], 'the no counts before any reason');
  const asked = ai.calls.length;
  await t.field('Your reason').fill('That is the wrong one');
  assert.deepEqual(await t.covered(), []);
  await t.shot('why');
  await page.waitForTimeout(700);
  assert.equal(ai.calls.length, asked, 'Beeko waits for the reason');
  await t.button('Send').tap();
  await calm();
  assert.equal(ran.length, 2);
  assert.match(JSON.stringify(ai.calls.at(-1).body), /That is the wrong one/);

  // Walking away from the question why does not take the no back, and the card does not come again.
  await ask(run('echo walk'), 'echo walk');
  await t.button("Deny").tap();
  await t.text('Tell Beeko why').waitFor();
  await page.goBack();
  await calm();
  await t.button('Stop').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.querySelector('.card-bar').inert), true);
  assert.equal(ran.length, 2);

  // Another phone cannot allow what was refused here, whatever happens to this phone right after the tap.
  const tablet = await readyPhone(hub, null, 'Tablet');
  for (const [i, then] of [() => {}, () => t.away(), () => page.goto('about:blank')].entries()) {
    await ask(run(`echo never ${i}`), `echo never ${i}`);
    const { card } = await tablet.until('ask', (message) => message.card.exact === `echo never ${i}`);
    await t.button("Deny").tap();
    await tablet.until('asked', ({ id }) => id === card.id);
    await then();
    await page.waitForTimeout(1500);
    tablet.send({ type: 'answer', id: card.id, choice: 'once' });
    assert.equal((await tablet.until('asked', ({ id }) => id === card.id)).outcome, 'no');
    if (i === 0) { await t.button('Skip').tap(); await calm(); }
    t.back();
    if (i === 2) { await page.goto(t.origin); await t.at('chat'); }
    if (i === 1) { await t.button('Skip').tap(); await calm(); }
    for (let n = 0; n < 200 && hub.parts.runs.view().busy; n++) await page.waitForTimeout(50);
    await t.button('Stop').waitFor({ state: 'detached' });
    assert.equal(ran.length, 2);
  }
  // The connection breaks before the no arrives, and the other phone allows it in that time. Then this phone says so.
  await ask(run('echo race'), 'echo race');
  const { card: race } = await tablet.until('ask', (message) => message.card.exact === 'echo race');
  await page.evaluate(() => { const { send } = WebSocket.prototype; window.sendAgain = () => { WebSocket.prototype.send = send; }; WebSocket.prototype.send = () => {}; });
  await t.button("Deny").tap();
  await t.text('Tell Beeko why').waitFor();
  tablet.send({ type: 'answer', id: race.id, choice: 'once' });
  await tablet.until('asked', ({ id }) => id === race.id);
  await t.text('The answer was yes.').waitFor();
  await page.evaluate(() => window.sendAgain());
  await calm();
  assert.equal(ran.length, 3);
  ran.pop();
  tablet.close();

  // Something serious must be held. A short tap, and one that lets go too early, do nothing.
  await ask(run('sudo rm -r ~/old'), 'sudo rm -r ~/old');
  assert.deepEqual(await t.covered(), []);
  const hold = await middle('Hold to run');
  await page.touchscreen.tap(hold.x, hold.y);
  await t.button('Keep holding').waitFor();
  await touch('touchStart', hold); await page.waitForTimeout(600); await touch('touchEnd');
  await page.waitForTimeout(800);
  assert.equal(ran.length, 2);
  await touch('touchStart', hold); await page.waitForTimeout(600); await t.shot('holding');
  await page.waitForFunction(() => !document.querySelector('.asking') || document.querySelector('.is-full'));
  await touch('touchEnd');
  await calm();
  assert.equal(ran.at(-1).command, 'sudo rm -r ~/old');

  // Pulled away is not a no. The bar leads back.
  await ask(run('echo later'), 'echo later');
  await page.goBack();
  await t.at('chat');
  const bar = page.locator('.card-bar');
  await page.waitForFunction(() => !document.querySelector('.card-bar').inert && !document.querySelector('.asking'));
  assert.match(await bar.textContent(), /Beeko waits for your yes or no/);
  await t.shot('bar');
  await bar.tap();
  await ready('echo later');

  // The server goes offline while the card is open: nothing can be allowed until it is back.
  t.away();
  await t.text('Test PC is offline. This waits until it is back.').waitFor();
  const away = await middle('Run');
  await page.touchscreen.tap(away.x, away.y);
  t.back();
  await ready('echo later');
  assert.equal(ran.length, 3);

  // Another phone says no.
  const other = await readyPhone(hub), { cards: [card] } = other.seen.find((message) => message.type === 'ready');
  other.send({ type: 'answer', id: card.id, choice: 'no' });
  await t.text('Answered on another phone.').waitFor();
  await t.shot('elsewhere');
  await calm();
  assert.equal(ran.length, 3);
  other.close();

  // Strange signs and a long text: everything is on the screen before it can be allowed.
  const long = `echo ${Array.from({ length: 160 }, (_, i) => `word${i}`).join(' ')} \u202Etxt.exe`;
  await ask(run(long));
  await t.button('Show all').waitFor();
  await page.waitForTimeout(600);
  assert.equal(await t.button('Run').count(), 0);
  assert.match(await page.locator('.asking .card-rest').textContent(), /^and [\d,]+ more letters$/);
  await t.text('Look closely. This holds signs that turn text around. They are marked.').waitFor(); // Also while the marked place is not shown yet.
  assert.deepEqual(await t.covered(), []);
  // A tap that comes while the card still moves counts for nothing, and then the card wants a rest of 1.2 seconds. So the next one waits longer than that.
  const on = async (name) => { for (let i = 0; i < 12 && await t.button(name).count(); i++) { await t.button(name).tap({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(1500); } };
  await on('Show all');
  await t.button('Show the rest').waitFor();
  await page.waitForTimeout(600);
  assert.equal(await t.button('Run').count(), 0);
  assert.deepEqual(await t.covered(), []);
  assert.match(await page.locator('.asking .exact').textContent(), /word0 word1 [^]*\\u\{202e\}/);
  await on('Show the rest');
  await t.shot('read');
  await t.button('Run').waitFor();
  assert.equal(ran.length, 3);
  await ready('word159');
  await t.button("Deny").tap();
  await t.button('Skip').waitFor();
  await page.waitForTimeout(700);
  await t.button('Skip').tap();
  await calm();

  // With a keyboard the focus is never lost: it goes back to the bar, and without a bar to the message field.
  const focused = () => page.evaluate(() => { const { activeElement: node } = document; return node.matches('.card-bar') ? 'bar' : node.matches('.composer textarea') ? 'message' : node.matches('[role=log]') ? 'chat' : node.tagName; });
  const back = async () => { await calm(); await page.waitForTimeout(300); return focused(); };
  await ask(run('echo keys'), 'echo keys');
  await page.keyboard.press('Escape');
  assert.equal(await back(), 'BUTTON'); // The one that sent the message.
  await bar.focus();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Enter');
    await ready('echo keys');
    await page.keyboard.press('Escape');
    assert.equal(await back(), 'bar');
  }
  await page.keyboard.press('Enter');
  await ready('echo keys');
  await t.button("Deny").press('Enter');
  await t.text('Tell Beeko why').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await back(), 'message');
  await t.button('Stop').waitFor({ state: 'detached' });
  // With a finger the message field would open the keyboard on the screen, so the chat takes the focus.
  await ask(run('echo finger'), 'echo finger');
  await page.goBack();
  await calm();
  await bar.tap();
  await ready('echo finger');
  await t.button("Deny").tap();
  await t.button('Skip').waitFor();
  await page.waitForTimeout(700);
  await t.button('Skip').tap();
  assert.equal(await back(), 'chat');
  assert.equal(ran.length, 3);
  await t.button('Stop').waitFor({ state: 'detached' });

  // A question, with a tap and then with own words.
  await ask({ calls: [['ask_person', { question: 'Which folder?', options: ['Documents', 'Desktop'] }]] }, 'Which folder?');
  assert.deepEqual(await t.covered(), []);
  await t.shot('question');
  await t.button('Desktop').tap();
  await calm();
  assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /Desktop/);
  await ask({ calls: [['ask_person', { question: 'Which name?' }]] }, 'Which name?');
  await t.field('Your answer').fill('Aunt Mary');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await calm();
  assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /Aunt Mary/);
}
