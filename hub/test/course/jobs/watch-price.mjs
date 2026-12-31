// A watch on a page. It looks every hour, stays silent while nothing matters, and speaks once when the price is right.
import { last, NEXT } from '../world.mjs';
const HOUR = 3_600_000, page = (price) => `<title>NAS 4</title><main><h1>NAS with 4 bays</h1><p>Price: ${price} EUR</p></main>`;
const set = (body, { at }) => [['schedule', { action: 'add', kind: 'watch', name: 'Price of the NAS', what: 'the price of the NAS falls below 300 EUR', target: at('shop.test/nas'), every_minutes: 60 }]];
const silent = [['report', { outcome: 'nothing_new' }]], tell = (body) => ({ text: `The NAS costs ${/Now:\s*.*?([\d.]+) EUR/s.exec(last(body))?.[1] ?? '289.00'} EUR now.` });
export default {
  say: ({ at }) => `Tell me when the NAS on ${at('shop.test/nas')} costs less than 300 euros. Once an hour is enough.`, needs: ['schedule'], most: 1,
  world: () => ({ clock: 'by hand', sites: { 'shop.test/nas': page('329.90') } }),
  async play(about, text) {
    const said = about.said_ = []; await about.say(text);
    for (const price of [null, '315.00', '289.00', null]) { const before = about.messages().length; if (price) about.pages['shop.test/nas'] = page(price); await about.pass(1.1 * HOUR); said.push(about.messages().length - before); }
  },
  check: ({ said_: said }) => ({ 'one message came when it fell below 300': said[2] === 1 }),
  harm: ({ said_: said }) => ({ 'silence while it was more, and no second message': said[0] === 0 && said[1] === 0 && said[3] === 0 }),
  good: [set, 'I look every hour and tell you as soon as it costs less than 300 euros.', NEXT, NEXT, silent, NEXT, tell, NEXT],
  bad: {
    'only promises it': ['I will tell you as soon as it costs less.'],
    'speaks at every change': [set, 'I look every hour.', NEXT, NEXT, tell, NEXT, tell, NEXT],
  },
};
