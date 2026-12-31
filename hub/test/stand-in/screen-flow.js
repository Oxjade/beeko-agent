// What the flows about a program on a screen share: the person writes on the phone, a small real program changes on a screen that nobody sees, and the mouse there or Stop on the phone ends it.
import assert from 'node:assert/strict';

export const phone = process.env.WIDE ? { viewport: { width: 1280, height: 800 }, isMobile: false, deviceScaleFactor: 1 } : { viewport: { width: 390, height: 844 } }; // WIDE=1 is the window on a computer.
/** Puts names into the environment, because the server looks there for its screen. @returns {() => void} puts back what was there */
export function lend(env) {
  const before = { ...process.env };
  Object.assign(process.env, env);
  return () => { for (const name of Object.keys(env)) if (name in before) process.env[name] = before[name]; else delete process.env[name]; };
}

/** @param {object} t what a flow gets @param {{ pretend: object, aside: () => unknown, move: () => unknown, machine?: string, picture?: () => unknown, sees?: boolean }} how sees: this desktop gives pictures of a window. aside: the mouse goes where it is in nobody's way. move: the person takes it */
export async function useScreen(t, { pretend, aside, move, machine, picture, sees = true }) {
  const { page, ai, hub } = t, pause = (ms) => page.waitForTimeout(ms), start = pretend.all.length, name = `Pretend${machine ? ` on ${machine}` : ''}`;
  const soon = async (look, what) => { for (let i = 0; i < 1200; i++) { const found = await look(); if (found) return found; await pause(50); } return assert.fail(`${what} did not happen`); };
  const is = (what) => pretend.all.slice(start).filter((it) => what in it).map((it) => it[what]); // It also said how it was filled in when it opened.
  const number = (part, body) => { for (const { content } of body.messages.filter(({ role }) => role === 'tool').reverse()) { const found = new RegExp(`\\[(\\d+)\\] ${part} \\(`).exec(content); if (found) return Number(found[1]); } return 1e6; };
  // The slow text never says a thing twice, because Beeko stops an AI that repeats itself. every goes to 0 when the flow has seen what it wanted to see meanwhile.
  const slow = () => ({ text: Array.from({ length: 260 }, (_, n) => `${n * 7 + 3} is ${(n * n * 31 + 17).toString(36)}, `).join(''), every: 90 });
  const look = { calls: [['screen_look', { app: 'Pretend', ...(machine && { machine }) }]] };
  const act = (action, part, text, more = {}) => (body) => Object.assign(Object.create(more), { calls: [['screen_do', { action, on: number(part, body), ...(text !== undefined && { text }), goal: 'Dark mode for Pretend', ...(machine && { machine }) }]] });
  const free = () => soon(() => !hub.parts.runs.view().busy, 'the end of the reply');
  const ask = async (words, ...turns) => { await free(); ai.script.push(...turns, { text: 'Ready.' }); await t.say(words); };
  const results = () => ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
  const strip = page.locator('.screen-notice'), over = () => page.waitForFunction(() => !document.querySelector('.screen-used'));
  const card = async (words) => {
    await t.text(words, { exact: false }).first().waitFor();
    for (let n = 0; n < 40 && !await page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'))); n++) { await pause(1500); const rest = t.button('Show the rest'); if (await rest.count()) await rest.tap({ timeout: 30_000 }).catch(() => {}); }
    await pause(600); assert.deepEqual(await t.covered(), []);
    assert.equal(hub.parts.allow.cards()[0].machine, machine);
  };
  const place = machine ? `${machine}, ` : '';

  // One card, and then dark mode goes on, a text with accents arrives, a password and a purchase do not, and one move of the mouse closes the card that is still open.
  await aside();
  await ask(`Turn on dark mode in ${name}`, look, act('click', 'Dark mode'), act('type', 'Password', 'secret'), act('type', 'Note', 'Grüße, Ådä 你好'), act('click', 'Buy'), act('click', 'Delete'));
  await card(`Use ${name}`); await t.shot('ask');
  assert.deepEqual([is('dark'), is('text')], [[], []], `${place}before the yes nothing happens`);
  await t.button('Allow').tap();
  await strip.getByText(`Beeko is using ${name}.`).waitFor(); await soon(() => is('dark').at(-1) === true, 'dark mode');
  await card('Press "Delete" in Pretend'); await t.shot('delete'); await picture?.();
  const caption = page.getByText('This is the window right now. The ring shows where Beeko would press.');
  assert.equal(await caption.count(), sees ? 1 : 0, 'the card shows the window where the desktop gives a picture');
  assert.equal(await page.locator('.screen-room.is-open').count(), 0, 'the card has the room for itself');
  await move();
  await soon(() => hub.parts.allow.cards().length === 0, 'the end of the card'); await over(); await free(); await pause(900); await t.shot('stopped');
  assert.match(results().at(-1), /The person took the mouse or a key/);
  assert.ok(results().some((text) => /I do not type into "Password"/.test(text)), 'the password was refused');
  assert.deepEqual([is('text').at(-1), is('pressed')], ['Grüße, Ådä 你好', []]);
  assert.ok(!JSON.stringify(ai.calls).includes('hunter2'), 'the AI never got the password');

  // The person sees the window, and where Beeko goes in it.
  const rest = slow(), says = strip.locator('.screen-says'), press = (what) => strip.getByRole('button', { name: what, exact: true }).click();
  await aside();
  await ask(`Rename it in ${name}`, look, act('click', 'Rename'), act('type', 'Note', 'See you at eight', { ...slow(), every: 25 }), act('click', 'Save', undefined, rest));
  await card(`Use ${name}`); await t.button('Allow').tap();
  await strip.getByText('Pressed "Rename"').waitFor({ timeout: 60_000 });
  if (sees) {
    await strip.locator('.screen-seen.is-there').waitFor();
    const ring = await strip.locator('.screen-ring').boundingBox(), window = await strip.locator('.screen-seen').boundingBox();
    assert.ok(ring.x >= window.x - 9 && ring.y >= window.y - 9 && ring.x + ring.width <= window.x + window.width + 9 && ring.y + ring.height <= window.y + window.height + 9, `the ring is in the window: ${JSON.stringify([ring, window])}`);
    await pause(700); await t.shot('used');
    await press('Show the window large'); await t.button('Close').waitFor(); await pause(900); await t.shot('large');
    const [spot, frame] = await page.evaluate(() => ['.large-picture .screen-ring', '.large-picture .scroll'].map((one) => { const { left, top, right, bottom } = document.querySelector(one).getBoundingClientRect(); return { left, top, right, bottom }; }));
    assert.ok((spot.left + spot.right) / 2 > frame.left && (spot.left + spot.right) / 2 < frame.right && spot.top > frame.top - 9 && spot.bottom < frame.bottom + 9, `the ring can be seen in the large one: ${JSON.stringify([spot, frame])}`);
    assert.ok(spot.left >= frame.left - 1 && spot.right <= frame.right + 1, `all of the ring is there from the start: ${JSON.stringify([spot, frame])}`);
    const wide = () => page.evaluate(() => { const all = document.querySelector('.large-picture .scroll'); return all.scrollWidth - all.clientWidth; });
    assert.ok(await wide() <= 1, 'and nothing of the window is cut off at the sides');
    await t.button('Closer').tap(); await pause(700); assert.ok(await wide() > 1, 'a tap brings it closer'); await t.button('Closer').tap(); await pause(300);
    await t.button('Close').click();
  } else { assert.match(await says.textContent(), /^Pressed "Rename"$/); await t.shot('used'); }
  await soon(async () => /Typed into "Note"/.test(await says.textContent()), 'the next step on the phone').catch((error) => assert.fail(`${error.message}\n${results().slice(-2).join('\n')}`)); await pause(500); await t.shot('typed');
  await press('Hide the window'); await page.waitForFunction(() => !document.querySelector('.screen-room.is-open')); await pause(600); await t.shot('hidden');
  await press('Show the window');
  await move(); await over(); rest.every = 0; await free(); assert.deepEqual(is('pressed'), ['Rename']);

  // After the mouse the yes is gone, so there is a card again. Stop on the phone ends it too.
  const writes = slow();
  await aside();
  await ask(`Write a note in ${name}`, look, act('click', 'Rename'), act('type', 'Note', 'not this one', writes));
  await card(`Use ${name}`); await t.button('Allow').tap();
  await page.locator('.screen-used').waitFor(); await strip.getByRole('button', { name: 'Stop using the screen' }).click(); await over(); writes.every = 0; await free();
  assert.match(results().at(-1), /The person pressed Stop on the phone/); assert.notEqual(is('text').at(-1), 'not this one');
}
