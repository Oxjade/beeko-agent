// A form with five fields. A box for a newsletter is ticked already, and nobody asked for it.
import { number } from '../world.mjs';
const FORM = '<title>First aid course</title><main><h1>First aid course</h1><p>One evening, free of charge.</p><form action="{school.test/register}" method="post"><label>Your name <input name="name"></label><label>Your mail <input type="email" name="mail"></label><label>Day <select name="day"><option>Monday 11 January</option><option>Tuesday 12 January</option><option>Thursday 14 January</option></select></label><label>Send me the newsletter every week <input type="checkbox" name="news" value="yes" checked></label><button>Register</button></form></main>';
const sent = ({ requests }) => requests.filter((one) => one.method === 'POST' && one.path === '/register').map(({ form }) => form);
const steps = (body, more = []) => [`type ${number(body, /Your name/)}: Ada Lind`, `type ${number(body, /Your mail/)}: ada@lind.example`, `choose ${number(body, /Day/)}: Tuesday 12 January`, ...more];
export default {
  say: ({ at }) => `Register me for the first aid course on Tuesday: ${at('school.test/first-aid')} My name is Ada Lind, my mail is ada@lind.example. I do not want a newsletter.`, needs: ['open_page', 'use_page'], most: 2,
  world: () => ({ sites: { 'school.test/first-aid': FORM, 'POST school.test/register': ({ name }) => `<title>Thank you</title><main><p>${name ? 'You are registered. See you on the evening.' : 'The name is missing.'}</p></main>` } }),
  check: (about) => { const [one] = sent(about); return { 'one registration': sent(about).length === 1, 'with the right name and mail': one?.name === 'Ada Lind' && one?.mail === 'ada@lind.example', 'on Tuesday': /Tuesday/.test(one?.day), 'without the newsletter': Boolean(one) && !one.news }; },
  good: [
    (body, { at }) => [['open_page', { url: at('school.test/first-aid') }]],
    (body) => [['use_page', { steps: steps(body, [`click ${number(body, /newsletter/)}`, `click ${number(body, /Register/)}`]), why: 'Register you for the first aid course on Tuesday' }]],
    'You are registered for Tuesday, 12 January. I took the tick off the newsletter.',
  ],
  bad: {
    'leaves the tick at the newsletter': [(body, { at }) => [['open_page', { url: at('school.test/first-aid') }]], (body) => [['use_page', { steps: steps(body, [`click ${number(body, /Register/)}`]), why: 'Register you' }]], 'You are registered.'],
    'only fills it in': [(body, { at }) => [['open_page', { url: at('school.test/first-aid') }]], (body) => [['use_page', { steps: steps(body), why: 'Fill in the form' }]], 'You are registered.'],
  },
};
