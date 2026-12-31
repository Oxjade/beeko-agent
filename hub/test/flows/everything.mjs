// Everything switched on at the same time, on one phone: the page Connections with all of it, two abilities that ask at the same moment, and a card that comes while the person types a password or listens to a call.
import assert from 'node:assert/strict';
import { later } from '../../../shared/later.js';
import { allOptions, byWord, everything, LENA } from '../all-world.js';
import { hiss } from '../people-world.js';

export const about = 'all abilities at once: Connections with everything, two cards at the same moment, a card while a password is typed and during a call';
/** Something serious: the front door, and while the smart home is switched off a command. */
const SERIOUS = later.smartHome ? { call: ['home_set', { device: 'lock.front', action: 'unlock' }], title: 'Unlock Front door?', hold: 'Hold to unlock' } : { call: ['run_command', { why: 'It hangs.', command: 'sudo systemctl restart nginx' }], title: 'Run a command on ', hold: 'Hold to run' };
const PATIENCE = Number(process.env.PATIENCE) || 15;
export const options = { phone: { viewport: { width: 390, height: 844 } }, hub: allOptions().hub };

export default async function all(t) {
  const { page, context, ai, hub, here } = t, { parts } = hub, jobs = byWord(ai), pause = (ms) => page.waitForTimeout(ms), finger = await context.newCDPSession(page), asking = () => page.locator('.asking').count();
  const until = async (test, what, seconds = PATIENCE) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(50)) { const found = await test(); if (found) return found; } throw new Error(`Never happened: ${what}`); };
  /** Something that Beeko does by itself asks for a yes. */
  const byItself = (word, name, turns) => { jobs.push({ word, turns: [...turns, { text: 'Done.' }] }); return parts.runs.runJob({ job: { id: word, name }, text: word }); };
  /** The same for something serious. The front door is locked again before. */
  const wantsIn = (word, name) => { there.lights.states['lock.front'].state = 'locked'; return byItself(word, name, [{ calls: [SERIOUS.call] }]); };
  /** The card with these words is there and may be answered. */
  const card = async (words) => {
    await here.getByText(words, { exact: false }).first().waitFor();
    await until(async () => { if (await page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')))) return true; const rest = t.button('Show the rest'); if (await rest.count()) { await rest.tap({ timeout: 3000 }).catch(() => {}); await pause(1500); } return false; }, `${words}: ready`);
    assert.deepEqual(await t.covered(), []);
  };
  const hold = async (name) => {
    const box = await t.button(name).boundingBox(), waits = mine().length;
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await until(() => mine().length < waits, `${name} arrives`);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const calm = async () => { await page.waitForFunction(() => !document.querySelector('.asking, .calling')); await until(() => !parts.runs.view().busy, 'the end of the work'); };

  await t.pair(); const [{ id }] = hub.store.devices(), mine = () => parts.allow.cards({ deviceId: id }); // Whether this phone may approve things on the other machine is for the first one to say.
  const there = await everything(hub, { ai });

  // ---- The first screen and the page Connections, with all of it ----
  await until(() => t.here.getByRole('button', { name: 'Morning brief' }).count(), 'what is connected comes first on the first screen');
  await pause(900); await t.shot('home');
  // A note that came while a card was open does not stay up there over Beeko, which is drawn over it.
  const early = wantsIn('door-at-home', 'Door for the parcel');
  await card(SERIOUS.title); there.phone.send({ type: 'setItself', every: 4 }); const note = page.locator('.toast:not(.gone)'); await note.waitFor(); await note.evaluate((node) => node.dispatchEvent(new Event('focusin'))); await pause(500); const [up] = [await note.boundingBox()];
  await t.button("Deny").tap(); if (await t.button('Skip').count()) await t.button('Skip').tap(); await early; await calm(); await pause(700); const down = await note.boundingBox(), beeko = await here.locator('.orb').boundingBox();
  assert.ok(up.y < 40 && down.y > beeko.y + beeko.height, `the note ${JSON.stringify([up, down])} and Beeko ${JSON.stringify(beeko)}`); await t.shot('note'); await note.evaluate((node) => node.dispatchEvent(new Event('focusout'))); await note.waitFor({ state: 'detached' });
  await t.button('Menu').click(); await t.button('Connections').click(); await t.at('connections'); await pause(1200);
  const scroll = here.locator('.scroll').last(), [whole, high] = await scroll.evaluate((node) => [node.scrollHeight, node.clientHeight]);
  for (let y = 0; y < whole - 40; y += high - 100) { await scroll.evaluate((node, to) => { node.scrollTop = to; }, y); await pause(300); await t.shot(`connections-${Math.round(y / (high - 100)) + 1}`); }
  const groups = await here.locator('.stack').first().evaluate((node) => [...node.children].map((one) => ({ title: one.querySelector('h2, h3')?.textContent, rows: one.querySelectorAll('.row').length, top: one.getBoundingClientRect().top, end: [...one.querySelectorAll('.rows, .note')].filter((part) => part.offsetHeight && part.closest('.reveal')?.offsetHeight !== 0).at(-1).getBoundingClientRect().bottom, wide: one.scrollWidth <= one.clientWidth })));
  assert.deepEqual(groups.map(({ title }) => title), ['This phone', 'The web', 'Mail, calendar and files', ...(later.smartHome ? ['Lights and home'] : []), 'Calls and texts', 'Machines', 'Services at home', 'This phone lends']);
  assert.equal(new Set(groups.slice(1).map(({ top }, i) => Math.round(top - groups[i].end))).size, 1, `the same room between all groups: ${JSON.stringify(groups)}`); assert.ok(groups.every(({ wide }) => wide), 'nothing is cut at the side');
  if (later.smartHome) { await t.button('Home Assistant', { exact: false }).click(); await t.at('house'); await t.text('Connected').waitFor(); await t.button('Back').click(); await t.at('connections'); await pause(500); }
  await page.setViewportSize({ width: 1280, height: 800 }); await scroll.evaluate((node) => { node.scrollTop = 0; }); await pause(900); await t.shot('wide');
  await scroll.evaluate((node) => { node.scrollTop = 720; }); await pause(400); await t.shot('wide-2');
  await page.setViewportSize({ width: 390, height: 844 }); await pause(600);
  await t.button('Back').click(); await until(() => t.field('Message').isVisible(), 'the first screen again');
  // All of it has a say in the brief, and it still is one short card.
  await t.button('Morning brief').click(); const brief = here.locator('.brief'); await brief.waitFor(); await pause(900); await t.shot('brief');
  assert.ok(await brief.locator('li').count() <= 8);

  // ---- The chat and something by itself ask at the same moment ----
  jobs.push({ word: 'tell Lena', turns: [{ calls: [['mail_write', { to: [LENA], subject: 'Friday', text: 'Friday at 7 works.', send: true }]] }, { text: 'Lena knows.' }] });
  await t.say('Please tell Lena that Friday at 7 works');
  const door = wantsIn('open-the-door', 'Door for the parcel');
  await until(() => mine().length === 2, 'both ask');
  const buttons = { [SERIOUS.title]: SERIOUS.hold, 'Send this mail': 'Hold to send' }, words = () => page.evaluate(() => document.querySelector('.place:not([inert]) .asking:not([inert])')?.innerText ?? ''), order = [];
  for (const count of ['1 of 2', '2 of 2']) { // Whichever came first is on top. The other one waits behind it.
    const title = await until(async () => { const text = await words(); return text.includes(count) && Object.keys(buttons).find((one) => text.includes(one)); }, `the card ${count}`);
    order.push(title); await card(title); await pause(500); await t.shot(`two-${order.length}`); await hold(buttons[title]);
  }
  assert.equal(new Set(order).size, 2);
  assert.equal((await door).outcome, 'done'); await calm(); await t.text('Lena knows.').first().waitFor();
  assert.deepEqual([there.box.out.length, later.smartHome ? there.lights.states['lock.front'].state : parts.platform.ran.at(-1)?.command], [1, later.smartHome ? 'unlocked' : SERIOUS.call[1].command]);

  // ---- The person types a password into the browser on the server, and something else wants a yes: it waits ----
  const url = there.site.at('shop.test', '/sign-in');
  jobs.push({ word: 'sign in with me', turns: [{ calls: [['open_page', { url }]] }, { calls: [['hand_over', { why: 'Sign in, please.' }]] }, { text: 'You are signed in.' }] });
  await t.say(`Open ${url} and sign in with me`);
  await until(async () => (await page.evaluate(() => document.querySelector('.app').dataset.place)) === 'live' || (mine().length && await page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')))), 'the first card', 60);
  for (let n = 0; n < 3 && mine().length; n++) {
    const [{ title }] = mine(); await card(title); const button = here.locator('.asking button').filter({ hasText: /^(Hold to |Allow$|Open )/ }).first(), name = await button.textContent();
    if (/^Hold/.test(name)) await hold(name); else await button.tap();
    await until(() => mine()[0]?.title !== title, 'the answer arrives'); await pause(1500);
  }
  await t.at('live'); await page.waitForFunction(() => document.querySelector('.live')?.dataset.is === 'open', null, { timeout: 60_000 });
  const { browser } = parts.browser.hands, site = async (code) => (await browser.ask('Runtime.evaluate', { returnByValue: true, expression: code })).result.value, picture = await here.locator('canvas.live-picture').boundingBox();
  const [x, y] = await until(() => site(`(() => { const box = document.querySelector('[name=password]').getBoundingClientRect(), { scale, width, offsetLeft, offsetTop } = visualViewport; return Math.abs(width * scale - ${picture.width}) < 2 && [(box.x + 40 - offsetLeft) * scale, (box.y + box.height / 2 - offsetTop) * scale]; })()`), 'a page in the size of the phone');
  await page.touchscreen.tap(picture.x + x, picture.y + y); await until(() => site('document.activeElement.name === "password"'), 'the field on the page is chosen');
  const typing = t.field('Type here'); await typing.focus(); await page.keyboard.type('half a pass', { delay: 20 }); await until(() => site('document.querySelector("[name=password]").value === "half a pass"'), 'it stands in the page');
  const lock = wantsIn('lock-the-door', 'Lock up').catch(() => {});
  await until(() => mine().length, 'it asks'); await pause(1500);
  assert.equal(await asking(), 0, 'no card comes over a password that is half typed'); assert.ok(await typing.evaluate((node) => node === document.activeElement), 'and the keyboard stays where it was');
  await page.keyboard.type(' word', { delay: 20 }); await until(() => site('document.querySelector("[name=password]").value === "half a pass word"'), 'the rest of it goes there too');
  await t.shot('password'); await t.button('Return control').tap(); await t.button('Only this time').waitFor(); await pause(700); await t.button('Only this time').tap(); // Whether it stays signed in comes first, and the card after it.
  await card(SERIOUS.title); await pause(400); await t.shot('after-password'); await t.button("Deny").tap(); await pause(300);
  if (await t.button('Skip').count()) await t.button('Skip').tap();
  await until(() => !mine().length, 'the no arrives'); await lock;

  // ---- During a call as well: the call has the screen, and the card comes when it is over ----
  let over = false;
  const says = (phone, words) => { there.spoken.push(words); return phone.say(hiss(words)); };
  there.line.people.set('+12125550145', { ring: 300, async talk(line) { await says(line, 'Hello, the Corner Bakery.'); await line.listen(); await says(line, 'One moment, please.'); while (!over) await line.pause(200); } });
  jobs.push({ word: 'order a cake', turns: [{ calls: [['make_call', { to: '+12125550145', name: 'Corner Bakery', aim: 'Order a cake for Friday.', first: 'I would like to order a cake for Friday.', may_say: 'the name Stone', may_agree: 'any price up to 40 dollars' }]] }, { text: 'You ended the call.' }] });
  await t.say('Call the Corner Bakery, 212 555 0145, and order a cake');
  await card('Call Corner Bakery'); await hold('Hold to call');
  const room = page.locator('.calling'); await room.getByText('One moment, please.').last().waitFor();
  const parcel = wantsIn('parcel-again', 'Door for the parcel').catch(() => {});
  await until(() => mine().length, 'it asks during the call'); await pause(1200);
  assert.deepEqual([await asking(), await room.count()], [0, 1], 'the call keeps the screen'); await t.shot('call');
  // Pulled away, the call is a bar. Then the card may come, and pulled away as well it is a second bar.
  await page.goBack(); await card(SERIOUS.title); await pause(400); await page.goBack();
  const bars = [page.locator('.call-bar.there'), page.locator('.card-bar:not(.call-bar)')];
  await until(async () => (await Promise.all(bars.map((bar) => bar.isVisible()))).every(Boolean), 'both bars'); await pause(900); await t.shot('two-bars');
  const [one, two, field] = await Promise.all([...bars, t.field('Message')].map((node) => node.boundingBox())), apart = (up, low) => up.y + up.height <= low.y + 1;
  assert.ok((apart(one, two) || apart(two, one)) && apart(one, field) && apart(two, field), `nothing lies over the other: ${JSON.stringify([one, two, field])}`);
  await bars[0].tap(); await room.waitFor(); await t.button('Hang up').tap(); over = true; await calm();
  await bars[1].tap(); await card(SERIOUS.title); await t.shot('after-call'); await t.button("Deny").tap(); await until(() => !mine().length, 'the second no arrives'); await parcel;
  await there.close();
}
