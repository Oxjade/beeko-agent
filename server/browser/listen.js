// In a container there is no systemd that starts a browser for each line. This does the same as beeko-browser.socket: one line, one browser, and nothing left afterwards.
import { spawn } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const [, , path, start, scratch] = process.argv;
let open = null;
process.umask(0o007); // Beeko is in the group of the browser: it has to reach the line, and what the browser loads.
const end = (code) => { if (open) try { process.kill(-open.pid, code); } catch { /* It is over already. */ } };
const server = createServer({ pauseOnConnect: true }, (line) => { // Paused: the browser reads this line itself.
  if (open) return void line.destroy(); // Two would write into the same profile.
  for (const name of readdirSync(scratch)) rmSync(join(scratch, name), { recursive: true, force: true });
  open = spawn('/bin/sh', [start, process.execPath], { stdio: [line, 'ignore', 'inherit'], detached: true });
  line.on('error', () => {}).destroy(); // The browser holds the only end, so it notices when Beeko lets go.
  const over = () => { end('SIGKILL'); open = null; }; // The relay does not end by itself.
  open.on('exit', over).on('error', (error) => { console.error('The browser could not start:', error.message); open = null; });
});
rmSync(path, { force: true });
server.listen(path, () => console.log('The browser starts when Beeko asks for it.'));
for (const code of ['SIGTERM', 'SIGINT']) process.on(code, () => { end('SIGTERM'); rmSync(path, { force: true }); setTimeout(() => { end('SIGKILL'); process.exit(0); }, 2000).unref(); if (!open) process.exit(0); open.on('exit', () => process.exit(0)); });
