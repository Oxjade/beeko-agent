// How this server is doing: disks, memory, load, services, containers, updates, a pending restart and certificates. It only looks, so it needs no yes and no root.
import { execFile } from 'node:child_process';
import { access, readdir, readFile, stat, statfs } from 'node:fs/promises';
import { cpus, loadavg, totalmem, uptime } from 'node:os';
import { connect } from 'node:tls';
import { listed } from './checks.js';
import { within } from './commands.js';

/**
 * Null: this machine has no such thing, or it could not be read.
 * @typedef {{
 *   container: boolean, boot: string, up: number,      // boot: another one after each start of the machine. up: seconds
 *   disks: { place: string, free: number, size: number, files: number|null }[],   // bytes. place: empty for the disk with the home folder. files: free inodes in percent
 *   memory: { free: number, size: number, swapFree: number, swapSize: number, killed: number|null }|null,   // killed: programs the system ended for lack of memory since the start
 *   load: number|null, busy: number|null,              // in percent of all processors: the last 15 minutes, and the last one
 *   services: { systemd: boolean, failed: { unit: string, since: number|null, why: string, again?: number }[] }|null,   // again: it did not stay down, but was started again so many times
 *   containers: { program: 'docker'|'podman', allowed: boolean, list: { name: string, state: string, healthy: boolean|null, restarts: number, code: number|null }[]|null }|null,   // list null: it does not answer
 *   updates: { waiting: number|null, security: number|null, lists: number|null }|null,   // waiting null: still counting. lists: when the system last fetched its lists of packages
 *   installing: boolean,                               // beeko-update.service is at work
 *   restart: string|null,                              // why a restart is pending
 *   certificates: { name: string, ends: number|null, life: number|null, why?: string }[]   // why: it could not be read
 * }} Health */

/** One thing that is not right. id stays the same as long as it lasts. was: for the time after it, such as "had failed".
 *  loops: it runs for a moment between two failures. @typedef {{ id: string, level: 'bad'|'soon', text: string, name: string, was: string, since?: number, loops?: boolean }} Problem */

const MINUTE_MS = 60_000, HOUR_MS = 60 * MINUTE_MS, DAY_MS = 24 * HOUR_MS;
const GB = 1024 ** 3;
const MOST_UNITS = 20, MOST_CONTAINERS = 200, MOST_NAMES = 20;
/** Every part has to be there by then. What is not counts as not known. */
const PART_MS = 12_000;

// ---- The only things that touch the system ----

/** Each function gives null for what is not there or not allowed. None of them throws. Tests put another one in its place. */
export const realLook = {
  /** Runs a program with fixed words, without a shell. Null when it is not installed. code null: it took too long. */
  run: (program, args, seconds = 5, signal) => new Promise((resolve) => {
    execFile(program, args, { timeout: seconds * 1000, signal, maxBuffer: 4_000_000, env: { ...process.env, LC_ALL: 'C' } }, (error, out, problem) => {
      resolve(['ENOENT', 'EACCES', 'ENOTDIR'].includes(error?.code) ? null : { code: error ? (Number.isInteger(error.code) ? error.code : null) : 0, out, problem });
    });
  }),
  file: (path) => readFile(path, 'utf8').catch(() => null),
  names: (folder) => readdir(folder).catch(() => null),
  there: (path) => access(path).then(() => true, () => false),
  changed: (path) => stat(path).then((info) => info.mtimeMs, () => null),
  space: (path) => statfs(path).then(({ bavail, bsize, blocks, files, ffree }) => ({ free: bavail * bsize, size: blocks * bsize, files: files ? (ffree / files) * 100 : null }), () => null),
  processors: () => cpus().length,
  /** Seconds on the clock that systemd uses for its times. */
  clock: () => Number(process.hrtime.bigint()) / 1e9,
  /** The certificate that is shown there under this name. It is only read and never trusted, and nothing is sent. */
  certificate: ({ host, port, name }) => new Promise((resolve) => {
    const socket = connect({ host, port, servername: name, rejectUnauthorized: false, timeout: 3000 });
    const end = (value) => { socket.destroy(); resolve(value); };
    socket.on('secureConnect', () => {
      const shown = socket.getPeerX509Certificate();
      const [from, to] = [shown?.validFrom, shown?.validTo].map((text) => Date.parse(text));
      end(shown && to ? { ends: to, life: to - from, fits: Boolean(shown.checkHost(name)) } : null);
    }).on('timeout', () => end(null)).on('error', () => end(null));
    setTimeout(end, 3000, null).unref(); // One that opens and then says nothing.
  }),
};

// ---- Reading, one part after the other ----

/** Names of units, containers and packages come from others: one short line, without signs that cannot be seen. */
const tidy = (text) => String(text).replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, 80);
const figure = (text, name) => { const found = new RegExp(`^${name}:?\\s+(\\d+)`, 'm').exec(text ?? ''); return found && Number(found[1]); };

/** Kinds of file systems on a disk of this machine. A list of the good ones: asking a dead network disk for its space blocks for ever. */
const DISK = /^(ext[234]|xfs|btrfs|zfs|f2fs|jfs|reiserfs|bcachefs|nilfs2|ufs|vfat|exfat|msdos|ntfs3?|fuseblk|hfsplus|apfs)$/;
const NOT_A_DISK = /^\/(proc|sys|dev|etc|run(?!\/media))(\/|$)/; // A container gets single files under /etc from the disk of its server.
/** One place for each disk, the shortest. Under systemd the same disk stands there many times. */
export function placesIn(mountinfo) {
  const found = new Map();
  for (const line of mountinfo.split('\n')) {
    const [left, right] = line.split(' - ');
    if (!right) continue;
    const place = left.split(' ')[4].replace(/\\(\d{3})/g, (sign, number) => String.fromCharCode(parseInt(number, 8)));
    const [type, source, how = ''] = right.split(' ');
    // One that can only be read cannot fill up.
    if (place !== '/' && (!DISK.test(type) || NOT_A_DISK.test(place) || how.split(',')[0] === 'ro')) continue;
    const disk = place === '/' || type !== 'zfs' ? source : source.split('/')[0];
    if (!found.has(disk) || place.length < found.get(disk).length) found.set(disk, place);
  }
  return [...found.values()].sort((a, b) => (a < b ? -1 : 1));
}
async function disksOf(look, kept, container) {
  const disks = await Promise.all(placesIn(await look.file('/proc/self/mountinfo') ?? '').map(async (place) => {
    // A broken disk may never answer. It is not asked again before it has.
    if (!kept.asked.has(place)) kept.asked.set(place, look.space(place).finally(() => kept.asked.delete(place)));
    const space = await within(3000, kept.asked.get(place));
    return space?.size ? { place, ...space } : null;
  }));
  // In a container the disk of the server stands there once more under each volume.
  return disks.filter((disk, index) => disk && !(container && disks.slice(0, index).some((other) => other && other.size === disk.size && other.free === disk.free)));
}

async function memoryOf(look) {
  const [text, counters] = await Promise.all([look.file('/proc/meminfo'), look.file('/proc/vmstat')]);
  const [free, size, swapFree, swapSize] = ['MemAvailable', 'MemTotal', 'SwapFree', 'SwapTotal'].map((name) => (figure(text, name) ?? 0) * 1024);
  return size ? { free, size, swapFree, swapSize, killed: figure(counters, 'oom_kill') } : null;
}
async function loadOf(look) {
  const [last, , quarter] = (await look.file('/proc/loadavg') ?? '').split(' ').map((number) => Math.round((parseFloat(number) / look.processors()) * 100));
  return { busy: Number.isFinite(last) ? last : null, load: Number.isFinite(quarter) ? quarter : null };
}

const WHY = {
  'exit-code': 'ended with an error', 'oom-kill': 'ran out of memory', signal: 'was ended by a signal', 'core-dump': 'crashed', timeout: 'took too long', watchdog: 'stopped answering', 'start-limit-hit': 'failed too often',
};
/** The lines NAME=value of systemctl show, for each unit. */
const shown = (text) => text.split(/\n\s*\n/).map((block) => Object.fromEntries(block.split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()])));
/** @returns {Promise<Health['services']>} */
async function servicesOf(look, now) {
  if (!await look.there('/run/systemd/system')) return { systemd: false, failed: [] };
  // One that systemd starts again each time never counts as failed there, however often it ends.
  const list = await look.run('systemctl', ['list-units', '--state=failed,auto-restart', '--plain', '--no-legend', '--no-pager'], 5);
  if (!list || list.code !== 0) return null;
  const units = list.out.split('\n').map((line) => line.replace(/^\W? /, '').trim().split(/\s+/)[0]).filter((unit) => /^[\w@.:\\-]+$/.test(unit)).slice(0, MOST_UNITS);
  if (!units.length) return { systemd: true, failed: [] };
  const more = await look.run('systemctl', ['show', '-p', 'Id,ActiveState,Result,NRestarts,StateChangeTimestampMonotonic', '--', ...units], 5);
  const known = new Map(shown(more?.out ?? '').map((unit) => [unit.Id, unit])), clock = look.clock();
  return { systemd: true, failed: units.flatMap((unit) => {
    const { ActiveState = 'failed', Result, NRestarts, StateChangeTimestampMonotonic: at } = known.get(unit) ?? {}, why = WHY[Result] ?? 'could not start';
    if (ActiveState === 'failed') return [{ unit: tidy(unit), since: at > 0 ? Math.round(now - (clock - at / 1e6) * 1000) : null, why }];
    return Result !== 'success' && NRestarts >= 3 ? [{ unit: tidy(unit), since: null, why, again: Number(NRestarts) }] : []; // Once or twice is what the setting is for.
  }) };
}

/** Fixed fields, because the rest of what a container is made of can hold passwords. */
const FIELDS = '{{.Name}}\t{{.State.Status}}\t{{if .State.Health}}{{.State.Health.Status}}{{end}}\t{{.RestartCount}}\t{{.State.ExitCode}}';
async function listOf(look, program) {
  const all = await look.run(program, ['ps', '-aq'], 5);
  if (!all) return null;
  if (all.code !== 0) return { program, allowed: !/permission denied/i.test(all.problem), list: null };
  const ids = all.out.split(/\s+/).filter((id) => /^[\da-f]{12,64}$/.test(id)).slice(0, MOST_CONTAINERS);
  if (!ids.length) return { program, allowed: true, list: [] };
  const told = await look.run(program, ['inspect', '--format', FIELDS, ...ids], 5);
  let rows = (told?.out ?? '').split('\n').filter(Boolean).map((line) => line.split('\t')).filter((row) => row.length === 5);
  if (!rows.length) { // Another version calls its fields differently. The short list is the same everywhere.
    const short = await look.run(program, ['ps', '-a', '--format', '{{.Names}}\t{{.State}}\t{{.Status}}'], 5);
    rows = (short?.out ?? '').split('\n').filter(Boolean).map((line) => line.split('\t')).map(([name, state, status = '']) => [name, state, /\((healthy|unhealthy)\)/.exec(status)?.[1] ?? '', 0, /Exited \((\d+)\)/.exec(status)?.[1] ?? '']);
  }
  return { program, allowed: true, list: rows.length ? rows.map(([name, state, health, restarts, code]) => ({
    name: tidy(name.replace(/^\//, '')), state: state.toLowerCase(), healthy: health === 'healthy' ? true : health === 'unhealthy' ? false : null, restarts: Number(restarts) || 0, code: code === '' ? null : Number(code),
  })) : null };
}
/** @returns {Promise<Health['containers']>} */
async function containersOf(look) {
  const found = (await Promise.all(['docker', 'podman'].map((program) => listOf(look, program)))).filter(Boolean);
  return found.find(({ list }) => list?.length) ?? found[0] ?? null;
}

// Counting them can take half a minute. So it is done in the background, and again only when a package or the lists have changed, or after 6 hours.
const PACKAGES = ['/var/lib/dpkg/status', '/var/lib/apt/lists', '/var/lib/update-notifier/updates-available', '/var/lib/rpm', '/var/cache/dnf'];
async function countUpdates(look, signal) {
  const note = await look.file('/var/lib/update-notifier/updates-available'), noted = /(\d+) updates? can be (?:applied|installed) immediately/.exec(note ?? '');
  const lists = await look.changed('/var/lib/apt/lists') ?? await look.changed('/var/cache/dnf');
  if (noted) return { waiting: Number(noted[1]), security: Number(/(\d+) of these updates (?:is|are) (?:an? )?(?:standard )?security/.exec(note)?.[1] ?? 0), lists };
  const apt = await look.run('apt-get', ['-s', '-o', 'Debug::NoLocking=1', 'upgrade'], 60, signal);
  if (apt) {
    const found = apt.out.split('\n').filter((line) => line.startsWith('Inst '));
    return apt.code === 0 ? { waiting: found.length, security: found.filter((line) => /\([^)]*security/i.test(line)).length, lists } : null;
  }
  const dnf = await look.run('dnf', ['-q', '--cacheonly', 'check-update'], 60, signal);
  if (!dnf || ![0, 100].includes(dnf.code)) return null;
  return { waiting: dnf.out.split(/\nObsoleting/)[0].split('\n').filter((line) => /^\S+\.\S+\s+\S+\s+\S+\s*$/.test(line)).length, security: null, lists };
}
/** @returns {Promise<Health['updates']>} */
async function updatesOf(look, kept, now, signal) {
  const state = (await Promise.all(PACKAGES.map((path) => look.changed(path)))).join();
  const fresh = () => kept.updates?.state === state && Math.abs(now - kept.updates.at) < 6 * HOUR_MS;
  if (fresh()) return kept.updates.value;
  kept.counting ??= countUpdates(look, signal).catch(() => null).then((value) => { if (!signal?.aborted) kept.updates = { state, at: now, value }; }).finally(() => { kept.counting = null; });
  await within(5000, kept.counting);
  return kept.counting ? { waiting: null, security: null, lists: null } : kept.updates?.value ?? null;
}

const UPDATER = 'beeko-update.service';
const isInstalling = async (look) => await look.there(`/etc/systemd/system/${UPDATER}`) && /^activating/.test((await look.run('systemctl', ['is-active', UPDATER], 5))?.out ?? '');

/** Numbers one after the other, so that 6.1.0-9 comes before 6.1.0-25. */
const isNewer = (a, b) => {
  const [one, other] = [a, b].map((version) => (version.match(/\d+/g) ?? []).map(Number));
  const at = one.findIndex((number, index) => number !== other[index]);
  return at >= 0 && one[at] > (other[at] ?? -1);
};
/** Why this server should be started again, or null. Not in a container of any kind: it has no kernel of its own. */
async function restartOf(look, guest) {
  if (await look.there('/run/reboot-required')) {
    const names = [...new Set((await look.file('/run/reboot-required.pkgs') ?? '').split('\n').map(tidy).filter(Boolean))];
    return names.some((name) => /^linux-(image|base|modules)/.test(name)) || !names.length ? 'a new kernel' : `new versions of ${listed(names)}`;
  }
  if (guest) return null;
  // Debian does not always say it. Only kernels of the same kind count, because some providers start one of their own.
  const running = (await look.file('/proc/sys/kernel/osrelease') ?? '').trim(), kind = (version) => version.replace(/^[\d.]+(-[\d.]+)?/, '');
  const alike = (await look.names('/lib/modules') ?? []).filter((version) => kind(version) === kind(running) && /\d/.test(version));
  if (running && alike.length && (!alike.includes(running) || alike.some((version) => isNewer(version, running)))) return 'a new kernel';
  return (await look.run('needs-restarting', ['-r'], 8))?.code === 1 ? 'updated packages' : null;
}

/** A name on the internet with at least one dot. Not an address, not a pattern and nothing a program could read as an option. */
const NAME = /^(?=.{4,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z][a-z\d-]{0,61}[a-z\d]$/i;
/** The names of the sites in the settings of nginx and Caddy. */
export function sitesIn(nginx, caddy) {
  const names = [...nginx.replace(/#.*/g, '').matchAll(/(?<![\w.])server_name\s+([^;{}]{1,2000});/g)].flatMap(([, list]) => list.split(/\s+/));
  let depth = 0;
  for (const line of caddy.split('\n').map((text) => text.replace(/(^|\s)#.*/, '').trim())) {
    if (!depth && line.endsWith('{') && !/^[{(]/.test(line)) names.push(...line.slice(0, -1).split(/[\s,]+/).filter((site) => !/^http:/.test(site)).map((site) => site.replace(/^https:\/\//, '').replace(/[:/].*/, '')));
    depth += (line.endsWith('{') ? 1 : 0) - (line === '}' ? 1 : 0);
  }
  return [...new Set(names.map((name) => name.toLowerCase()).filter((name) => NAME.test(name)))];
}
async function settingsOf(look) {
  const folders = ['/etc/nginx/conf.d', '/etc/nginx/sites-enabled'];
  const inside = await Promise.all(folders.map(async (folder) => (await look.names(folder) ?? []).slice(0, 100).map((name) => `${folder}/${name}`)));
  const texts = await Promise.all(['/etc/nginx/nginx.conf', ...inside.flat()].map((path) => look.file(path)));
  return sitesIn(texts.filter(Boolean).join('\n'), await look.file('/etc/caddy/Caddyfile') ?? '');
}
/** A short one is renewed when a third of its time is left. A quarter means that this did not work. */
export const isLate = ({ ends, life }, now) => ends !== null && ends - now < (life < 42 * DAY_MS ? life / 4 : 14 * DAY_MS);
/** Nobody but the person who runs this server names an address outside: BEEKO_URL and BEEKO_CERTIFICATES. All other names are only asked for at this machine itself.
 *  @returns {Promise<Health['certificates']>} */
async function certificatesOf(look, kept, now, url, given) {
  const own = [url && URL.parse(url)?.host, ...given.split(',')].map((text) => /^\s*([^:\s]+)(?::(\d{1,5}))?\s*$/.exec(text ?? '')).filter((found) => found && NAME.test(found[1])).map(([, name, port]) => ({ name: name.toLowerCase(), port: Number(port ?? 443), own: true }));
  const sites = (await settingsOf(look)).map((name) => ({ name, port: 443 }));
  const all = [...own, ...sites].filter(({ name, port }, index, list) => list.findIndex((other) => other.name === name && other.port === port) === index).slice(0, MOST_NAMES);
  const read = async ({ name, port, own: mine }) => {
    const here = await look.certificate({ host: '127.0.0.1', port, name }).catch(() => null);
    if (here?.fits || !mine) return here;
    return await look.certificate({ host: name, port, name }).catch(() => null) ?? here;
  };
  const found = [], left = [...all.entries()];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let next = left.shift(); next; next = left.shift()) {
      const [index, one] = next, key = `${one.name}:${one.port}`, old = kept.certificates.get(key);
      const entry = old && Math.abs(now - old.at) < HOUR_MS && !(old.value?.fits && isLate(old.value, now)) ? old : { at: now, value: await read(one) };
      kept.certificates.set(key, entry); // One that ends soon is read each time, so that a renewed one shows at once.
      const { value } = entry, name = one.port === 443 ? one.name : key;
      if (value?.fits) found[index] = { name, ends: value.ends, life: value.life };
      else if (one.own) found[index] = { name, ends: null, life: null, why: value ? 'it is made for another name' : 'nobody answered' };
    }
  }));
  return found.filter(Boolean);
}

/** What was found out and stays true for a while, for each way of looking. */
const memory = new WeakMap();
const keptFor = (look) => memory.get(look) ?? memory.set(look, { asked: new Map(), certificates: new Map(), updates: null, counting: null }).get(look);

/** Looks at everything at the same time. Never throws and ends within 15 seconds.
 *  @param {{ url?: string, certificates?: string, now?: number, container?: boolean, quick?: boolean, ending?: AbortSignal, look?: typeof realLook }} [options]
 *   url: BEEKO_URL. quick: without updates and a pending restart, which can wait. ending: the hub stops, so nothing goes on in the background @returns {Promise<Health>} */
export async function readHealth({ url = '', certificates: given = process.env.BEEKO_CERTIFICATES ?? '', now = Date.now(), container = false, quick = false, ending, look = realLook } = {}) {
  const kept = keptFor(look), late = !container && !quick;
  const [boot, up, guest] = await Promise.all([look.file('/proc/sys/kernel/random/boot_id'), look.file('/proc/uptime'), look.there('/run/systemd/container')]);
  const none = Promise.resolve(null), part = async (work) => await within(PART_MS, work.catch(() => null)) ?? null;
  const [disks, memoryNow, load, services, containers, updates, installing, restart, certificates] = await Promise.all([
    disksOf(look, kept, container), memoryOf(look), loadOf(look), servicesOf(look, now), containersOf(look),
    late ? updatesOf(look, kept, now, ending) : none, late ? isInstalling(look) : none, late ? restartOf(look, guest) : none, certificatesOf(look, kept, now, url, given),
  ].map(part));
  return {
    container, boot: (boot ?? '').trim(), up: Math.floor(parseFloat(up) || 0), disks: disks ?? [], memory: memoryNow, busy: null, load: null, ...load,
    services, containers, updates, installing: Boolean(installing), restart, certificates: certificates ?? [],
  };
}
/** The same for a Mac and for Windows, where only little of it can be asked. @returns {Promise<Health>} */
export async function readLittle({ home, freeMemory, windows }) {
  const [disk, free] = await Promise.all([realLook.space(home), freeMemory()]);
  const [busy, , load] = windows ? [null, null, null] : loadavg().map((number) => Math.round((number / cpus().length) * 100)); // Windows has no such number.
  return {
    container: false, boot: '', up: Math.floor(uptime()), disks: disk ? [{ place: '', ...disk, files: null }] : [], memory: free ? { free, size: totalmem(), swapFree: 0, swapSize: 0, killed: null } : null,
    busy, load, services: null, containers: null, updates: null, installing: false, restart: null, certificates: [],
  };
}

/** What one service does now. twins: failed ones of the same name with something behind an @, because on Debian postgresql.service only starts the real one.
 *  once: it does its work and ends. steady: it has been so for 10 minutes. @returns {Promise<{ state: string, sub: string, once: boolean, steady: boolean, twins: string[] }|null>} */
export async function readService(unit, look = realLook) {
  const [one, others] = await Promise.all([
    look.run('systemctl', ['show', '-p', 'LoadState,ActiveState,SubState,Type,StateChangeTimestampMonotonic', '--', unit], 4),
    look.run('systemctl', ['list-units', '--failed', '--plain', '--no-legend', '--no-pager', '--', unit.replace(/(\.\w+)?$/, (end) => `@*${end || '.service'}`)], 4),
  ]);
  const [{ LoadState, ActiveState, SubState = '', Type, StateChangeTimestampMonotonic: at } = {}] = shown(one?.out ?? '');
  if (!ActiveState || LoadState !== 'loaded') return null;
  return { state: ActiveState, sub: SubState, once: Type === 'oneshot', steady: look.clock() - at / 1e6 >= 600, twins: (others?.out ?? '').split('\n').map((line) => tidy(line).split(' ')[0]).filter(Boolean) };
}

// ---- What it means ----

/** What install.sh --may allowed, from BEEKO_MAY. Only what has the form that the installer writes counts, the rest is left out. @returns {{ restart: string[], start: string[], update: boolean, reboot: boolean }} */
export function mayDo(text = process.env.BEEKO_MAY ?? '') {
  const items = text.length > 4000 ? [] : text.split(',').map((item) => item.trim());
  const units = (verb) => items.map((item) => new RegExp(`^${verb} ([A-Za-z\\d@._:-]{1,120})$`).exec(item)?.[1]).filter(Boolean).slice(0, 20).map((unit) => (unit.includes('.') ? unit : `${unit}.service`));
  return { restart: units('restart'), start: units('start'), update: items.includes('update'), reboot: items.includes('reboot') };
}

const gigabytes = (bytes) => `${(bytes / GB).toFixed(1)} GB`;
const percent = (part, all) => Math.round((part / all) * 100);
const plural = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
/** "25 minutes", "3 hours" or "2 days". */
export const longText = (ms) => (ms < 90 * MINUTE_MS ? plural(Math.max(1, Math.round(ms / MINUTE_MS)), 'minute') : ms < 2 * DAY_MS ? plural(Math.round(ms / HOUR_MS), 'hour') : plural(Math.floor(ms / DAY_MS), 'day'));
const upText = (seconds) => {
  const [days, hours, minutes] = [Math.floor(seconds / 86_400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60];
  return days ? `${plural(days, 'day')} ${plural(hours, 'hour')}` : `${plural(hours, 'hour')} ${plural(minutes, 'minute')}`;
};
/** "03:12", or "21 Dec, 03:12" when that was on another day. */
export function whenText(at, now, zone) {
  const show = (moment, options) => new Intl.DateTimeFormat('en-GB', { ...(zone && { timeZone: zone }), hourCycle: 'h23', ...options }).format(moment);
  const time = show(at, { hour: '2-digit', minute: '2-digit' }), [day, today] = [at, now].map((moment) => show(moment, { day: 'numeric', month: 'short' }));
  return day === today && Math.abs(now - at) < DAY_MS ? time : `${day}, ${time}`;
}
const expiresIn = (ends, now) => (ends <= now ? `expired ${longText(now - ends)} ago` : `expires in ${longText(ends - now)}`);
const diskName = (place) => (place ? `Disk ${tidy(place)}` : 'The disk with the home folder');

/** What is wrong, the worst first. A problem that is known ends only a little further on, so that it does not come and go.
 *  @param {Health} health @param {number} now @param {{ open?: string[], killed?: number|null, zone?: string }} [before] what was found the last time @returns {Problem[]} */
export function problemsOf(health, now, { open = [], killed = null, zone } = {}) {
  const found = [];
  const add = (id, level, name, text, was, more) => found.push({ id, level, name, text: `${name} ${text}`, was, ...more });
  const under = (id, value, limit, end) => value < (open.includes(id) ? end : limit);
  for (const { unit, since, why, again } of health.services?.failed ?? []) {
    if (again) add(`service:${unit}`, 'bad', unit, `fails again and again. It ${why}, and was started again ${plural(again, 'time')}.`, 'kept failing', { loops: true });
    else add(`service:${unit}`, 'bad', unit, `has failed${since ? ` since ${whenText(since, now, zone)}` : ''}. It ${why}.`, 'had failed', since && { since });
  }
  for (const { name, state, healthy, restarts } of health.containers?.list ?? []) {
    const id = `container:${name}`, who = `The container ${name}`;
    if (state === 'restarting') add(id, 'bad', who, `keeps restarting${restarts ? `, ${plural(restarts, 'time')} so far` : ''}.`, 'kept restarting');
    else if (state === 'dead') add(id, 'bad', who, 'is dead.', 'was dead');
    else if (healthy === false && state === 'running') add(id, 'bad', who, 'runs, but reports that it is unhealthy.', 'was unhealthy');
  }
  for (const { place, free, size, files } of health.disks) {
    const [id, part] = [`disk:${place}`, (free / size) * 100], says = free < GB / 20 ? 'is full. Nothing more can be saved there.' : `has ${gigabytes(free)} free (${Math.round(part)} percent).`;
    // The small one that the system starts from never has a whole GB.
    if (under(id, part, 10, 12) || (size > 4 * GB && under(id, free / GB, 1, 1.2))) add(id, 'bad', diskName(place), says, 'was almost full');
    else if (part < 20) add(id, 'soon', diskName(place), says, '');
    if (files !== null && under(`files:${place}`, files, 5, 6)) add(`files:${place}`, 'bad', diskName(place), `is almost out of inodes (${Math.round(files)} percent free), so soon no new file fits on it.`, 'was almost out of inodes');
  }
  for (const one of health.certificates) if (isLate(one, now)) add(`certificate:${one.name}`, 'bad', `The certificate of ${one.name}`, `${expiresIn(one.ends, now)}.`, 'was about to expire');
  if (health.memory) {
    const { free, size, killed: ended } = health.memory;
    if (under('memory', (free / size) * 100, 5, 8)) add('memory', 'bad', 'Memory', `is almost full: ${gigabytes(free)} free of ${gigabytes(size)}.`, 'was almost full');
    if (killed !== null && ended > killed) add('killed', 'bad', 'The system', `ended ${plural(ended - killed, 'program')} since the last look, because memory ran out.`, '');
  }
  if (health.load !== null && under('load', -health.load, -200, -150)) add('load', 'bad', 'The processors', `cannot keep up: the load of the last 15 minutes is ${(health.load / 100).toFixed(1)} times what they can do.`, 'could not keep up');
  if (health.updates?.waiting) add('updates', 'soon', plural(health.updates.waiting, 'update'), `${health.updates.waiting === 1 ? 'waits' : 'wait'}${health.updates.security ? `, ${health.updates.security} for security` : ''}.`, '');
  if (health.restart) add('restart', 'soon', 'A restart', `is pending, because of ${health.restart}.`, '');
  return found.sort((a, b) => Number(a.level === 'soon') - Number(b.level === 'soon'));
}

const counted = (names, most = 12) => listed(names, most);
const diskLine = ({ place, free, size }) => `${diskName(place)}: ${gigabytes(free)} free of ${gigabytes(size)} (${percent(free, size)} percent)`;
const memoryLine = ({ free, size, swapFree, swapSize }) => `Memory: ${gigabytes(free)} free of ${gigabytes(size)} (${percent(free, size)} percent)${swapSize && swapFree < swapSize / 2 ? `. Swap: ${gigabytes(swapFree)} free of ${gigabytes(swapSize)}` : ''}`;
/** Disk, memory and how long it runs, for the person. @param {Health} health */
export const shortText = ({ disks, memory: space, up }) => [...disks.map(diskLine), space && memoryLine(space), `Up for ${upText(up)}`].filter(Boolean).join('\n');
/** The lines for the model. What could not be read is said, so that nobody takes it for "all is well".
 *  @param {Health} health @param {number} now @param {{ zone?: string, extra?: (string|false|null|undefined)[], machine?: string }} [options] extra: more lines, after those about the machine itself */
export function healthText(health, now, { zone, extra = [], machine = 'server' } = {}) {
  const { memory: space, services, containers, updates, certificates } = health;
  const running = containers?.list?.filter(({ state }) => state === 'running') ?? [], still = containers?.list?.filter(({ state }) => state !== 'running') ?? [];
  const dates = certificates.filter(({ ends }) => ends !== null).sort((a, b) => a.ends - b.ends);
  const problems = problemsOf(health, now, { zone }), [bad, soon] = ['bad', 'soon'].map((level) => problems.filter((problem) => problem.level === level).map(({ text }) => text));
  const unknown = health.container || machine !== 'server' ? [] : [!services && 'services', !updates && 'updates', !dates.length && 'certificates', !containers && 'containers'].filter(Boolean);
  const lines = [
    health.container && 'This is a container. It shows only its own disk, programs and files, not the server around it.',
    ...health.disks.map(diskLine), space && memoryLine(space),
    health.busy !== null && (health.busy <= 100 ? `Processor: about ${health.busy} percent busy in the last minute` : `Processor: more work than it can do, ${(health.busy / 100).toFixed(1)} times as much in the last minute`),
    `Up for ${upText(health.up)}`,
    ...extra,
    services && (!services.systemd ? 'Failed services: this system has no systemd.'
      : `Failed services: ${services.failed.map(({ unit, since, why, again }) => `${unit} (${again ? `started again ${plural(again, 'time')}, ` : ''}${since ? `since ${whenText(since, now, zone)}, ` : ''}${why})`).join(', ') || 'none'}`),
    containers && (!containers.allowed ? `Containers: I may not look at ${containers.program === 'docker' ? 'Docker' : 'Podman'}. The guide shows how to allow it.`
      : !containers.list ? `Containers: ${containers.program === 'docker' ? 'Docker' : 'Podman'} does not answer.`
        : !containers.list.length ? 'Containers: none' : [`Containers: ${running.length} of ${containers.list.length} running${running.length ? ` (${counted(running.map(({ name, healthy }) => (healthy === false ? `${name}, unhealthy` : name)))})` : ''}`,
          ...still.slice(0, 12).map(({ name, state, restarts, code }) => (state === 'restarting' ? `Restarting: ${name}${restarts ? ` (${plural(restarts, 'time')})` : ''}` : state === 'exited' ? `Stopped${code ? ` with error ${code}` : ''}: ${name}` : `${state[0].toUpperCase()}${state.slice(1)}: ${name}`))].join('. ')),
    health.installing ? 'Updates: they are being installed right now.' : updates && (updates.waiting === null ? 'Updates: still counting. Ask again in a minute.'
      : `Updates: ${updates.waiting ? `${updates.waiting} waiting${updates.security ? `, ${updates.security} of them for security` : ''}` : 'none waiting'}${updates.lists && now - updates.lists > 7 * DAY_MS ? `. The lists of packages are ${longText(now - updates.lists)} old, so there may be more` : ''}`),
    health.restart && `A restart is pending, because of ${health.restart}.`,
    dates.length > 0 && `Certificates: ${counted(dates.map(({ name, ends }) => `${name} ${expiresIn(ends, now)}`))}`,
    ...certificates.filter(({ why }) => why).map(({ name, why }) => `The certificate of ${name} could not be read: ${why}.`),
    unknown.length > 0 && `Not found or not readable here: ${listed(unknown, 9)}.`,
    `Judgement: ${bad.length ? `needs attention now. ${bad.join(' ')}` : `nothing is wrong with this ${machine}.`}${soon.length ? ` Can wait: ${soon.join(' ')}` : ''}`,
  ];
  return lines.filter(Boolean).join('\n');
}

/** One line for a problem that is over, or null while nobody can tell. since: when it began.
 *  @param {{ id: string, name: string, was: string, since: number, loops?: boolean }} problem @param {Health} health @param {number} now
 *  @param {{ service: (unit: string) => Promise<{ state: string, steady?: boolean }|null>, server: string }} here @returns {Promise<string|null>} */
export async function overText({ id, name, was, since, loops }, health, now, { service, server }) {
  const [, kind, about] = /^([a-z]+):?([^]*)$/.exec(id), lasted = `It ${was} for ${longText(now - since)}.`;
  if (kind === 'service') {
    if (!health.services?.systemd) return null;
    const { state, steady } = await service(about) ?? {};
    if (loops && !steady) return null; // Between two failures it runs for a moment.
    return `${name} on ${server} ${state === 'active' ? 'is running again' : state === 'inactive' ? 'is stopped, and no longer marked as failed' : 'has not failed any more'}. ${lasted}`;
  }
  if (kind === 'container') {
    if (!health.containers?.list) return null;
    const one = health.containers.list.find((item) => item.name === about);
    return `${name} ${!one ? 'is gone' : one.state === 'running' ? 'is running again' : `is ${one.state} now`}. ${lasted}`;
  }
  if (kind === 'certificate') {
    const ends = health.certificates.find((item) => item.name === about)?.ends;
    return ends ? `${name} was renewed. It ${expiresIn(ends, now)}.` : null;
  }
  if (kind === 'disk' || kind === 'files') {
    const disk = health.disks.find(({ place }) => place === about);
    return !disk ? null : kind === 'disk' ? `${name} has ${gigabytes(disk.free)} free again. ${lasted}` : `${name} has room for new files again.`;
  }
  if (kind === 'memory') return health.memory && `Memory has room again: ${gigabytes(health.memory.free)} free. ${lasted}`;
  return health.load === null ? null : 'The processors keep up again.';
}
