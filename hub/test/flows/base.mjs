// From the first link to a chat that survives being cut off.
import assert from 'node:assert/strict';

export const about = 'pair, AI key, chat, stop, reload, offline and back';
export const options = { ready: false };

export default async function base(t) {
  const { page, ai, origin } = t;
  await page.goto(origin);
  await t.button('Connect my server').click();
  await t.at('connect');
  await t.button('Paste the link instead').click();
  await t.field('Pairing link').fill('hello');
  await t.button('Connect').click();
  await t.text('That is not a pairing link', { exact: false }).waitFor();
  await t.shot('wrong-link');

  await page.goto('about:blank');
  await t.pair();
  assert.equal(page.url(), `${origin}/`, 'the secret must leave the address bar');
  await t.button('Another service', { exact: false }).click();
  await t.field('AI service address').fill(ai.url);
  await t.field('Model').fill('fake');
  await t.field('Key').fill('sk-bad');
  await t.button('Check and save').click();
  await t.text('did not accept that key', { exact: false }).waitFor();
  await t.shot('bad-key');
  await t.field('Key').fill('sk-good');
  await t.button('Check and save').click();
  await t.at('home');
  await t.shot('home');

  await t.say('Why is my internet slow?');
  await t.at('chat');
  await t.text('Hello from the fake model.').waitFor();
  assert.equal(await t.field('Message').inputValue(), '');
  ai.hold = true;
  await t.say('Plan my day around a dentist visit at 2pm.');
  await t.here.locator('.its').last().getByText('Hello', { exact: true }).waitFor(); // The words of the reply before may still be fading in, so not just anywhere.
  await t.shot('writing');
  await page.waitForTimeout(700); // A tap right after Send may be the second half of a double tap, so it does not count.
  await t.button('Stop').click();
  await t.text('You stopped this reply.').waitFor();
  ai.hold = false;

  await page.reload();
  await t.at('chat'); // The last message is less than half an hour old.
  await t.text('Hello from the fake model.').waitFor();

  t.away();
  await t.text('Offline', { exact: true }).waitFor();
  await t.say('Are you there?');
  await t.text('Will send when Test PC is back').waitFor();
  await t.shot('offline');
  await page.goto('about:blank'); // The person closes the app and opens it later.
  t.back();
  await page.goto(origin);
  await t.text('Are you there?').waitFor();
  await t.here.getByText('Hello from the fake model.').nth(1).waitFor();
  assert.equal(await t.here.getByText('Are you there?').count(), 1, 'a kept message is sent once');
  await t.shot('back');
}
