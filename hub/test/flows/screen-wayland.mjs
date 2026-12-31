// The same as the flow "screen", on the real desktop of GNOME with Wayland.
import { join } from 'node:path';
import { lend, phone, useScreen } from '../stand-in/screen-flow.js';
import { WaylandRoom } from '../stand-in/wayland.js';

export const about = 'screen on Wayland: a card, a program there, a password and buying are refused, the mouse and Stop on the phone end it';
const NAMES = ['WAYLAND_DISPLAY', 'DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'DBUS_SESSION_BUS_ADDRESS', 'AT_SPI_BUS_ADDRESS'];
const room = await WaylandRoom.open(), back = typeof room === 'string' ? null : lend(Object.fromEntries(NAMES.map((name) => [name, room.env[name]])));
export const options = { phone, hub: { screen: { still: 100, patience: 5000 } } };

export default async function screen(t) {
  if (!back) return t.notTried(room);
  try {
    const pretend = await room.program('Pretend', 'settings');
    await t.pair();
    await useScreen(t, { pretend, sees: false, aside: () => room.hand('go', 600, 700), move: () => room.hand('move', 30, -20), picture: () => process.env.SHOTS && room.picture(join(process.env.SHOTS, 'screen-wayland-pc.png')) });
    return await pretend.end();
  } finally { room.close(); back(); }
}
