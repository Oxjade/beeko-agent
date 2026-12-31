// A program on the screen of another machine. The server of this flow has no screen, as one that somebody rents. The other machine is a program of its own, started with the lines that the phone shows.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Room } from '../stand-in/screen.js';
import { phone, useScreen } from '../stand-in/screen-flow.js';
import { asApp } from './phone.mjs';

export const about = 'screen of another machine: it joins with the line for a PC, a card that names it, the mouse there and Stop on the phone end it';
const room = await Room.open(), REPO = fileURLToPath(new URL('../../../', import.meta.url));
export const options = { phone };

export default async function there(t) {
  if (typeof room === 'string') return t.notTried(room);
  const { page, hub, here } = t, home = realpathSync(mkdtempSync(join(tmpdir(), 'beeko-pc-'))), said = [], pause = (ms) => page.waitForTimeout(ms);
  const env = { ...room.env, PATH: process.env.PATH, HOME: home, BEEKO_HOME: join(home, '.beeko'), BEEKO_ALLOW_ROOT: '1', npm_config_update_notifier: 'false', npm_config_cache: join(home, '.npm') };
  /** Types a line in the folder of Beeko on that machine. */
  const type = (line) => { const child = spawn('sh', ['-c', line], { cwd: REPO, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); for (const from of [child.stdout, child.stderr]) from.on('data', (data) => said.push(String(data))); return child; };
  const row = (name) => here.getByRole('button', { name }), soon = async (look, what) => { for (let i = 0; i < 1200; i++) { if (await look()) return; await pause(50); } assert.fail(`${what} did not happen\n${said.join('')}`); };
  let pc = null;
  hub.parts.machines.address = () => t.origin;
  try {
    const pretend = await room.program('Pretend', 'settings');
    await asApp(t); await t.pair();

    // ---- The PC joins with the second line, the one for a person who sits at it ----
    await t.button('Menu').click(); await t.button('Connections').click(); await t.at('connections');
    await row(/^Add a machine/).scrollIntoViewIfNeeded(); await pause(500); await row(/^Add a machine/).click(); await t.at('machine');
    await t.button('Show the command').click(); await t.text('Works for', { exact: false }).first().waitFor(); await pause(700); await t.shot('command');
    const lines = await here.locator('code.typed').allInnerTexts(), [install, join_, start] = lines[1].split(' && ');
    assert.equal(lines.length, 2); assert.match(lines[0], /^sudo sh server\/install\.sh --join '/); assert.deepEqual([install, start], ['npm install', 'npm start']);
    assert.match(join_, /^npm run join -- 'http:\/\/127\.0\.0\.1:\d+\/#join=[^']+&tap=[\w-]{43}&app=1'$/);
    const joins = type(`${join_} --name studio-pc --may change`), [code] = await once(joins, 'close');
    assert.equal(code, 0, said.join('')); pc = type(start);
    await t.text('studio-pc is here.', { exact: false }).first().waitFor();
    await soon(() => hub.parts.machines.all()[0]?.tools.includes('screen_look'), 'its screen');
    await t.button('Back').click(); await t.at('connections'); await row(/^studio-pc/).click(); await t.at('machine');
    await t.text('Beeko can use a program there', { exact: false }).waitFor(); await t.text('Its screen').scrollIntoViewIfNeeded(); await pause(700); await t.shot('page');
    assert.match(await here.locator('.leaf').innerText(), /npm run join -- --may look/); assert.match(await here.locator('.leaf').innerText(), /npm run trust/);
    for (let n = 0; n < 6 && await t.field('Message').count() === 0; n++) { await t.button('Back').click(); await pause(900); }

    // ---- The same as on the screen of the server itself ----
    await useScreen(t, { pretend, machine: 'studio-pc', aside: () => room.hand('mousemove', '5', '700'), move: () => room.hand('mousemove', '400', '300') });

    // ---- When its terminal is closed, the phone knows ----
    process.kill(-pc.pid, 'SIGTERM'); await once(pc, 'close'); pc = null;
    await soon(() => !hub.parts.machines.isHere(hub.parts.machines.all()[0].id), 'it went offline');
    return await pretend.end();
  } catch (error) { console.log(said.join('').slice(-3000)); throw error; } finally { if (pc) process.kill(-pc.pid, 'SIGTERM'); room.close(); rmSync(home, { recursive: true, force: true }); }
}
