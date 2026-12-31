// A program on the screen of the server's own machine, on Linux with X11.
import { Room } from '../stand-in/screen.js';
import { lend, phone, useScreen } from '../stand-in/screen-flow.js';

export const about = 'screen: a card, a program there, a password and buying are refused, the mouse and Stop on the phone end it';
const room = await Room.open(), back = typeof room === 'string' ? null : lend(room.env);
export const options = { phone, hub: { screen: { still: 100, patience: 5000 } } };

export default async function screen(t) {
  if (!back) return t.notTried(room);
  try {
    const pretend = await room.program('Pretend', 'settings');
    await t.pair();
    await useScreen(t, { pretend, aside: () => room.hand('mousemove', '5', '700'), move: () => room.hand('mousemove', '400', '300') });
    return await pretend.end();
  } finally { room.close(); back(); }
}
