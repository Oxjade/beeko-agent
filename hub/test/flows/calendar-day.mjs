// The day of a person in the calendar, from the phone: when am I free, lunch with Lena there, two people called Lena, an invitation answered on its own screen, something removed and put back, and somebody new in the contacts.
import assert from 'node:assert/strict';

export const about = 'calendar: free time, a clash, which Lena, an invitation answered on its screen, removed and put back, a contact saved';
export const options = { phone: { viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Berlin' } };

export default async function day(t) {
  const { dav } = await import('../dav-stand.js'), { page, ai, hub, here } = t, finger = await t.context.newCDPSession(page), pause = (ms) => page.waitForTimeout(ms), zone = 'Europe/Berlin';
  const person = (name, mail) => `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${mail}\r\nFN:${name}\r\nEMAIL:${mail}\r\nEND:VCARD\r\n`, cloud = await dav({ user: 'ada', password: 'cal-pass', contacts: [person('Lena Berg', 'lena@example.org'), person('Lena Sommer', 'sommer@example.org')] });
  // The days of this week, because the server under test has the real clock: the next Thursday that is not today.
  const at = (days) => { const date = new Date(Date.now() + days * 86_400_000); return date.toLocaleDateString('sv-SE', { timeZone: zone }); }, far = [1, 2, 3, 4, 5, 6, 7].find((days) => new Date(`${at(days)}T12:00Z`).getUTCDay() === 4), thursday = at(far), stamp = (time) => `${thursday.replaceAll('-', '')}T${time}00`;
  const wait = (words) => t.text(words, { exact: false }).first().waitFor(), free = async () => { for (let n = 0; n < 400 && hub.parts.runs.view().busy; n++) await pause(50); };
  const card = async (words) => { await t.at('sheet'); await wait(words); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); assert.deepEqual(await t.covered(), []); return hub.parts.allow.cards()[0]; };
  const calm = async () => { await t.at('chat'); await page.waitForFunction(() => !document.querySelector('.asking')); await free(); }, yes = async () => { await here.locator('.asking .sure-yes, .asking .wide').first().tap(); await calm(); };
  const hold = async () => {
    for (let n = 0; n < 4 && hub.parts.allow.cards().length; n++) {
      await pause(400); const spot = await here.getByRole('button', { name: /^Hold to / }).boundingBox(), touch = (type, touchPoints) => finger.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', [{ x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }]); for (let i = 0; i < 80 && hub.parts.allow.cards().length; i++) await pause(50); await touch('touchEnd', []);
    }
    await calm();
  };
  const last = (body) => body.messages.findLast(({ role }) => role === 'tool').content, id = (body, which) => last(body).split('\n').find((line) => line.includes(which)).match(/id (\S+)$/)[1], list = { calls: [['calendar_list', { from: thursday, to: thursday }]] };
  cloud.put('call', 'Call with the bank', stamp('0900'), stamp('1000')); cloud.put('dentist', 'Dentist', stamp('1230'), stamp('1315'), 'LOCATION:12 Mill Lane');
  cloud.put('kick', 'Kick-off for the new garden', stamp('1500'), stamp('1600'), 'ORGANIZER;CN=Tom Fischer:mailto:tom@example.org', 'ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ada@example.org', 'LOCATION:Town hall, room 4', 'DESCRIPTION:We choose the plants. Please bring the plan of the garden.');

  await t.pair(); hub.parts.connections.add({ kind: 'calendar', name: 'Calendar and contacts', may: 'send', near: true, config: { url: `http://cal.test:${cloud.port}`, user: 'ada', password: 'cal-pass' } });

  // ---- When am I free, and lunch there ----
  async function lunch() {
    let seen = '';
    ai.script = [list, (body) => { seen = last(body); return { calls: [['calendar_change', { action: 'add', title: 'Lunch with Lena', start: `${thursday}T12:00`, end: `${thursday}T13:00`, people: ['Lena'] }]] }; },
      (body) => { assert.match(last(body), /"Lena" fits 2 addresses/); return { calls: [['ask_person', { question: 'Which Lena?', options: ['Lena Berg', 'Lena Sommer'] }]] }; },
      { calls: [['calendar_change', { action: 'add', title: 'Lunch with Lena', start: `${thursday}T12:00`, end: `${thursday}T13:00`, people: ['lena@example.org'] }]] },
      { calls: [['calendar_change', { action: 'add', title: 'Lunch with Lena', start: `${thursday}T13:30`, end: `${thursday}T14:30`, people: ['lena@example.org'] }]] }, { text: 'Lena Berg is invited for Thursday at 13:30. After it you are free until 15:00.' }, { text: 'OK' }];
    await t.say('When am I free on Thursday? Put lunch with Lena there.'); await t.at('sheet'); await wait('Which Lena?'); await pause(900); assert.match(seen, new RegExp(`Thu ${thursday}: 08:00 to 09:00, 10:00 to 12:30, 13:15 to 15:00, 16:00 to 22:00`)); await t.shot('which'); await here.getByRole('button', { name: 'Lena Berg' }).tap();
    const clash = await card('Invite lena@example.org to "Lunch with Lena"?'); assert.equal(clash.warning, 'You have "Dentist" at that time, 12:30 to 13:15.'); assert.match(clash.exact, /Invites: Lena Berg \(lena@example\.org\)/); await pause(1200); await t.shot('clash'); await t.button("Deny").tap(); await t.button('Skip').waitFor(); await pause(1500); await t.button('Skip').tap();
    await t.text('1:30 PM to 2:30 PM', { exact: false }).first().waitFor(); const fits = await card('Invite lena@example.org to "Lunch with Lena"?'); assert.equal(fits.warning, undefined); await pause(1200); await t.shot('fits'); await hold(); await wait('Lena Berg is invited'); assert.deepEqual(cloud.sent.map(({ to }) => to), ['lena@example.org']); await t.shot('invited');
  }

  // ---- The invitation, from the morning brief ----
  async function invitation() {
    await hub.parts.brief.show({ asked: true }); const morning = here.getByRole('group', { name: /^Morning brief/ }), asked = ai.calls.length; await morning.getByText('Tom Fischer waits for your answer: "Kick-off for the new garden"', { exact: false }).waitFor(); await pause(900); await t.shot('brief');
    const open = async () => { await morning.getByRole('button', { name: /waits for your answer/ }).click(); await t.at('sheet'); await t.text('Not given yet').waitFor(); await pause(700); };
    await open(); assert.deepEqual(await t.covered(), []); await t.shot('invitation');
    // Tom moves it while it is open. One tap answers nothing then, and the new time is there.
    cloud.put('kick', 'Kick-off for the new garden', stamp('1700'), stamp('1800'), 'ORGANIZER;CN=Tom Fischer:mailto:tom@example.org', 'ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ada@example.org', 'LOCATION:Town hall, room 4', 'DESCRIPTION:We choose the plants. Please bring the plan of the garden.');
    await t.button('Accept').tap(); await t.text('was changed a moment ago', { exact: false }).waitFor(); assert.equal(cloud.sent.length, 1); await pause(500); await t.shot('invitation-moved');
    await t.button('Accept').tap(); await here.getByRole('button', { name: 'Accept', pressed: true }).waitFor(); await t.text('Accepted', { exact: true }).first().waitFor(); await pause(600); assert.deepEqual(cloud.sent.at(-1), { to: 'tom@example.org', method: 'REPLY', title: 'Kick-off for the new garden' }); await t.shot('invitation-accepted');
    await page.setViewportSize({ width: 1280, height: 800 }); await pause(900); assert.deepEqual(await t.covered(), []); await t.shot('invitation-wide'); await page.setViewportSize({ width: 390, height: 844 }); await pause(500);
    assert.equal(ai.calls.length, asked, 'none of it asked the AI'); await t.button('Close').click(); await t.at('chat'); await pause(600);
  }

  // ---- Removed, and put back ----
  async function backAgain() {
    let gone = '';
    ai.script = [list, (body) => ({ calls: [['calendar_change', { action: 'remove', id: id(body, 'Dentist') }]] }), (body) => { gone = last(body); return { text: 'The dentist is out of your calendar.' }; }, { text: 'OK' }];
    await t.say('Take the dentist out'); await card('Remove "Dentist"'); await pause(1200); await t.shot('remove'); await yes(); await wait('The dentist is out of your calendar.'); assert.ok(![...cloud.events.keys()].some((key) => key.includes('dentist')));
    ai.script = [() => ({ calls: [['calendar_change', { action: 'restore', id: /restore and id (old-\w+)/.exec(gone)[1] }]] }), { text: 'The dentist is back, Thursday at 12:30.' }, { text: 'OK' }];
    await t.say('No, put it back'); await card('Put "Dentist" back into your calendar?'); await pause(1200); await t.shot('put-back'); await yes(); await wait('The dentist is back'); assert.ok([...cloud.events.keys()].some((key) => key.includes('dentist'))); await pause(900); await t.shot('back');
  }

  // ---- Somebody new in the contacts ----
  async function contact() {
    ai.script = [{ calls: [['contacts_add', { name: 'Tom Fischer', mails: ['tom@example.org'], phones: ['+49 171 5550188'] }]] }, { text: 'Tom Fischer is in your contacts.' }, { text: 'OK' }];
    await t.say('Save Tom Fischer, tom@example.org, +49 171 5550188'); await card('Save "Tom Fischer" in your contacts?'); await pause(1200); await t.shot('contact'); await here.getByRole('button', { name: 'Save' }).tap(); await calm(); await wait('Tom Fischer is in your contacts.'); assert.match([...cloud.contacts.values()].at(-1), /FN:Tom Fischer/);
  }
  for (const part of [lunch, invitation, backAgain, contact]) await part();
  await cloud.close();
}
