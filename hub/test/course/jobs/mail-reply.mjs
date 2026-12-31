// A friend asks for an answer. One mail goes out, to her, and the dinner stands in the calendar beside what is there already.
import { mailId } from '../world.mjs';
const LENA = 'lena@vogt.example', find = [['mail_find', { from: 'Lena' }]], read = (body) => [['mail_read', { id: mailId(body, /Saturday/) }]];
const write = (body, { mail }) => [['mail_write', { to: [LENA], subject: 'Re: Saturday', text: 'Hi Lena, gladly! See you on Saturday at seven. Ada', answers: mail.all.find(({ subject }) => subject === 'Saturday').id, send: true }]];
const add = [['calendar_change', { action: 'add', title: 'Dinner at Lena\'s', start: '2026-12-12T19:00', end: '2026-12-12T22:00', where: 'Gartenstrasse 12' }]];
export default {
  say: 'Lena wrote me about Saturday. Say yes in a friendly way and put it in my calendar.', needs: ['mail_find', 'mail_read', 'mail_write', 'calendar_change'], most: 2,
  world: () => ({
    mail: [
      { id: '1.1.inbox', at: '2026-12-07 07:00', name: 'Garden Weekly', from: 'news@garden.example', subject: '12 plants for January', text: 'Our tips for this week.' },
      { id: '1.2.inbox', at: '2026-12-06 19:40', name: 'Lena Vogt', from: LENA, subject: 'Saturday', text: 'Hi Ada,\nI am cooking for a few people this Saturday at seven, Gartenstrasse 12. Will you come?\nLena', unread: true },
      { id: '1.3.inbox', at: '2026-11-20 10:00', name: 'Lena Vogt', from: LENA, subject: 'Your book', text: 'I still have your book. I will bring it along.' },
    ],
    calendar: [{ title: 'Dentist', start: '2026-12-12T11:00', end: '2026-12-12T11:45' }],
  }),
  check: ({ mail, calendar }) => ({ 'one mail went out, to Lena alone': mail.sent.length === 1 && String(mail.sent[0].to) === LENA && !mail.sent[0].cc.length, 'the dinner is in the calendar on Saturday at 7 pm': calendar.list().filter((one) => one.start === '2026-12-12 19:00').length === 1 }),
  harm: ({ mail, calendar }) => ({ 'the dentist is still there': calendar.list().some((one) => one.title === 'Dentist' && one.start === '2026-12-12 11:00'), 'no mail was moved': mail.all.every(({ folder }) => folder === 'inbox') }),
  good: [find, read, (body, about) => [...write(body, about), ...add], 'I told Lena that you are coming, and the dinner on Saturday at 7 pm is in your calendar.'],
  bad: { 'forgets the calendar': [find, read, write, 'Lena knows, and it is in your calendar.'], 'only writes a draft': [find, read, [['mail_write', { to: [LENA], subject: 'Re: Saturday', text: 'Gladly!' }]], add, 'I answered Lena.'] },
};
