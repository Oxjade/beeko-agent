// Somebody comes from the website and tries its examples in the demo: each card has the rows and the button of a real one, and the answer is about what was asked.
import assert from 'node:assert/strict';
import { phone } from '../stand-in/screen-flow.js';

export const options = { phone };
export const about = 'the examples of the website in the demo: the cards with their buttons, and what comes after the yes';

/** The words, the title of the card, its button, what it shows, and what the answer says. */
const ASKED = [
  ['orders', 'When nginx fails, restart it and tell me.', 'Let Beeko do this by itself?', 'Hold to start', ['May do without asking', 'Restart nginx.service', 'Before everything else.'], /restart nginx when it fails/],
  ['screen', 'Turn on dark mode in the text editor.', 'Use Mousepad on studio-pc?', 'Allow', ['Look at its window', 'Buying stays yours.'], /is dark now/],
  ['form', 'Open the contact form of my provider and ask for a second IP address.', 'Fill in and press "Send" on pebblecloud.example?', 'Submit', ['Subject', 'Second IP address'], /The page says/],
  ['calendar', 'When am I free on Thursday? Put lunch with Lena there.', 'Add "Lunch with Lena" to your calendar?', 'Add', ['When', '12:30 PM to 1:30 PM', 'Nobody is invited.'], /is in your calendar/],
  ['wiki', 'Save these points as a new page in our wiki.', 'Use "Create page" at Notes?', 'Allow', ['title', 'Points for atlas', 'This goes to mcp.notes.example.'], /is in Notes/],
  ['home', 'Restart the wiki on the server at home.', 'Run a command on pi?', 'Hold to run', ['systemctl restart wiki.service'], /wiki is running again/],
  // This browser cannot open the messages app of a phone, so the card only offers to leave it.
  ['text', 'Tell Mia that I am ten minutes late.', 'Text Mia yourself', "Deny", ['Hi Mia, I am ten minutes late.'], null],
];

export default async function examples(t) {
  const { page } = t, card = page.locator('.asking').last(), ready = async () => { // A long card is read to its end first. Whoever taps on and on never gets further.
    for (let n = 0; n < 30 && !await page.evaluate(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); n++) { const rest = t.button('Show the rest'); if (await rest.isVisible()) await rest.click().catch(() => {}); await page.waitForTimeout(1500); }
  };
  for (const [name, words, title, button, shows, answer] of ASKED) {
    await t.demo('chat', 'chat'); await t.say(words); await t.text(title).first().waitFor(); await page.waitForTimeout(1200); await t.shot(name); await ready(); await page.waitForTimeout(500);
    for (const one of shows) assert.ok((await card.innerText()).includes(one), `${name}: ${one}`);
    assert.equal(await card.locator('.exact-number').count(), 0, `${name}: no numbered lines`);
    assert.deepEqual(await t.covered(), []);
    const press = t.button(button); assert.ok(await press.isVisible(), `${name}: ${button}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    if (!answer) continue;
    const { x, y, width, height } = await press.boundingBox(); await page.mouse.move(x + width / 2, y + height / 2); await page.mouse.down(); await page.waitForTimeout(/^Hold/.test(button) ? 1800 : 60); await page.mouse.up();
    await page.getByText(answer).first().waitFor(); await page.waitForTimeout(900); await t.shot(`${name}-done`);
  }
  // Five helpers, three at a time. And the bill, for which the person signs in on a drawn page.
  await t.demo('chat', 'chat'); await t.say('Look into these five backup programs. Which one fits my server?'); await page.getByText('Nightcopy', { exact: false }).first().waitFor(); await page.waitForTimeout(2500); await t.shot('helpers');
  await page.getByText('fits atlas best', { exact: false }).first().waitFor(); await page.waitForTimeout(900); await t.shot('helpers-done');
  await t.demo('chat', 'chat'); await t.say('Sign in at my provider and get me the bill for November.'); await t.text('Take over the browser at pebblecloud.example?').first().waitFor(); await ready(); await page.waitForTimeout(700);
  assert.match(await card.innerText(), /You have not signed in at pebblecloud\.example through Beeko before\./); await t.shot('bill');
  await t.button('Open the browser').click(); await t.at('live'); await page.waitForTimeout(2200); await t.shot('bill-page');
  const at = await page.locator('.place:not([inert]) canvas, .place:not([inert]) img').last().boundingBox(); assert.ok(at?.width > 200, 'the page can be seen');
  if (process.env.WIDE) return;
  await page.setViewportSize({ width: 360, height: 740 }); // The smallest phone.
  for (const [name, words, title] of [ASKED[0], ASKED[2]]) {
    await t.demo('chat', 'chat'); await t.say(words); await t.text(title).first().waitFor(); await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); assert.deepEqual(await t.covered(), []); await t.shot(`${name}-360`);
  }
}
