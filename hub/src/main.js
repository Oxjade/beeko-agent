// Beeko as a program: in a terminal it prints the code for a phone, and a new one with each Enter. As a service it only says how to get one. start.js does the work.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import brand from '../../brand.json' with { type: 'json' };
import { armFile } from './machines/joined.js';
import { codeText, commandFor, reachText } from './says.js';
import { homeFolder } from './store.js';

/** The end that a service does not try again after, because somebody has to change something first. See RestartPreventExitStatus in server/beeko.service. */
const FINAL = 78;
const terminal = Boolean(process.stdout.isTTY && process.stdin.isTTY);

let beeko, control;
/** What was said before everything was ready. */
let first = [];
// SIGHUP: the terminal window was closed. Without it, a command that Beeko started would live on.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { beeko?.stop(); process.exit(0); });

const say = (text) => (first ? first.push(text) : console.log(text));
const reach = () => reachText(beeko.way(), beeko.hub.parts.name);
async function showCode() {
  const { at, mode } = beeko.way();
  if (!at && (mode !== 'none' || process.env.BEEKO_CONTAINER)) return console.log(`\n${reach()}`);
  const { link } = beeko.newCode();
  control?.event({ type: 'code' });
  console.log(await codeText(link, beeko.way().mode, beeko.hub.parts.name));
  console.log('Press Enter for a new code, or Ctrl+C to stop.\n');
}

/** A problem at the start, in the words of a terminal. */
function giveUp({ code, message, cause, final }) {
  if (cause?.code === 'EADDRINUSE') console.error(`Port ${cause.port} is already in use. ${brand.name} may already be running. To use another port, set BEEKO_PORT.`);
  else console.error(final ? message : `Could not start: ${message}`);
  process.exit(final ? FINAL : 1);
}

if (process.getuid?.() === 0) {
  if (process.env.BEEKO_ALLOW_ROOT !== '1') {
    console.error(`${brand.name} does not run as root, because whatever it runs for you could then change everything on this server. Install it as a service with a user of its own: sudo sh server/install.sh`);
    process.exit(FINAL);
  }
  say(`${brand.name} runs as root, because BEEKO_ALLOW_ROOT is set. Whatever it runs for you can change everything on this server.`);
}
/** Tells systemd that everything is ready. */
const ready = (status) => { if (process.env.NOTIFY_SOCKET) execFile('systemd-notify', ['--ready', `--status=${status}`], { timeout: 5000 }, (error) => { if (error) console.error(`Could not tell systemd that ${brand.name} is ready: ${error.message}`); }); };
// This machine belongs to the Beeko on another one. Then nothing of a server is even loaded.
if (existsSync(armFile(homeFolder()))) {
  if (first.length) console.log(first.join('\n'));
  first = null;
  const { startArm } = await import('./machines/program.js');
  beeko = await startArm({ onEvent: ({ text }) => console.log(text), onOver: async () => { await beeko.stop(); process.exit(FINAL); } }).catch(giveUp);
  console.log(beeko.about());
  ready(beeko.about());
  await new Promise(() => {}); // Until a signal ends it.
}
const [{ openControl }, { startHub }] = await Promise.all([import('./control.js'), import('./start.js')]);
beeko = await startHub({ onEvent: (event) => { control?.event(event); if (event.type === 'notice' || event.type === 'log') say(event.text); } }).catch(giveUp);
control = await openControl(beeko, { problem: say });

/** After start.js has said its first lines, which it does in a turn of its own. */
setImmediate(() => {
  const lines = terminal && beeko.way().at ? first.filter((line) => line !== reach()) : first; // The code says the same.
  first = null;
  console.log(lines.join('\n'));
  if (terminal) {
    if (beeko.way().at) showCode();
    process.stdin.on('data', showCode);
  } else if (beeko.way().at) console.log(`To connect a phone: ${commandFor('pair')}`);
  ready(reach().split('\n')[0]);
});
