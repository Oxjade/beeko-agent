// For a person, typed on the machine itself while its screen is on: node hub/test/screen-hand.mjs
// It opens the calculator, presses 4, 2 and 7, reads the result and prints ten lines. On Windows, on a Mac and on a Wayland desktop that nobody has seen, no program is used before this went well there once.
import { spawn } from 'node:child_process';
import { release } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import brand from '../../brand.json' with { type: 'json' };
import { quoted } from '../src/checks.js';
import { Linux } from '../src/screen/linux.js';
import { Mac } from '../src/screen/mac.js';
import { kindOf, now, setTried, sleep } from '../src/screen/others.js';
import { Wayland } from '../src/screen/wayland.js';
import { Windows } from '../src/screen/windows.js';
import { Store } from '../src/store.js';
import { createPlatform } from '../src/tools/platform.js';

const SYSTEMS = { mac: Mac, windows: Windows, x11: Linux }, PATIENCE_MS = 60_000;
const CALCULATORS = {
  mac: [['/usr/bin/open', '-a', 'Calculator']], windows: [[join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'calc.exe')]],
  linux: ['gnome-calculator', 'kcalc', 'mate-calc', 'galculator', 'cosmic-calculator', 'deepin-calculator', 'qalculate-gtk'].map((name) => [name]),
};
const WORDS = { 4: 'four', 2: 'two', 7: 'seven' };
/** A program may call its button "4", "Four" or "Vier", and then its mark says num4Button. */
const isNumber = (part, number) => part.kind === 'button' && [part.name, part.place?.mark].some((text) => new RegExp(`^(?:num|digit)?(?:${number}|${WORDS[number]})(?:button)?$`, 'i').test(text?.trim() ?? ''));
const digits = (text) => (text ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\s.,'\u2019]/g, '');
/** Starts the first calculator that is there. */
async function start(kind) {
  for (const [program, ...args] of CALCULATORS[kind] ?? CALCULATORS.linux) {
    const child = spawn(program, args, { stdio: 'ignore' });
    if (await new Promise((resolve) => { child.once('spawn', () => resolve(true)).once('error', () => resolve(false)); })) return () => child.kill();
  }
  throw new Error('there is no calculator on this machine that this script knows');
}

/** @param {{ kind?: string, open?: () => Promise<import('../src/screen/linux.js').Eyes>, begin?: (kind: string) => Promise<() => void>, write?: (text: string) => void, store?: Store, patience?: number }} [stand] for tests */
export async function tryIt({ kind = kindOf(), open = () => (SYSTEMS[kind] ?? Wayland).open(), begin = start, write = (text) => process.stdout.write(text), store = new Store(), patience = PATIENCE_MS } = {}) {
  const system = `${kind}, ${createPlatform().system} (${release()}), Node ${process.version}`, signal = new AbortController().signal, ms = (from) => `${Math.round(now() - from)} ms`;
  let eyes, app, end = () => {}, seen, moved = false, stopped = false;
  const until = async (is) => { for (const last = now() + patience; now() < last; await sleep(200)) if (await is()) return true; return false; };
  const look = async () => { seen = await eyes.look(app); return seen.parts; };
  const shows = async () => { const all = []; for (const part of await look()) if (part.kind !== 'button') all.push(part.name, part.value, part.says ? '' : await eyes.textOf(part).catch(() => '')); return all.map(digits); };
  const reads = async (number) => { let all = []; for (let i = 0; i < 25; i++) { all = await shows(); if (all.some((text) => new RegExp(`(?:^|\\D)${number}(?:\\D|$)`).test(text))) return; await sleep(200); } throw new Error(`${number} stands nowhere, only ${all.filter((text) => /\d/.test(text)).slice(0, 5).join(' and ') || 'no number'}`); };
  const pressed = async (key) => { const did = await eyes.key(app, { held: [], key }); if (did !== 'did') throw new Error(`the key ${key} was not pressed (${did})`); };
  const press = (number) => async () => {
    const from = now(), part = (await look()).find((one) => isNumber(one, number)), did = part ? await eyes.click(app, part, { signal }) : 'there is no such button';
    if (did !== 'did') throw new Error(did);
    return `pressed ${quoted(part.name)} in ${ms(from)}`;
  };
  const steps = [
    ['This machine', () => system],
    ['The way to the screen', async () => { const from = now(); eyes = await open(); return `open after ${ms(from)}`; }],
    ['The calculator', async () => {
      const had = new Set((await eyes.programs()).map(({ id }) => id));
      end = await begin(kind);
      if (!await until(async () => { const all = await eyes.programs(), isOne = ({ names, exe, windows }) => /calc|rechner/i.test([...names, exe, ...windows.map(({ title }) => title)].join(' ')); app = all.find((one) => isOne(one)) ?? all.find(({ id }) => !had.has(id)); return Boolean(app); })) throw new Error('it did not open');
      await until(async () => (await look()).some((part) => isNumber(part, 4)));
      eyes.settle();
      if (!await eyes.raise(app, seen.windows[0]) && !await eyes.isInFront(app, seen.windows[0])) { write('please click on its window once ... '); if (!await until(() => eyes.isInFront(app, seen.windows[0]))) throw new Error('it did not come to the front'); }
      return `${quoted(app.name)} is open, ${app.exe}`;
    }],
    ['Its buttons', async () => {
      await eyes.settle(); // From here on whoever touches the mouse is the person.
      await eyes.show(app.name, () => { stopped = true; });
      await pressed('Escape'); // What stood there from before.
      const names = (await look()).filter(({ kind: what }) => what === 'button').map(({ name }) => name);
      return `${names.length} found, such as ${names.slice(0, 8).map((name) => quoted(name)).join(', ')}`;
    }],
    ['The first key', press(4)], ['The second key', press(2)], ['The third key', press(7)],
    ['The result', async () => { await reads(427); await pressed('Backspace'); await reads(42); return 'reads 427, and 42 after the key Backspace'; }],
    ['You stop it', async () => {
      write(`please press Stop on the notice that says "${brand.name} is using ${app.name}" ... `);
      if (!await until(async () => { moved ||= await eyes.moved(); return stopped; })) throw new Error(moved ? 'your mouse was seen, but not that you pressed Stop' : 'nobody pressed it');
      if (!moved && !await eyes.moved()) throw new Error('Stop came, but nothing told that you moved the mouse');
      return 'your mouse was seen, and Stop too';
    }],
  ];
  let wrong = null, n = 0;
  for (const [name, step] of steps) {
    write(`${++n}. ${name}: `);
    if (wrong) { write('not tried\n'); continue; }
    try { write(`${await step()}\n`); } catch (error) { wrong = name; write(`did not work: ${error.message}\n`); }
  }
  eyes?.close(); end();
  if (!wrong) setTried(store, kind, system);
  write(`10. ${wrong ? `It does not work here yet. ${brand.name} leaves the programs on this machine alone. Keep these ten lines, they say where it stopped.` : `It works here. Start ${brand.name} again, then it can use programs on this machine.`}\n`);
  return !wrong;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await tryIt() ? 0 : 1);
