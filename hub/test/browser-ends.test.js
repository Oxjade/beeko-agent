// Two things without a proper end. A page that never stops loading is read all the same.
// And the server is ended the hard way while a page is open, as by a lost power line or a full memory. Nothing of the browser may stay behind, and the next start has to work at once in the same folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { Browser } from '../src/browser/browser.js';
import { numberOf, program, programsOf, skip, startWorld, stillThere } from './browser-sites.js';

if (process.argv[2] === 'hub') {
  const [, , , profile, address] = process.argv, browser = await Browser.start({ program, profile, memory: () => 4e9 });
  await browser.open(address);
  console.log(JSON.stringify(programsOf(browser.cdp.pid)));
  setInterval(() => {}, 1000);
} else {
  test('a page that never stops loading is read as far as it is there, and can be used', { skip }, async (t) => {
    const world = await startWorld(), { browser, good } = world;
    t.after(() => world.close());
    const from = performance.now(), { error } = await browser.open(`${good.origin}/drip`), text = await browser.view();
    assert.equal(error, undefined);
    assert.match(text, /# Opening times\nFriday from 9 to 18/);
    await browser.step({ do: 'click', on: numberOf(text, 'Book') });
    await browser.settle();
    assert.match(await browser.view(), /# Book a table/);
    assert.ok(performance.now() - from < 20_000, `${Math.round(performance.now() - from)} ms`);
  });
  test('the server is killed while a page is open: no program stays, and the next one starts at once in the same folder', { skip }, async (t) => {
    const world = await startWorld();
    t.after(() => world.close());
    await world.browser.close();
    for (let round = 0; round < 2; round++) {
      const hub = spawn(process.execPath, ['--no-warnings', import.meta.filename, 'hub', world.profile, `${world.good.origin}/table`], { stdio: ['ignore', 'pipe', 'inherit'] });
      const programs = JSON.parse(await new Promise((done, fail) => { hub.stdout.once('data', (text) => done(String(text))); hub.once('exit', (code) => fail(new Error(`It ended with ${code}.`))); }));
      assert.ok(programs.length > 1);
      hub.kill('SIGKILL');
      const browser = await world.start(), { error } = await browser.open(`${world.good.origin}/table`);
      assert.equal(error, undefined);
      assert.match(await browser.view(), /Book a table/);
      assert.deepEqual(await stillThere(programs, 8000), [], 'the old ones are gone');
      await browser.close();
    }
  });
}
