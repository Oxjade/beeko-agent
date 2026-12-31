// The place "At work": what a reply is doing, first with a real server and then in the demo, and the brain on the Memory page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIMITS } from '../../src/checks.js';

export const about = 'at work: signs, card, waiting, check, details, the way back, the facts it used, stop, the brain of the memory';

export default async function work(t) {
  const { page, ai, hub } = t;
  page.setDefaultTimeout(40_000);
  LIMITS.checkMs = 10 * 60_000; // One check below is held open until Stop is pressed, however slow this machine is.
  const sign = (name) => t.here.getByRole('button', { name }), line = () => t.here.locator('.work .line');
  await t.pair();

  // A real job: it uses a fact, has a plan, asks before it writes, and looks at the result.
  hub.parts.memory.save({ text: 'The party is on 12 June', when: ['party'], by: 'app' });
  const plan = (...steps) => ['plan', { steps }], path = join(hub.home, 'Guests.txt');
  ai.script.push({ calls: [plan('[>] Write the list', '[ ] Tell the result'), ['write_file', { path, text: 'Party on 12 June\nAda\nBen\n' }]] }, { calls: [plan('[x] Write the list', '[x] Tell the result')] }, { text: 'Two guests are on the list.' }, { text: 'OK' });
  await t.say('Make a guest list for the party');
  await t.at('sheet');
  await page.waitForFunction(() => document.querySelector('.asking.is-ready:not([inert])'));
  await page.goBack(); // Not now.
  await t.at('chat');
  await t.button('See how I work on this').first().click();
  await t.at('work');
  assert.equal(await t.here.getByRole('heading', { level: 1 }).textContent(), 'Make a guest list for the party');
  await sign('Remembers, 1 thing comes up here').waitFor();
  await sign('Plans, done, 2 steps').waitFor();
  await sign('Does, waiting for you').waitFor();
  await t.here.getByRole('img', { name: 'Beeko is waiting for you' }).waitFor();
  assert.equal(await line().locator('span:not(.old)').textContent(), 'Waiting for your yes or no');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  assert.deepEqual(await t.covered(), []);
  await t.shot('waiting');

  // The way to the question is here too, and the picture goes on when it is answered.
  await page.locator('.card-bar').click();
  await page.waitForFunction(() => document.querySelector('.asking.is-ready:not([inert])'));
  await t.button('Create').tap();
  await t.at('work');
  await line().getByText(/^Done( in .+)?\.$/).waitFor();
  assert.equal(readFileSync(path, 'utf8'), 'Party on 12 June\nAda\nBen\n');
  await sign('Checks, done, 1 thing').click();
  await t.text('Guests.txt is there', { exact: false }).waitFor();
  assert.equal(await sign('Checks, done, 1 thing').getAttribute('aria-expanded'), 'true');
  const under = await t.here.evaluate((place) => { const box = (name) => place.querySelector(name).getBoundingClientRect(); return { gap: box('.details').top - box('.ways').bottom, signs: box('.ways').top - box('.bar').top, scrolled: place.querySelector('.scroll').scrollTop }; });
  assert.ok(under.gap >= 0 && under.gap < 40 && under.signs > 0 && under.scrolled === 0, `what is behind a sign opens right below it, and nothing scrolls away: ${JSON.stringify(under)}`);
  // Each sign carries its mark, and nothing is drawn round the four of them. The page has no colours that belong to another one.
  await page.waitForTimeout(600);
  const marks = await t.here.evaluate((place) => ({ seen: [...place.querySelectorAll('.ways .tick.on svg')].map((mark) => getComputedStyle(mark).opacity), box: getComputedStyle(place.querySelector('.ways')).backgroundColor }));
  assert.deepEqual(marks, { seen: ['1', '1', '1'], box: 'rgba(0, 0, 0, 0)' });
  await t.shot('done');

  // The fact it used leads to its line in the memory, and back again.
  await sign('Remembers, 1 thing comes up here').click();
  await t.here.getByRole('button', { name: 'The party is on 12 June' }).click();
  await t.at('memory');
  await t.text(/^Beeko remembers 1 things?\./).waitFor();
  await t.here.locator('.slot.lit').getByText('The party is on 12 June').waitFor();
  await page.waitForFunction(() => document.querySelector('.mind canvas'));
  assert.equal(await t.here.locator('.mind').getAttribute('aria-hidden'), 'true');
  await t.shot('memory');
  await page.goBack();
  await t.at('work');

  // Back in the chat it is one quiet line, and opened it says the same in words.
  await page.goBack();
  await t.at('chat');
  await page.waitForFunction(() => !document.querySelector('.work'));
  assert.equal(await page.evaluate(() => document.activeElement.className), 'did', 'the card it came from has gone, so the keyboard goes on at the line that stands for it');
  await t.here.getByRole('button', { name: /^2 steps, checked/ }).click();
  await t.text('1 thing you told me comes up here').waitFor();
  await t.button('See how').click();
  await t.at('work');
  await t.here.getByRole('button', { name: /^Two guests are on the list/ }).click();
  await t.at('chat');

  // While the result is checked the card does not say that it is done, and stopping here says what was not checked.
  ai.script.push({ calls: [plan('[>] Write the drinks'), ['write_file', { path: join(hub.home, 'Drinks.txt'), text: 'Tea' }]] }, { calls: [plan('[x] Write the drinks')] }, { text: 'The drinks are written down.' }, { hold: true });
  await t.say('Write down the drinks');
  await t.at('sheet');
  await page.waitForFunction(() => document.querySelector('.asking.is-ready:not([inert])'));
  await t.button('Create').tap();
  await t.at('chat');
  await t.text('The drinks are written down.').waitFor();
  await t.button('See how I work on this').last().click();
  await t.at('work');
  await sign(/^Checks, now/).waitFor();
  assert.equal(await t.here.locator('.answer').textContent(), 'The drinks are written down.', 'the answer stays while it is checked');
  assert.deepEqual(await t.here.locator('.bk-steps').evaluate((node) => [node.querySelector('.bk-steps-part[data-ok=true]') !== null, node.querySelector('.bk-steps-title .bk-swap-line:last-child').textContent, node.querySelector('[role=status]').textContent]), [false, 'Checking', 'Checking']);
  await t.shot('checking');
  await t.button('Stop').click();
  await line().getByText(/^Done in .+ You stopped me before I had checked this\.$/).waitFor(); // The work itself was finished.
  await sign(/^Checks, (?!done)/).click();
  await t.text('You stopped me before I had checked this.', { exact: true }).waitFor();
  assert.equal(await t.button('Stop').evaluate((node) => node.inert), true);
  await t.shot('stopped');

  // For people who want no movement, and on a computer without a graphics card, a picture is drawn only when something changes. It gets finished also when nothing does.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(t.origin); await page.waitForFunction(() => window.ready);
  ai.script.push({ calls: [plan('[>] Look at the folders', '[ ] Tell the result')] }, { hold: true });
  if (await t.field('Message').count() === 0) await t.button('Chat').click();
  await t.say('Look at my folders');
  await t.button('See how I work on this').first().click(); await t.at('work');
  const room = async () => { const box = await t.here.getByRole('img', { name: /^Beeko/ }).boundingBox(); return { ...box, height: box.height - 60 }; }; // Its lowest part lies behind the card.
  const lit = async () => page.evaluate(async (address) => { // How much of the room for the picture is not black.
    const image = new Image(); image.src = address; await image.decode();
    const pen = new OffscreenCanvas(image.width, image.height).getContext('2d'); pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height); let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 60) lit += 1;
    return lit / (data.length / 4);
  }, `data:image/png;base64,${(await page.screenshot({ clip: await room() })).toString('base64')}`);
  let much = 0;
  for (let i = 0; i < 40 && much < 0.1; i++) { await page.waitForTimeout(1000); much = await lit(); }
  await t.shot('still');
  assert.ok(much >= 0.1, `the picture is there, although nothing moves: ${much}`);
  await t.button('Stop').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // The card comes from the chat and goes back to it while it is still in use.
  await t.demo('plan', 'chat');
  await t.at('chat');
  await t.here.locator('.plan .watch').click();
  await t.at('work');
  await sign(/^Does, now/).waitFor();
  assert.equal(await page.locator('.chat .plan .frame').count(), 0, 'it is the same card, not a second one');
  await page.keyboard.press('Escape');
  await t.at('chat');
  await page.waitForFunction(() => !document.querySelector('.work') && document.querySelector('.chat .plan .frame'));
  assert.equal(await page.locator('.chat .plan .frame').evaluate((node) => node.querySelector('.bk-compact') === null && node.style.transform === ''), true);

  // Who changes their mind on the way comes back as smoothly: the card lands where it stands in the chat, and does not jump there.
  for (const wait of [200, 500, 1000]) {
    const { last, home } = await page.evaluate((ms) => new Promise((done) => {
      const top = () => [...document.querySelectorAll('.bk-steps-card')].at(-1)?.getBoundingClientRect().top;
      let last = null, back = false;
      const began = performance.now(), look = () => {
        if (!back && performance.now() - began > ms) { back = true; window.beeko.back(); }
        const there = document.querySelector('.work');
        if (there) last = top(); else if (back) return requestAnimationFrame(() => done({ last, home: top() }));
        requestAnimationFrame(look);
      };
      document.querySelector('.place:not([inert]) .plan .watch').click(); requestAnimationFrame(look);
    }), wait);
    assert.ok(Math.abs(last - home) <= 3, `after ${wait} ms it came to ${last} and stands at ${home}`);
  }

  // The number above the list follows when something is forgotten.
  await t.demo('chat', 'memory');
  await t.text(/^Beeko remembers 6 things?\./).waitFor();
  await t.here.getByRole('button', { name: /^Is on call on weekdays/ }).click();
  await t.field('Edit').waitFor();
  await t.button('Forget').click();
  await t.text(/^Beeko remembers 5 things?\./).waitFor();
}
