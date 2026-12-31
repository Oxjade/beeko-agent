// The cards on small phones, in a chat where Beeko has read other things before: the button for the yes is in sight at once, without a tap on "Show the rest".
import assert from 'node:assert/strict';
import { allOptions, byWord, everything, LENA } from '../all-world.js';

export const about = 'on a phone of 390x780 and one of 360x640 the yes of a standing order, a mail, a text, a call, a command and more is in sight at once, also with what was read before';
const PATIENCE = Number(process.env.PATIENCE) || 15, SIZES = [[390, 780], [360, 640]];
export const options = { hub: allOptions().hub };

/** What the AI asks for, and the beginning of the title of the card. */
const CARDS = [
  ['certificate', 'order', { name: 'certificate', on: 'certificate', below: 14, what: 'Renew the certificate of your website.', may: ['start certbot.service'] }, 'Let Beeko do this by itself?'],
  ['nginx', 'order', { name: 'nginx', on: 'service', target: 'nginx.service', what: 'Restart nginx.', may: ['restart nginx.service'] }, 'Let Beeko do this by itself?'],
  ['receipts', 'order', { name: 'receipts', at: '17:00', days: ['fri'], what: 'Put the receipts in your mail into Invoices.', may: ['move mail from shop@example.org to Invoices'] }, 'Let Beeko do this by itself?'],
  ['mail', 'mail_write', { to: [LENA], subject: 'Friday', text: 'Hi Lena,\n\nFriday at 7 works for me.\n\nAda', send: true }, 'Send this mail'],
  ['calendar', 'calendar_change', { action: 'add', title: 'Dinner with Lena', start: '2027-01-08T19:00', end: '2027-01-08T21:00', where: 'Trattoria Sole' }, 'Add "Dinner with Lena"'],
  ['text', 'send_message', { to: '+12125550143', name: 'Dan', text: 'Hi Dan, this is Ada. I am 20 minutes late.' }, 'Send a text to Dan'],
  ['call', 'make_call', { to: '+12125550142', name: 'Trattoria Sole', aim: 'A table for 4 on Friday at 7:30 pm.', first: 'I would like to book a table for Friday.' }, 'Call Trattoria Sole'],
  ['command', 'run_command', { why: 'Look who is logged in', command: 'sudo systemctl restart nginx' }, 'Run a command'],
  ['file', 'write_file', { path: '~/list.txt', text: 'boxes\ntape\nvan\n' }, 'Create'],
  ['service', 'service', { service: 'Portainer', method: 'POST', path: '/api/endpoints/1/docker/containers/web/restart', why: 'Restart the container web' }, ''],
  ['door', 'home_set', { device: 'lock.front', action: 'unlock' }, 'Unlock Front door?'],
];

export default async function small(t) {
  const { page, ai, hub, here } = t, { parts } = hub, jobs = byWord(ai), pause = (ms) => page.waitForTimeout(ms), wrong = [];
  const until = async (test, what) => { for (const end = Date.now() + PATIENCE * 1000; Date.now() < end; await pause(50)) { const found = await test(); if (found) return found; } throw new Error(`Never happened: ${what}`); };
  await t.pair();
  const there = await everything(hub, { ai });
  // What was read earlier in this chat: the state of the server, the list of mails, a mail and a page.
  parts.say({ text: 'nginx.service on atlas has failed.', from: { job: 'news', name: 'News' }, outside: true, seen: [{ name: 'the state of your server', text: 'nginx.service on atlas has failed.' }, { name: 'the list of your mail', text: 'nginx.service on atlas has failed.' }, { name: 'news.example.org', text: 'nginx.service on atlas has failed.' }] });
  const tools = new Set(hub.parts.runs ? (await import('../../src/tools/index.js')).toolsFor(parts).map(({ name }) => name) : []);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const [word, tool, args, title] of CARDS) {
      if (!tools.has(tool)) continue; // Such as the smart home, which can be switched off for all.
      const say = `CARD-${word}-${width} for ${LENA}, +1 212 555 0143, +1 212 555 0142`;
      let got = '';
      jobs.push({ word: `CARD-${word}-${width}`, turns: [{ calls: [[tool, args]] }, (body) => { got = body.messages.at(-1).content; return { text: `Over: ${word}.` }; }] });
      await t.say(say);
      const card = await until(() => parts.allow.cards()[0], `the card ${word}`).catch((error) => { throw new Error(`${error.message}. ${got}`); });
      assert.ok(card.title.startsWith(title), `${word}: ${card.title}`);
      await page.locator('.asking').waitFor(); await pause(1500); await t.shot(`${word}-${width}`);
      const { unread, room, need } = await page.evaluate(() => { const sheet = document.querySelector('.asking'), matter = sheet.querySelector('.card-matter'); return { unread: sheet.classList.contains('is-unread'), room: matter.clientHeight, need: matter.scrollHeight }; });
      // A call says who is called, what Beeko says and may promise there, and what it costs. That is more than a screen, so its yes comes after the reading.
      if (unread !== (word === 'call')) wrong.push(`${width}x${height} ${word}: ${need} of ${room} pixels`);
      if (process.env.TELL) console.log(`${width}x${height} ${word}: needs ${need}, has ${room}${unread ? ' <<<' : ''} | ${card.detail ?? ''} | ${card.warning ?? ''}`);
      parts.allow.refuse(card.id);
      await until(async () => !parts.runs.view().busy && !(await page.locator('.asking').count()), `the end of ${word}`);
    }
  }
  await there.close();
  assert.deepEqual(wrong, []);
}
