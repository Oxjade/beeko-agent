// Another machine, as a person sets it up: beeko join with the line from the phone, then the program itself. It has a home folder and a data folder of its own.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const program = (name) => fileURLToPath(new URL(`../src/${name}.js`, import.meta.url)), PATH = process.env.PATH;
const AT_HOME = new URL('./stand-in/at-home.mjs', import.meta.url).href;

/** @param {string} line   what the phone showed @param {{ name?: string, measured?: any[] }} [more] measured: it stands at home, and this is what it wrote down about the line there */
export async function second(line, { name = 'pi', measured } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'beeko-pi-'))), env = { PATH, LANG: 'C.UTF-8', HOME: home, BEEKO_HOME: join(home, '.beeko'), BEEKO_ALLOW_ROOT: '1' }, said = [];
  mkdirSync(join(home, 'Documents'));
  writeFileSync(join(home, 'Documents', 'plan.txt'), 'Tomatoes in the first bed.\n');
  const start = (what, args) => { const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ...(measured ? ['--import', AT_HOME] : []), program(what), ...args], { cwd: home, env, stdio: ['ignore', 'pipe', 'pipe'] }), heard = []; for (const from of [child.stdout, child.stderr]) createInterface({ input: from }).on('line', (text) => { heard.push(text); said.push(text); }); return { child, heard }; };
  /** Types a command there, and gives what it says. */
  const beeko = async (...args) => { const { child, heard } = start('cli', args); const [code] = await once(child, 'close'); assert.equal(code, 0, heard.join('\n')); return heard.join('\n'); };
  const joined = await beeko('join', line, '--name', name, '--may', 'change');
  if (measured) writeFileSync(join(home, '.beeko', 'line.jsonl'), measured.map((row) => `${JSON.stringify(row)}\n`).join(''));
  const one = {
    home, said, joined, beeko, at: (...path) => join(home, ...path), child: start('main', []).child,
    /** The plug is pulled. */
    async off() { if (one.child.exitCode === null && one.child.signalCode === null) { const gone = once(one.child, 'exit'); one.child.kill('SIGKILL'); await gone; } },
    on() { one.child = start('main', []).child; },
    async close() { if (one.child.exitCode === null && one.child.signalCode === null) { const gone = once(one.child, 'exit'); one.child.kill(); await gone; } rmSync(home, { recursive: true, force: true }); },
  };
  return one;
}
