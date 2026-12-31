// The conversation: words that arrive, a list that stays where you read, code, links that lie, and stopping.
import assert from 'node:assert/strict';

export const about = 'streaming, scrolling, code, links, own long text, copy, stop, take back';

const LONG = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of the long answer, with a few words more so that it fills the screen.`).join('\n\n');

export default async function chat(t) {
  const { page, ai } = t;
  page.setDefaultTimeout(40_000); // The pairing ends with a long scene, which takes its time on a busy computer.
  await t.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: t.origin });
  await t.pair();
  const list = t.here.locator('.scroll').first(), down = t.here.getByRole('button', { name: /newest message/ });
  const place = () => list.evaluate((node) => Math.round(node.scrollTop));

  // Words, steps and what can be done with a reply.
  ai.script.push({ text: LONG });
  await t.say('Tell me a lot');
  await t.at('chat');
  await t.text('Line 14 of the long answer', { exact: false }).waitFor();
  await t.button('Copy this reply').waitFor();
  assert.equal(await place(), 0, 'the end is in the picture');
  await t.button('Copy this reply').click();
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).startsWith('Line 1 of'));
  assert.equal(await t.here.getByText('Tell me a lot', { exact: true }).count(), 1);
  await t.shot('long');

  // Reading further up: what you read stays where it is while a reply comes in below, and a button leads back.
  await list.evaluate((node) => node.scrollTo(0, -500));
  await down.waitFor();
  const line = t.text('Line 5 of the long answer', { exact: false }), before = (await line.boundingBox()).y;
  t.hub.hub.say({ text: 'A reminder. '.repeat(40) });
  await t.here.getByRole('button', { name: 'Go to the newest message. 1 new' }).waitFor();
  await page.waitForTimeout(700);
  await t.shot('further-up');
  assert.ok(Math.abs((await line.boundingBox()).y - before) < 1.5, 'what is read must not move');
  await down.click();
  await page.waitForFunction(() => document.querySelector('.chat .scroll').scrollTop > -1);

  // Code, and links that lead somewhere else than they say.
  ai.script.push({ text: 'Run this:\n\n```sh\necho "<b>hi</b>"\n```\n\nThen look at [https://mybank.com](https://evil.example/login), not at [this](javascript:alert(1)).' });
  await t.say('Show me code');
  await t.button('Copy').click();
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) === 'echo "<b>hi</b>"');
  assert.equal(await t.here.locator('.words b').count(), 0, 'no HTML from a reply');
  assert.equal(await t.here.locator('.words a').count(), 1, 'a script is no link');
  await t.here.getByRole('link', { name: /mybank/ }).click();
  await t.at('sheet');
  await page.waitForFunction(() => document.querySelector('[role=dialog]:not([inert])'));
  await page.getByText('Open evil.example?').waitFor();
  assert.deepEqual(await t.covered(), []);
  await t.shot('link');
  await t.button("Cancel").click();
  await t.at('chat');

  // Words before a step stay above it, and the answer comes below. All of them can still be read at the end.
  const first = `Let me look at the schedules first. ${'I read them one after the other. '.repeat(5)}Then I tell you.`;
  ai.script.push({ text: first, calls: [['schedule', { action: 'list' }]] }, { text: 'Nothing there. Now your notes.', calls: [['schedule', { action: 'list' }]] }, { text: 'There is **nothing** planned.' });
  await t.say('What is planned?');
  await t.text('There is nothing planned.').waitFor();
  await page.waitForFunction(() => !document.querySelector('.chat .ghost'));
  assert.ok(await t.text('There is nothing planned.').isVisible(), 'the answer stays');
  const told = t.here.locator('.its', { hasText: 'nothing planned' });
  assert.deepEqual(await told.locator('.told').allTextContents(), [first, 'Nothing there. Now your notes.']);
  await t.shot('before-a-step');
  await told.getByRole('button', { name: /^2 steps/ }).click();
  await told.locator('li.told').nth(1).waitFor();
  await page.waitForFunction(() => !document.querySelector('.chat .ghost'));
  assert.deepEqual((await told.locator('ol > li').allTextContents()).map((text) => text.slice(0, 13)).filter((_, i) => i % 2 === 0), ['Let me look a', 'Nothing there'], 'opened, they stand between the things that were done');
  assert.equal(await told.locator('.told:not(ol *)').count(), 0, 'and only there');

  // A press on Send counts from the first moment, also when its old drawing goes away under the finger.
  await t.field('Message').fill(''); await page.waitForTimeout(400);
  const at = await t.here.locator('.composer .speak').boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await t.field('Message').fill('Pressed slowly');
  await page.mouse.down(); await page.waitForTimeout(400); await page.mouse.up();
  await t.here.locator('.mine', { hasText: 'Pressed slowly' }).waitFor();
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .speak').dataset.mode === 'wave');

  // Your own long text is folded.
  await t.say('word '.repeat(300));
  await t.button('Show all').click();
  assert.ok((await t.here.locator('.mine .words').last().textContent()).length > 1400);

  // Stop, and the same question again.
  await page.waitForFunction(() => ![...document.querySelectorAll('.chat .fresh')].some((word) => word.textContent.trim() === 'Hello')); // The answer before begins with the same word.
  ai.hold = true;
  await t.say('Never ends');
  await t.here.locator('.its').last().getByText('Hello', { exact: true }).waitFor();
  await page.waitForTimeout(700); // A tap right after Send may be the second half of a double tap, so it does not count.
  await t.button('Stop').click();
  await t.text('You stopped this reply.').waitFor();
  ai.hold = false;
  await t.button('Try again').click();
  await t.here.getByText('Never ends', { exact: true }).nth(1).waitFor();
  await page.waitForFunction(() => !document.querySelector('.chat .now .bk-sign'));

  // Offline: a message waits, and can be taken back into the field.
  t.away();
  await t.text('Offline', { exact: true }).waitFor();
  await t.say('Not so important');
  await t.button('Take back').click();
  assert.equal(await t.field('Message').inputValue(), 'Not so important');
  await page.waitForFunction(() => ![...document.querySelectorAll('.chat .mine')].some((node) => node.textContent.includes('Not so important')));
  t.back();

  // An older reply shows what can be done with it after a tap, or with the keyboard.
  const acts = () => page.waitForFunction(() => document.querySelectorAll('.chat .now:not(.ghost) .acts').length === 2);
  await t.here.getByText('Run this:').click();
  await acts();
  await t.here.getByText('Run this:').click();
  await page.waitForFunction(() => document.querySelectorAll('.chat .acts').length === 1);
  await t.here.locator('.its', { hasText: 'Run this:' }).getByRole('button', { name: 'Copy or read this reply' }).focus();
  await page.keyboard.press('Enter');
  await acts();
  assert.equal(await page.evaluate(() => document.activeElement.ariaLabel), 'Copy this reply');
  assert.deepEqual(await t.covered(), []);
  await t.shot('end');
}
