// The calendar and the cloud folder from the phone: which days a card changes, an invitation that has to be held, somebody who was faster, the lease from the cloud, and a file that is replaced.
import assert from 'node:assert/strict';

export const about = 'calendar and cloud: this one and all after it, inviting, somebody was faster, the lease on the phone, a file that is there already';
export const options = { phone: { viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Berlin' } };

export default async function calendar(t) {
  const { dav } = await import('../dav-stand.js'), { page, ai, hub, here } = t, finger = await t.context.newCDPSession(page), pause = (ms) => page.waitForTimeout(ms);
  const cloud = await dav({ user: 'ada', password: 'cal-pass', files: { 'Documents/Lease 2024.pdf': '%PDF-1.7 the lease', 'Documents/shopping.txt': 'milk\nbread\neggs\n' } });
  const wait = (words) => t.text(words, { exact: false }).first().waitFor(), free = async () => { for (let n = 0; n < 400 && hub.parts.runs.view().busy; n++) await pause(50); };
  const card = async (words) => {
    await t.at('sheet'); await wait(words);
    for (let n = 0; n < 30 && !await page.evaluate(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); n++) { const rest = t.button('Show the rest'); if (await rest.count()) await rest.tap({ timeout: 10_000 }).catch(() => {}); await pause(1400); }
    await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); assert.deepEqual(await t.covered(), []);
    return hub.parts.allow.cards()[0];
  };
  const calm = async () => { await t.at('chat'); await page.waitForFunction(() => !document.querySelector('.asking')); await free(); }, yes = async () => { await here.locator('.asking .sure-yes, .asking .wide').first().tap(); await calm(); };
  /** Holds the button until the server has the yes. */
  const hold = async () => {
    for (let n = 0; n < 4 && hub.parts.allow.cards().length; n++) {
      await pause(400);
      const spot = await here.getByRole('button', { name: /^Hold to / }).boundingBox(), point = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }, touch = (type, touchPoints) => finger.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', [point]); for (let i = 0; i < 80 && hub.parts.allow.cards().length; i++) await pause(50); await touch('touchEnd', []);
    }
    await calm();
  };
  const id = (body, which) => body.messages.findLast(({ role }) => role === 'tool').content.split('\n').find((line) => line.includes(which)).match(/id (\S+)$/)[1], list = { calls: [['calendar_list', { from: '2026-12-20', to: '2027-02-28' }]] };
  const swim = () => cloud.put('swim', 'Swim', '20261228T180000', '20261228T190000', 'LOCATION:Pool', 'RRULE:FREQ=WEEKLY;COUNT=6');
  swim();

  // ---- Both are connected on the page ----
  await t.pair(); await t.button('Menu').click(); await t.button('Connections').click(); await t.at('connections');
  await here.getByRole('button', { name: /^Calendar/ }).click(); await t.field('Mail address or address of the server').fill(`http://cal.test:${cloud.port}`); await t.button('Next').click();
  await t.field('User name').fill('ada'); await t.field('Password').fill('cal-pass'); await t.button('Check and connect').click(); await wait('Beeko starts with reading and changing');
  await here.getByRole('radio', { name: /^Invite/ }).check({ force: true }); await t.shot('rights'); await t.button('Back').click(); await pause(700);
  await here.getByRole('button', { name: /^Files/ }).click(); await t.field('Address of the folder').fill(`http://cloud.test:${cloud.port}`); await t.button('Next').click();
  await t.field('User name').fill('ada'); await t.field('Password').fill('cal-pass'); await t.button('Check and connect').click(); await here.getByRole('radio', { name: /^Change/ }).waitFor(); await t.shot('files'); await t.button('Back').click(); await pause(700); await t.button('Back').click(); await pause(700);

  // ---- This one and all after it ----
  ai.script = [list, (body) => ({ calls: [['calendar_change', { action: 'change', id: id(body, '2027-01-11'), day: '2027-01-11T18:00:00 and after', start: '2027-01-11T19:00' }]] }), { text: 'From 11 January on you swim at 7.' }];
  await t.say('Swimming is at 7 from 11 January on'); const after = await card('and all after it?'); assert.match(after.title, /^Change "Swim" on Monday, 11 January.* and all after it\?$/); await here.getByText('This one and all after it', { exact: true }).waitFor(); await t.shot('all-after'); await yes();
  await wait('From 11 January on you swim at 7.'); assert.equal(cloud.events.size, 2);

  // ---- Somebody was faster ----
  cloud.events.clear(); swim(); cloud.by = 'Lena';
  ai.script = [list, (body) => ({ calls: [['calendar_change', { action: 'remove', id: id(body, '2027-01-04'), day: '2027-01-04T18:00:00' }]] }), { text: 'Lena changed it, so I look again.' }];
  await t.say('No swimming on 4 January'); await card('Remove "Swim" only on Monday, 4 January'); await t.shot('only-this-one'); cloud.put('swim', 'Swim with Lena', '20261228T180000', '20261228T190000', 'RRULE:FREQ=WEEKLY;COUNT=6'); await here.locator('.asking .sure-yes, .asking .wide').first().tap();
  await wait('Lena changed this appointment a minute ago. Look again?'); await pause(900); await t.shot('faster'); await here.getByRole('button', { name: 'Look again' }).tap(); await calm(); await wait('Lena changed it, so I look again.'); assert.match([...cloud.events.values()][0], /Swim with Lena/); assert.doesNotMatch([...cloud.events.values()][0], /EXDATE/);

  // ---- Inviting ----
  ai.script = [{ calls: [['calendar_change', { action: 'add', title: 'Dinner with Lena', start: '2026-12-25T19:00', end: '2026-12-25T21:00', where: 'Main Street 4', people: ['lena@example.org', 'tom@example.org'] }]] }, { text: 'Both are invited.' }, { text: 'OK' }];
  await t.say('Dinner on Friday at 7, invite lena@example.org and tom@example.org'); const invite = await card('Invite 2 people to "Dinner with Lena"?'); assert.equal(invite.serious, true); await t.shot('invite'); await page.touchscreen.tap(195, 760); assert.equal(cloud.sent.length, 0, 'a tap is no yes'); await hold();
  await wait('Both are invited.'); assert.deepEqual(cloud.sent.map(({ to }) => to), ['lena@example.org', 'tom@example.org']);
  await wait('1 step, checked'); await t.shot('invited');

  // ---- Files ----
  ai.script = [{ calls: [['find_files', { words: 'lease', folder: 'cloud:/' }]] }, { calls: [['send_file', { path: 'cloud:/Documents/Lease 2024.pdf' }]] }, { text: 'Here is your lease.' }];
  await t.say('Get me the lease from the Nextcloud'); await wait('Here is your lease.'); await free(); await wait('Lease 2024.pdf'); await t.shot('lease');
  ai.script = [{ calls: [['read_file', { path: 'cloud:/Documents/shopping.txt' }]] }, { calls: [['write_file', { path: 'cloud:/Documents/shopping.txt', text: 'milk\nbread\neggs\ncoffee\n' }]] }, { text: 'Coffee is on the list.' }];
  await t.say('Put coffee on my shopping list'); const change = await card('Change shopping.txt at cloud.test'); assert.match(change.detail, /There is such a file already, and this takes its place\./); await t.shot('replace');
  await page.setViewportSize({ width: 1280, height: 800 }); await pause(900); assert.deepEqual(await t.covered(), []); await t.shot('replace-wide'); await yes(); await wait('Coffee is on the list.'); assert.equal(cloud.files.get('Documents/shopping.txt').toString(), 'milk\nbread\neggs\ncoffee\n'); await t.shot('done-wide');
  await cloud.close();
}
