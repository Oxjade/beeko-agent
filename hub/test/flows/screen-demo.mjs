// Somebody who only looks at the demo asks for dark mode in a program on another machine, and sees the made-up window go dark.
import assert from 'node:assert/strict';
import { phone } from '../stand-in/screen-flow.js';

export const about = 'screen in the demo: a card, the window with the ring, and it is gone when the work is over';
export const options = { phone };

export default async function screenDemo(t) {
  const { page } = t, strip = page.locator('.screen-notice');
  /** How bright the middle of the window is, from 0 to 255. */
  const light = () => page.evaluate(() => { const canvas = document.querySelector('.screen-seen canvas'), [r, g, b] = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height * 0.8, 1, 1).data; return (r + g + b) / 3; });
  await t.demo('status', 'chat');
  await t.say('Turn on dark mode in Mousepad');
  await t.text('Use Mousepad on studio-pc?').first().waitFor(); await page.waitForTimeout(900);
  await t.button('Allow').click();
  await strip.getByText('Beeko is using Mousepad on studio-pc.').waitFor();
  await strip.getByText('Pressed "View"').waitFor(); assert.ok(await light() > 200); await page.waitForTimeout(700); await t.shot('open');
  if (process.env.WIDE) { // Beeko itself is there too, and nothing cuts it off.
    const { x, y, width, height } = await page.locator('.side').boundingBox(), low = { x, y: y + height / 2, width, height: height / 2 };
    const lit = await page.evaluate(async (data) => { const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (sign) => sign.charCodeAt(0))])), canvas = new OffscreenCanvas(picture.width, picture.height), pen = canvas.getContext('2d'); pen.drawImage(picture, 0, 0); return pen.getImageData(0, 0, picture.width, picture.height).data.filter((dot, i) => i % 4 === 0 && dot > 120).length; }, (await page.screenshot({ clip: low })).toString('base64'));
    assert.ok(lit > 500, `the lower half of Beeko can be seen: ${lit}`);
  }
  await strip.getByText('Pressed "Oblivion"').waitFor(); await page.waitForFunction(() => document.querySelector('.screen-ring.is-done')); await page.waitForTimeout(300); assert.ok(await light() < 90, 'the window is dark'); await t.shot('dark');
  await t.text('is dark now', { exact: false }).first().waitFor(); await page.waitForFunction(() => !document.querySelector('.screen-used'));
}
