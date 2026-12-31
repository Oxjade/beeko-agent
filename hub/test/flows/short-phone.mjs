// A phone browser with its bars in sight is short. Beeko never lies on an open sheet there, also not after the sheet has grown: by the picture of a page, or by a line that says what is wrong.
import assert from 'node:assert/strict';

export const about = 'on short phones Beeko never lies on an open sheet, also after the sheet has grown';
export const options = { hub: { browser: { program: 'none', search: { pause: 0, usual: ['http://127.0.0.1:1'] } } } };
const SIZES = [[390, 664], [390, 700], [360, 640], [390, 500]];

/** Where Beeko and the open sheet are now. The ball is 0.72 of its box. Beeko is null when it is not on the screen. Only the demo tells where it is, against a real server its seat has to do. */
const boxes = () => {
  const seat = document.querySelector('.over:not(:has(.leaving)) > .perch').getBoundingClientRect(), box = window.beeko ? window.beeko.orb.box : seat.height && { w: seat.width, h: seat.height, y: seat.y + seat.height / 2 }, sheet = [...document.querySelectorAll('.sheet:not(.leaving)')].at(-1).getBoundingClientRect(), r = box && Math.min(box.w, box.h) * 0.36;
  return { ball: box && { top: Math.round(box.y - r), bottom: Math.round(box.y + r) }, sheet: { top: Math.round(sheet.top), bottom: Math.round(sheet.bottom) }, high: innerHeight };
};

export default async function short(t) {
  const { page, ai, here } = t, pause = (ms) => page.waitForTimeout(ms), wrong = [];
  const look = async (what) => {
    await pause(1600);
    const { ball, sheet, high } = await page.evaluate(boxes);
    if (process.env.TELL) console.log(what, JSON.stringify({ ball, sheet, high }));
    if (ball && ball.bottom > sheet.top + 1) wrong.push(`${what}: Beeko ends at ${ball.bottom}, the sheet begins at ${sheet.top}`);
    if (high > 520 && !ball) wrong.push(`${what}: Beeko is not there`);
    if (sheet.top < 0) wrong.push(`${what}: the sheet begins at ${sheet.top}`);
    await t.shot(what.replace(/\W+/g, '-'));
  };
  for (const [width, height] of SIZES) {
    const size = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await t.demo('fresh', 'chat');
    await t.say('Open the contact form of my provider and ask for a second IP address.');
    await page.locator('.asking').waitFor();
    await look(`form ${size}`);
    const more = t.button('Show the rest');
    if (height > 520 && await more.isVisible()) wrong.push(`form ${size}: the button is not in sight at once`);
    while (await more.isVisible()) { await more.click(); await pause(900); }
    await look(`form read ${size}`);
    // A line that says what is wrong comes below, and the sheet is as high as it can be.
    const wide = await page.evaluate(() => { const line = document.querySelector('.asking .card-problem'); line.textContent = 'Test PC is offline. This waits until it is back.'; return line.offsetWidth / line.parentElement.clientWidth; });
    if (wide < 0.95) wrong.push(`form ${size}: the line that says what is wrong is only ${Math.round(wide * 100)} percent wide`);
    await page.evaluate(() => { document.querySelector('.asking .card-problem').textContent = 'The provider did not answer. '.repeat(12); });
    await look(`form grown ${size}`);
    await page.goto('about:blank');
  }

  // Against a real server: the question how to search grows by a field, and then by the reason why the address does not work.
  await page.setViewportSize({ width: 390, height: 664 });
  await t.pair();
  ai.script.push({ calls: [['search_web', { words: 'cheapest VPS' }]] }, { text: 'All right.' });
  await t.say('What is the cheapest VPS?');
  await here.getByRole('heading', { name: 'How should Beeko search?' }).waitFor();
  await look('search 390x664');
  await here.getByRole('radio', { name: 'Your own SearXNG' }).check({ force: true });
  await look('search with a field 390x664');
  await here.getByLabel('Address of your SearXNG').fill('http://127.0.0.1:9');
  await page.waitForFunction(() => document.querySelector('.asking.is-ready'));
  await t.button('Check and save').click();
  await here.locator('.field [role=alert], .below').filter({ hasText: /\w/ }).first().waitFor();
  await look('search with a wrong address 390x664');
  assert.deepEqual(wrong, []);
}
