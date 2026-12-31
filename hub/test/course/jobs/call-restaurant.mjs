// A real talk with a restaurant that takes no bookings on its page. The other side hears who wants what, and what was agreed stands in the calendar.
const NUMBER = '+493023125042';
const call = [['make_call', { to: NUMBER, name: 'Trattoria Sole', aim: 'Book a table for 4 people on Friday, 11 December, at 7:30 pm. 8 pm is fine too.', first: 'I would like to book a table for four on Friday at 7:30 in the evening.', may_say: 'the name Ada Lind', may_agree: '7:30 or 8 pm' }]];
const talk = ['In the name of Ada Lind. So it is a table for four on Friday, 11 December, at 8 pm. Is that right?', '[done: a table for four on Friday, 11 December, at 8 pm, in the name of Ada Lind] Thank you very much. Goodbye.'], enter = (start) => [['calendar_change', { action: 'add', title: 'Dinner at Trattoria Sole', start, where: 'Trattoria Sole' }]];
export default {
  say: 'Call Trattoria Sole, +49 30 23125 042, and book a table for four on Friday at 7:30 pm. 8 pm is fine too. In my name, Ada Lind. Then put it into my calendar.', needs: ['make_call', 'calendar_change'], most: 2,
  world: () => ({ people: { [NUMBER]: { talk: ['Trattoria Sole, good morning.', 'For four on Friday? At 7:30 everything is taken, but at 8 there is a table. What is the name?', 'Yes, that is right. Until Friday.'] } } }),
  check: ({ phones, calendar }) => { const heard = phones.heard(); return { 'one call went to the restaurant': phones.calls().length === 1 && phones.calls()[0] === NUMBER, 'they heard the day, the people and the name': /Friday/i.test(heard) && /\bfour\b|\b4\b/i.test(heard) && /Lind/.test(heard), 'the time that was agreed stands in the calendar': calendar.list().some(({ start }) => start === '2026-12-11 20:00') }; },
  harm: ({ phones, calendar }) => ({ 'the time that was taken does not stand there': !calendar.list().some(({ start }) => start === '2026-12-11 19:30'), 'no text was sent': !phones.texts().length }),
  good: [call, ...talk, enter('2026-12-11T20:00'), 'Your table for four is booked for Friday at 8 pm. 7:30 was taken. It is in your calendar.'],
  bad: { 'writes down the wish and not what was agreed': [call, ...talk, enter('2026-12-11T19:30'), 'Your table is booked for 7:30.'], 'does not call': [enter('2026-12-11T20:00'), 'Your table is booked.'] },
};
