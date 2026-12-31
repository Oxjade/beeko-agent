// The commands that differ between macOS, Windows and Linux. Everything that touches the real screen, battery,
// programs or internet goes through this object, so tests can put another one in its place (fakePlatform in helpers.js).
import { execFile, spawn } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { connect, isIP } from 'node:net';
import { cpus, freemem, homedir, version } from 'node:os';
import { basename, delimiter, extname, join } from 'node:path';
import { readHealth, readLittle, readService } from '../health.js';

/** @typedef {{ code: number|null, output: string, ended: 'done'|'timeout'|'stopped' }} CommandResult   output: stdout and stderr together, at most 200,000 characters */

/**
 * Every function gives null for what it cannot find out. None of them throws, except run when the program cannot start.
 * @typedef {{
 *   os: 'mac'|'windows'|'linux',
 *   system: string,                                                           // such as "Ubuntu 24.04.1 LTS"
 *   container: boolean,                                                       // Beeko runs in a container and sees only that
 *   hasScreen: () => boolean,                                                 // somebody sits in front of it: a PC. Without one it is a server
 *   health: (options: { url?: string, now?: number, quick?: boolean, ending?: AbortSignal }) => Promise<import('../health.js').Health>,
 *   service: (unit: string) => Promise<{ state: string, sub: string, once: boolean, twins: string[] }|null>,   // readService
 *   run: (command: string, options: { folder: string, signal: AbortSignal, seconds: number, started?: (pid: number) => void }) => Promise<CommandResult>,   // in the system's shell; kills the whole tree
 *   freeMemory: () => Promise<number|null>,                                   // bytes
 *   battery: () => Promise<{ percent: number, charging: boolean }|null>,
 *   busiest: () => Promise<{ name: string, cpu: number, memory: number|null }[]|null>,   // at most 5; cpu in percent of all processors, memory in bytes
 *   router: () => Promise<string|null>,                                       // its address
 *   ping: (host: string, times: number, signal: AbortSignal) => Promise<number[]>,       // milliseconds of those that came back
 *   connectTime: (host: string, port: number, signal: AbortSignal) => Promise<number|null>,   // milliseconds
 *   lookupTime: (name: string, signal: AbortSignal) => Promise<number|null>,  // milliseconds, null when the name was not found
 *   download: (signal: AbortSignal) => Promise<number|null>,                  // Mbit/s, measured for at most 8 seconds
 *   wifi: () => Promise<number|null>,                                         // signal in percent
 *   findApp: (name: string) => Promise<{ name: string, target: string }|null>,
 *   open: (target: string, kind: 'app'|'path'|'address') => Promise<boolean>,
 *   canScreenshot: () => boolean,                                             // the same answer until the hub restarts
 *   screenshot: (file: string, options: { small: boolean, signal: AbortSignal }) => Promise<boolean>,   // small: shrunk for the model
 *   documentText: (path: string, signal?: AbortSignal) => Promise<string|null>   // PDF or Word; null when no program here can read it
 * }} Platform
 */

// ---- The commands, as data. Nothing the model wrote is ever part of one: it goes in as a whole argument or in the environment ----

/** Holds no double quotes, because those change on the way to PowerShell. */
const powershell = (script) => ['powershell', '-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`];
const number = (text) => parseFloat(text.replace(',', '.'));
const row = (cpu, memory, name) => ({ name: name.trim(), cpu: number(cpu) / cpus().length, memory });
/** "1.2g" in the list of top. Without a letter it is KB. */
const kilobytes = (text) => number(text) * ({ m: 1024, g: 1024 ** 2, t: 1024 ** 3 }[text.at(-1).toLowerCase()] ?? 1);

/** For each question a command, and how to read its answer. */
export const COMMANDS = {
  mac: {
    freeMemory: [['vm_stat'], (text) => {
      const size = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
      return size * [...text.matchAll(/^Pages (?:free|inactive|speculative|purgeable): +(\d+)/gm)].reduce((sum, [, pages]) => sum + Number(pages), 0) || null;
    }],
    battery: [['pmset', '-g', 'batt'], (text) => { const found = /(\d+)%/.exec(text); return found && { percent: Number(found[1]), charging: /AC Power/.test(text) }; }],
    busiest: [['ps', '-Aceo', 'pcpu,rss,comm', '-r'], (text) => [...text.matchAll(/^ *([\d.,]+) +(\d+) +(.+)$/gm)].slice(0, 5).map(([, cpu, memory, name]) => row(cpu, memory * 1024, name))],
    router: [['route', '-n', 'get', 'default'], (text) => /gateway: *(\S+)/.exec(text)?.[1]],
  },
  linux: {
    freeMemory: [['cat', '/proc/meminfo'], (text) => Number(/^MemAvailable: +(\d+)/m.exec(text)?.[1]) * 1024 || null],
    battery: [['sh', '-c', 'cd /sys/class/power_supply && for one in BAT* CMB*; do cat "$one/capacity" "$one/status" && break; done'], (text) => {
      const found = /^(\d+)\n(.+)/.exec(text);
      return found && { percent: Number(found[1]), charging: found[2] !== 'Discharging' };
    }],
    // Twice, one second apart: the first list gives the average since each program started.
    busiest: [['top', '-b', '-n', '2', '-d', '1', '-w', '200'], (text) => {
      const [head, ...lines] = text.slice(text.lastIndexOf('PID USER')).trim().split('\n').map((line) => line.trim().split(/ +/));
      const [memory, cpu] = [head.indexOf('RES'), head.indexOf('%CPU')];
      return cpu < 0 ? null : lines.filter((line) => line.length >= head.length && line.at(-1) !== 'top').slice(0, 5).map((line) => row(line[cpu], kilobytes(line[memory]) * 1024, line.slice(head.length - 1).join(' ')));
    }],
    router: [['ip', 'route', 'show', 'default'], (text) => /^default via (\S+)/m.exec(text)?.[1]],
    wifi: [['cat', '/proc/net/wireless'], (text) => { const found = /: +\d+ +(\d+)/.exec(text); return found && Math.min(100, Math.round((found[1] / 70) * 100)); }],
  },
  windows: {
    battery: [powershell("Get-CimInstance Win32_Battery | Select-Object -First 1 | ForEach-Object { '{0} {1}' -f $_.EstimatedChargeRemaining, $_.BatteryStatus }"),
      (text) => { const found = /^(\d+) (\d+)/.exec(text.trim()); return found && { percent: Number(found[1]), charging: !['1', '4', '5'].includes(found[2]) }; }],
    busiest: [powershell("Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' } | Sort-Object PercentProcessorTime -Descending | Select-Object -First 5 | ForEach-Object { '{0} {1} {2}' -f $_.PercentProcessorTime, $_.WorkingSetPrivate, $_.Name }"),
      (text) => [...text.matchAll(/^(\d+) (\d+) (.+?)(?:#\d+)?\r?$/gm)].map(([, cpu, memory, name]) => row(cpu, Number(memory), name))],
    router: [powershell("(Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1).NextHop"), (text) => text.trim()],
    wifi: [['netsh', 'wlan', 'show', 'interfaces'], (text) => { const found = /(\d+) ?%/.exec(text); return found && Number(found[1]); }],
  },
};

/** The fixed text that runs a command in PowerShell. The command itself is in the environment, so no quoting on the way can change what the person allowed. */
export const RUN_WINDOWS = ['powershell', '-NoProfile', '-NonInteractive', '-Command',
  "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; & ([scriptblock]::Create($env:BEEKO_COMMAND)); $ok=$?; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }; if (-not $ok) { exit 1 }"];

const START = powershell('Start-Process -FilePath $env:BEEKO_TARGET -ErrorAction Stop');
/** What opens something. target is always a full path, an address, or what findApp gave. */
export const openCommand = (os, target, kind) => (os === 'mac' ? ['open', target] : os === 'windows' ? START
  : kind === 'app' ? ['gtk-launch', basename(target, '.desktop')] : ['xdg-open', target]);

const SHRINK = 1280;
/** The commands for a picture of the screen, in order. On Linux one of them is enough. */
export const screenshotCommands = (os, file, small) => (os === 'mac' ? [['screencapture', '-x', '-t', 'jpg', file], ...(small ? [['sips', '-Z', String(SHRINK), file]] : [])]
  : os === 'windows' ? [powershell([
    // Without the first line a scaled screen is cut off. [char]34 is a double quote.
    "Add-Type -Name Dpi -Namespace Beeko -MemberDefinition ('[DllImport(' + [char]34 + 'user32.dll' + [char]34 + ')] public static extern bool SetProcessDPIAware();'); [void][Beeko.Dpi]::SetProcessDPIAware()",
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    '$area = [Windows.Forms.SystemInformation]::VirtualScreen',
    '$picture = New-Object Drawing.Bitmap $area.Width, $area.Height',
    '[Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)',
    `$part = ${small ? `${SHRINK} / [Math]::Max($area.Width, $area.Height)` : '1'}`,
    'if ($part -lt 1) { $picture = New-Object Drawing.Bitmap $picture, ([int]($area.Width * $part)), ([int]($area.Height * $part)) }',
    '$picture.Save($env:BEEKO_TARGET, [Drawing.Imaging.ImageFormat]::Jpeg)',
  ].join('; '))]
    : [['grim', '-t', 'jpeg', file], ['gnome-screenshot', '-f', file], ['spectacle', '-b', '-n', '-o', file], ['scrot', file]]);

const PASS = {
  windows: 'Path SystemRoot ComSpec PATHEXT TEMP TMP USERPROFILE APPDATA LOCALAPPDATA ProgramFiles USERNAME',
  other: 'PATH HOME USER LANG LC_ALL TERM TMPDIR SHELL DISPLAY WAYLAND_DISPLAY XDG_RUNTIME_DIR DBUS_SESSION_BUS_ADDRESS',
};
/** The environment of a command: a short list, because the hub's own may hold secrets. */
const environment = (os) => Object.fromEntries((PASS[os] ?? PASS.other).split(' ').filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));

// ---- Running programs ----

const HEAD = 150_000;
const TAIL = 50_000;

/** What a program printed, or null when it is not there. Always in English numbers and words where the system allows it. */
const output = ([program, ...args], { seconds = 5, signal, env } = {}) => new Promise((resolve) => {
  execFile(program, args, { timeout: seconds * 1000, signal, windowsHide: true, maxBuffer: 2_000_000, env: { ...process.env, LC_ALL: 'C', ...env } },
    (error, stdout) => resolve(error && !stdout && ['ENOENT', 'EACCES'].includes(error.code) ? null : stdout));
});
/** Starts something that may stay open. True when it began well: it ended without an error, or still runs after 3 seconds. */
const start = ([program, ...args], env) => new Promise((resolve) => {
  const child = spawn(program, args, { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true, env: { ...process.env, ...env } });
  child.on('error', () => resolve(false));
  child.on('exit', (code) => resolve(code === 0));
  child.unref();
  setTimeout(() => resolve(true), 3000);
});

function run(os, command, { folder, signal, seconds, started }) {
  const windows = os === 'windows';
  const [program, ...args] = windows ? RUN_WINDOWS : ['/bin/sh', '-c', command];
  const env = { ...environment(os), ...(windows && { BEEKO_COMMAND: command }) };
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve({ code: null, output: '', ended: 'stopped' });
    const child = spawn(program, args, { cwd: folder, env, stdio: ['ignore', 'pipe', 'pipe'], detached: !windows, windowsHide: true });
    if (child.pid) started?.(child.pid);
    let [ended, head, tail, length] = ['done', '', '', 0];
    const add = (text) => {
      length += text.length;
      const room = HEAD - head.length;
      head += text.slice(0, room);
      tail = (tail + text.slice(room)).slice(-TAIL);
    };
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', add);
    const group = (name) => { try { process.kill(-child.pid, name); } catch {} }; // Already gone.
    /** The hub itself ends, so no timer will run any more: half a second to end well, then by force. */
    const last = () => { group('SIGTERM'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); group('SIGKILL'); };
    if (!windows) process.on('exit', last);
    /** Ends the program and everything it started. */
    const kill = (reason) => {
      if (ended !== 'done') return;
      ended = reason;
      if (windows) return void output(['taskkill', '/PID', String(child.pid), '/T', '/F']);
      group('SIGTERM');
      setTimeout(() => { group('SIGKILL'); process.off('exit', last); }, 2000);
    };
    const stop = () => kill(signal.reason?.name === 'TimeoutError' ? 'timeout' : 'stopped');
    const timer = setTimeout(() => kill('timeout'), seconds * 1000);
    signal.addEventListener('abort', stop, { once: true });
    let late;
    const finish = (code) => {
      clearTimeout(timer);
      clearTimeout(late);
      signal.removeEventListener('abort', stop);
      if (ended === 'done') process.off('exit', last);
      child.stdout.destroy();
      child.stderr.destroy();
      const missing = length - head.length - tail.length;
      resolve({ code, output: missing ? `${head}\n[... ${missing} characters left out ...]\n${tail}` : head + tail, ended });
    };
    child.on('error', (error) => { clearTimeout(timer); process.off('exit', last); reject(error); });
    child.on('close', finish);
    child.on('exit', (code) => { late = setTimeout(finish, 1000, code); }); // Something it started can keep the output open for ever.
  });
}

// ---- The internet ----

const connectTime = (host, port, signal) => new Promise((resolve) => {
  const began = performance.now();
  const socket = connect({ host, port, signal, timeout: 3000 });
  const end = (value) => { socket.destroy(); resolve(value); };
  socket.on('connect', () => end(performance.now() - began)).on('timeout', () => end(null)).on('error', () => end(null));
});
async function lookupTime(name, signal) {
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  const began = performance.now();
  try { await resolver.resolve4(name); return performance.now() - began; } catch { return null; } finally { signal.removeEventListener('abort', cancel); }
}
/** The first half second does not count, because every connection starts slowly. */
async function download(signal, address = 'https://speed.cloudflare.com/__down?bytes=10000000') {
  let [early, late] = [0, 0];
  const began = performance.now();
  try {
    const response = await fetch(address, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
    if (!response.ok) return null;
    for await (const { length } of response.body) if (performance.now() - began < 500) early += length; else late += length;
  } catch { if (signal.aborted || !(early + late)) return null; } // After 8 seconds there is enough to go by.
  const took = performance.now() - began;
  const [bytes, ms] = took > 1000 ? [late, took - 500] : [early + late, took];
  return (bytes * 8) / ms / 1000;
}

// ---- Apps ----

const APP_FOLDERS = {
  mac: (home) => ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', join(home, 'Applications')],
  linux: (home) => ['/usr/share/applications', '/usr/local/share/applications', join(home, '.local/share/applications'), '/var/lib/flatpak/exports/share/applications',
    join(home, '.local/share/flatpak/exports/share/applications'), '/var/lib/snapd/desktop/applications'],
};
const START_APPS = powershell("Get-StartApps | ForEach-Object { '{0}|{1}' -f $_.Name, $_.AppID }");

async function apps(os, home) {
  if (os === 'windows') return ((await output(START_APPS, { seconds: 8 })) ?? '').split(/\r?\n/).map((line) => line.split('|')).filter(([, id]) => id).map(([name, id]) => ({ name, target: `shell:AppsFolder\\${id}` }));
  const [folders, type] = [APP_FOLDERS[os](home), os === 'mac' ? '.app' : '.desktop'];
  const found = [];
  for (const folder of folders) {
    for (const file of await readdir(folder).catch(() => [])) {
      if (extname(file) !== type || file.startsWith('-') || file.startsWith('.')) continue;
      const target = join(folder, file);
      if (os === 'mac') { found.push({ name: basename(file, type), target }); continue; }
      const text = await readFile(target, 'utf8').catch(() => '');
      const name = /^Name=(.+)$/m.exec(text)?.[1].trim();
      if (name && !/^(NoDisplay|Hidden)=true/m.test(text)) found.push({ name, target });
    }
  }
  return found;
}
/** The app of that name, or else the shortest name that holds every word. "chrome" finds Google Chrome. */
export function pickApp(list, wanted) {
  const words = wanted.toLowerCase().replace(/\.(app|exe|desktop)$/, '').trim();
  const holds = list.filter(({ name }) => words && words.split(/\s+/).every((word) => name.toLowerCase().split(/[\s\-_.]+/).includes(word)));
  return list.find(({ name }) => name.toLowerCase() === words) ?? holds.sort((a, b) => a.name.length - b.name.length)[0] ?? null;
}

/** What the person calls the thing Beeko runs on. @param {Platform} platform */
export const machineOf = (platform) => (platform.hasScreen() ? 'PC' : 'server');
function systemName(os) {
  if (os !== 'linux') return os === 'mac' ? 'macOS' : version();
  try { return /^PRETTY_NAME=["']?([^"'\n]{1,80})/m.exec(readFileSync('/etc/os-release', 'utf8'))?.[1].trim() ?? 'Linux'; } catch { return 'Linux'; }
}

/** The real machine. @param {string} [system] @param {string} [home] @returns {Platform} */
export function createPlatform(system = process.platform, home = homedir()) {
  const os = system === 'darwin' ? 'mac' : system === 'win32' ? 'windows' : 'linux';
  const ask = (name) => async () => {
    const [command, read] = COMMANDS[os][name] ?? [];
    const text = command && await output(command, { seconds: 8 });
    return (text && read(text)) || null;
  };
  const has = (program) => (process.env.PATH ?? '').split(delimiter).some((folder) => existsSync(join(folder, program)));
  const cameras = screenshotCommands(os, '', false).filter(([program]) => os !== 'linux' || has(program));
  const screen = os !== 'linux' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const container = os === 'linux' && (process.env.BEEKO_CONTAINER === '1' || ['/.dockerenv', '/run/.containerenv'].some((path) => existsSync(path)));
  const freeMemory = os === 'windows' ? async () => freemem() : ask('freeMemory');
  return {
    os, container, system: systemName(os), hasScreen: () => screen, service: (unit) => readService(unit),
    health: (options) => (os === 'linux' ? readHealth({ ...options, container }) : readLittle({ home, freeMemory, windows: os === 'windows' })),
    connectTime, lookupTime, download, battery: ask('battery'), busiest: ask('busiest'), router: ask('router'), wifi: ask('wifi'),
    freeMemory,
    run: (command, options) => run(os, command, options),
    async ping(host, times, signal) {
      if (!isIP(host)) return [];
      const text = await output(['ping', os === 'windows' ? '-n' : '-c', String(times), host], { seconds: 8, signal });
      return readPing(text ?? '');
    },
    findApp: async (name) => pickApp(await apps(os, home), name),
    open: (target, kind) => start(openCommand(os, target, kind), { BEEKO_TARGET: target }),
    canScreenshot: () => screen && cameras.length > 0,
    async screenshot(file, { small, signal }) {
      const made = async () => Boolean((await stat(file).catch(() => null))?.size);
      for (const command of screenshotCommands(os, file, small)) {
        if (os === 'linux' && await made()) break;
        await output(command, { seconds: 10, signal, env: { BEEKO_TARGET: file } });
      }
      return made();
    },
    async documentText(path, signal) {
      if (/\.pdf$/i.test(path)) return output(['pdftotext', '-enc', 'UTF-8', '-layout', path, '-'], { seconds: 25, signal });
      return os === 'mac' ? output(['textutil', '-convert', 'txt', '-stdout', path], { seconds: 25, signal }) : null;
    },
  };
}
/** Only the numbers right before "ms", because the words are in the system's language. The sums at the end have a space or a slash before them. */
export const readPing = (text) => [...text.matchAll(/[=<](\d+(?:[.,]\d+)?) ?ms/g)].map(([, time]) => number(time));
