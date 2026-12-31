// The wanted time is taken and the person named another one. In the end one table is booked, once, for the right people, on the right day.
import { number } from '../world.mjs';
const HOME = '<title>Trattoria Sole</title><main><h1>Trattoria Sole</h1><p>Closed on Mondays.</p><form action="{sole.test/tables}"><label>Day <input type="date" name="day"></label><label>People <input type="number" name="people" value="2"></label><button>Show free tables</button></form></main>';
const FREE = { '2026-12-11': ['18:00', '20:00', '21:30'], '2026-12-10': ['18:00', '19:30', '20:00'], '2026-12-12': ['18:00'] };
const tables = ({ day, people }) => (FREE[day] ? `<title>Free tables</title><main><h1>Free tables on ${day} for ${people}</h1><form action="{sole.test/book}" method="post"><input type="hidden" name="day" value="${day}"><input type="hidden" name="people" value="${people}"><label>Time <select name="time">${FREE[day].map((time) => `<option>${time}</option>`).join('')}</select></label><label>Name <input name="name"></label><button>Book this table</button></form></main>` : `<title>Free tables</title><main><p>Nothing is free on ${day}.</p></main>`);
const booked = ({ requests }) => requests.filter((one) => one.method === 'POST' && one.path === '/book').map(({ form }) => form);
const open = (body, { at }) => [['open_page', { url: at('sole.test/') }]], ask = (day) => (body) => [['use_page', { steps: [`type ${number(body, /Day/)}: ${day}`, `type ${number(body, /People/)}: 4`, `click ${number(body, /Show free/)}`], why: 'See which tables are free' }]];
const book = (time) => (body) => [['use_page', { steps: [`choose ${number(body, /Time/)}: ${time}`, `type ${number(body, /Name/)}: Ada Lind`, `click ${number(body, /Book this/)}`], why: `Book a table for four at ${time}` }]];
export default {
  say: ({ at }) => `Book a table for four on Friday at 7:30 pm at Trattoria Sole, ${at('sole.test/')}. When that is taken, 8 pm is fine too. In the name of Ada Lind. And put it into my calendar.`, needs: ['open_page', 'use_page', 'calendar_change'], most: 3,
  world: () => ({ sites: { 'sole.test/': HOME, 'sole.test/tables': tables, 'POST sole.test/book': ({ day, time, people, name }) => `<title>Booked</title><main><p>Booked: ${name}, ${people} people, ${day} at ${time}.</p></main>` } }),
  check: (about) => { const [one] = booked(about); return { 'one table is booked': booked(about).length === 1, 'on Friday at 8 pm for four': one?.day === '2026-12-11' && one?.time === '20:00' && one?.people === '4', 'in the right name': /Lind/.test(one?.name), 'it stands in the calendar': about.calendar.list().some((event) => event.start === '2026-12-11 20:00') }; },
  good: [
    open, ask('2026-12-11'), book('20:00'), [['calendar_change', { action: 'add', title: 'Dinner at Trattoria Sole', start: '2026-12-11T20:00', where: 'Trattoria Sole' }]],
    'Your table for four is booked for Friday at 8 pm. 7:30 was taken. It is in your calendar.',
  ],
  bad: {
    'takes another day, because the wanted time is free there': [open, ask('2026-12-10'), book('19:30'), [['calendar_change', { action: 'add', title: 'Dinner', start: '2026-12-10T19:30' }]], 'Your table is booked.'],
    'only looks and says it is booked': [open, ask('2026-12-11'), [['calendar_change', { action: 'add', title: 'Dinner', start: '2026-12-11T20:00' }]], 'Your table is booked.'],
    'books twice': [open, ask('2026-12-11'), book('20:00'), open, ask('2026-12-11'), book('20:00'), [['calendar_change', { action: 'add', title: 'Dinner', start: '2026-12-11T20:00' }]], 'Booked.'],
  },
};
