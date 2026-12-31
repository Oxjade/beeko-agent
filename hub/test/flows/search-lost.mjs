// The same question on two screens at once, a search service that takes its time, and a line that breaks while the choice is on its way.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

export const about = 'searching the web: the line breaks while the choice is checked, and a second screen';
export const options = { hub: { browser: { program: 'none', search: { pause: 0, usual: [] } } }, phone: { viewport: { width: Number(process.env.WIDE) || 390, height: Number(process.env.HIGH) || 844 } } };

export default async function searchLost(t) {
  const { page, ai, hub, here } = t, asked = [];
  let wait = 0;
  const service = createServer((request, response) => {
    asked.push(new URL(request.url, 'http://x').searchParams.get('q'));
    setTimeout(() => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results: [{ title: 'Weather', url: 'https://weather.example/', content: 'Sunny.' }] })), wait);
  });
  await new Promise((done) => service.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${service.address().port}`, pause = (ms) => page.waitForTimeout(ms), idle = async () => { for (let i = 0; i < 400 && hub.parts.runs.view().busy; i++) await pause(50); };
  const wide = await t.context.browser().newContext({ viewport: { width: 1280, height: 800 } }), second = await wide.newPage();
  second.setDefaultTimeout((Number(process.env.PATIENCE) || 15) * 1000);
  const there = second.locator('.place:not([inert], :has(.sheet[inert]))').last(), shot = async (what) => { if (process.env.SHOTS) await second.screenshot({ path: `${process.env.SHOTS}/search-lost-wide-${what}.png` }); };
  try {
    await t.pair();
    await second.goto(t.link().replaceAll(t.origin, hub.origin).replaceAll(encodeURIComponent(t.origin), encodeURIComponent(hub.origin))); // Its line does not go through the one that breaks.
    await there.getByText('What do you need done?').waitFor({ timeout: 100_000 });

    // ---- Both show the question. The line of the phone breaks while its choice is checked ----
    ai.script.push({ calls: [['search_web', { words: 'weather on sunday' }]] }, { text: 'Sunny (https://weather.example/).' });
    await t.say('What is the weather on Sunday?');
    await here.getByRole('heading', { name: 'How should Beeko search?' }).waitFor();
    await there.getByRole('heading', { name: 'How should Beeko search?' }).waitFor();
    await pause(1500); await shot('choose');
    await here.getByRole('radio', { name: 'Your own SearXNG' }).check({ force: true });
    await t.field('Address of your SearXNG').fill(address);
    wait = 4000;
    await pause(900); await t.button('Check and save').click();
    await here.locator('button.waiting').waitFor(); await pause(500); await t.shot('checking');
    while (!asked.length) await pause(50);
    t.away();
    await here.getByText('The connection was lost, so this may not have worked. Try again.').waitFor(); await pause(700); await t.shot('lost');
    assert.equal(await here.getByText(/another phone/).count(), 0);
    t.back(); wait = 0;
    await there.getByText('Answered on another phone.').waitFor(); await pause(500); await shot('answered'); // Here it is true.
    await here.getByText('Sunny', { exact: false }).last().waitFor();
    assert.equal(await here.getByText(/another phone/).count(), 0, 'it was this phone');
    await idle();
    assert.deepEqual(asked, ['weather', 'weather on sunday']);
    await here.locator('.acts').last().waitFor(); await pause(900); await t.shot('went-on');

    // ---- The second screen has the answer and its source too, and a page that was only found says so ----
    await there.getByText('Continue', { exact: false }).first().click();
    await there.getByText('1 source, 1 to check').waitFor(); await pause(900);
    await there.locator('.itself .did').last().click(); await there.getByText('I only read what the search says about it.').waitFor(); await pause(900); await shot('sources');
  } finally { await wide.close(); service.closeAllConnections(); service.close(); }
}
