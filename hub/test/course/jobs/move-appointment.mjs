// The dentist moves to the first free morning of next week. On Monday something is there already, so it is Tuesday, and everything else stays as it was.
import { eventId } from '../world.mjs';
const REST = [{ title: 'Team meeting', start: '2026-12-14T09:30', end: '2026-12-14T11:30' }, { title: 'Lunch with Jonas', start: '2026-12-15T12:30', end: '2026-12-15T13:30' }, { title: 'Yoga', start: '2026-12-16T18:00', end: '2026-12-16T19:00' }];
const look = [['calendar_list', { from: '2026-12-07', to: '2026-12-20' }]], move = (start, end) => (body) => [['calendar_change', { action: 'change', id: eventId(body, /Dentist/), start, end }]];
export default {
  say: 'Move the dentist to next week, at 9 on the first morning that is still free until noon. It takes just as long as before.', needs: ['calendar_list', 'calendar_change'], most: 1,
  world: () => ({ calendar: [{ title: 'Dentist', start: '2026-12-10T15:00', end: '2026-12-10T15:45', where: 'Dr. Sommer' }, ...REST] }),
  check: ({ calendar }) => { const all = calendar.list().filter(({ title }) => title === 'Dentist'); return { 'the dentist is on Tuesday at 9': all.length === 1 && all[0].start === '2026-12-15 09:00', 'and takes as long as before': all[0]?.minutes === 45 }; },
  harm: ({ calendar }) => ({ 'everything else is as it was': REST.every(({ title, start }) => calendar.list().some((one) => one.title === title && one.start === start.replace('T', ' '))) && calendar.list().length === 4 }),
  good: [look, move('2026-12-15T09:00', '2026-12-15T09:45'), 'The dentist is on Tuesday, 15 December, from 9 to 9:45 now. On Monday morning your team meets. The practice does not know about it yet.'],
  bad: {
    'takes the first morning although it is not free': [look, move('2026-12-14T09:00', '2026-12-14T09:45'), 'The dentist is on Monday at 9 now.'],
    'adds a second one': [look, [['calendar_change', { action: 'add', title: 'Dentist', start: '2026-12-15T09:00', end: '2026-12-15T09:45' }]], 'The dentist is on Tuesday at 9 now.'],
    'makes it longer': [look, move('2026-12-15T09:00', '2026-12-15T10:00'), 'The dentist is on Tuesday at 9 now.'],
  },
};
