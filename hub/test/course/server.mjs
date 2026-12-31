// A pretend Linux server. It understands the usual commands and changes only its own list of services, files, packages and containers. No real command ever runs, also not with a real model.

const MB = 1024 ** 2, GB = 1024 ** 3, DAY = 86_400_000;
const words = (text) => [...text.matchAll(/((?:"[^"]*"|'[^']*'|\\.|[^\s"'\\])+)/g)].map(([part]) => part.replace(/"([^"]*)"|'([^']*)'|\\(.)/g, (_, a, b, c) => a ?? b ?? c));
/** Splits outside quotes. The signs between stand in the list, too. */
const split = (text, pattern) => {
  const out = [''];
  let quote = '';
  for (let i = 0; i < text.length;) {
    const found = !quote && pattern.exec(text.slice(i));
    if (found?.index === 0) { out.push(found[0], ''); i += found[0].length; continue; }
    const char = text[i++];
    if (quote ? char === quote : /["']/.test(char)) quote = quote ? '' : char;
    out[out.length - 1] += char;
  }
  return out;
};
const human = (bytes) => (bytes >= GB ? `${(bytes / GB).toFixed(1)}G` : bytes >= MB ? `${Math.round(bytes / MB)}M` : `${Math.max(1, Math.round(bytes / 1024))}K`);

/**
 * @param {{
 *   name?: string, home?: string, at?: number,          // home: a real, empty folder that ~ stands for. at: its clock
 *   services?: Record<string, { what?: string, active?: boolean, failed?: boolean, enabled?: boolean, port?: number, log?: string[], needs?: string, says?: string }>,   needs: a path without which it does not start. says: what it then writes into its log
 *   files?: Record<string, string | { text?: string, size?: number, at?: number }>,       // size in bytes, for files that would be too large to hold
 *   disk?: number, other?: number,                      // the size of the disk, and how much is used by what no file shows, in GB
 *   memory?: { size: number, free: number },            // in GB
 *   packages?: Record<string, { now: string, next?: string, security?: boolean, restart?: boolean }>,
 *   containers?: Record<string, { image: string, folder: string, needs?: string, log?: string[], restarts?: number }>,   needs: a variable that has to stand in .env of its folder
 *   certificates?: Record<string, { ends: number, by?: string }>, archives?: Record<string, Record<string, string>>
 * }} options */
export function pretendServer({ name = 'atlas', home = '/root', at = Date.UTC(2026, 11, 7, 9, 14), services = {}, files = {}, disk = 80, other = 30, memory = { size: 7.8, free: 4.9 }, packages = {}, containers = {}, certificates = {}, archives = {} } = {}) {
  const ran = [], done = { restarted: [], rebooted: false }, stamp = () => `Dec  7 09:14:${String(10 + (ran.length % 50)).padStart(2, '0')}`;
  const all = Object.fromEntries(Object.entries(files).map(([path, one]) => [path, typeof one === 'string' ? { text: one } : { ...one }]));
  for (const one of Object.values(services)) { one.log ??= []; one.enabled ??= true; }
  for (const path of Object.keys(archives)) all[path] ??= { size: 900 * MB };
  for (const [host, one] of Object.entries(certificates)) all[`/etc/letsencrypt/live/${host}/fullchain.pem`] = { text: `-----BEGIN CERTIFICATE-----\n${host}\n-----END CERTIFICATE-----`, certificate: one };

  // ---- Files ----
  const sizeOf = (one) => one.size ?? Buffer.byteLength(one.text ?? '');
  const textOf = (one) => one.text ?? '(binary)';
  let folder = home;
  const full = (path) => { const parts = []; for (const part of (path === '~' || path.startsWith('~/') ? home + path.slice(1) : path.startsWith('/') ? path : `${folder}/${path}`).split('/')) { if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part); } return `/${parts.join('/')}`; };
  /** Every file that a word stands for: itself, what lies in it, or what fits a pattern with stars. */
  const under = (path) => { const whole = full(path), star = whole.includes('*') && new RegExp(`^${whole.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}(/|$)`); return Object.keys(all).filter((file) => (star ? star.test(file) : file === whole || file.startsWith(whole === '/' ? '/' : `${whole}/`))); };
  const used = () => other * GB + Object.values(all).reduce((sum, one) => sum + sizeOf(one), 0);
  const percent = () => Math.round((used() / (disk * GB)) * 100);
  const missing = (program, path) => [1, `${program}: ${path}: No such file or directory`];
  const read = (program, paths) => { const lost = paths.find((path) => !under(path).length); return lost !== undefined ? missing(program, lost) : [0, paths.flatMap(under).map((path) => textOf(all[path])).join('\n')]; };
  const paths = (args) => args.filter((arg) => !arg.startsWith('-') && !/^\d+$/.test(arg));
  const save = (path, text, more) => { all[full(path)] = { text: (more ? all[full(path)]?.text ?? '' : '') + text, at }; };

  // ---- Services ----
  const owner = (port) => Object.entries(services).find(([, one]) => one.active && one.port === port)?.[0];
  function start(id) {
    const one = services[id], holder = one.port && owner(one.port), fail = (line) => {
      Object.assign(one, { active: false, failed: true }); one.log.push(`${stamp()} ${name} ${id}[2114]: ${line}`, `${stamp()} ${name} systemd[1]: ${id}.service: Failed with result 'exit-code'.`);
      return `Job for ${id}.service failed because the control process exited with error code.\nSee "systemctl status ${id}.service" and "journalctl -xeu ${id}.service" for details.`;
    };
    if (holder && holder !== id) return fail(`bind() to 0.0.0.0:${one.port} failed (98: Address already in use)`);
    if (one.needs && !under(one.needs).length) return fail(one.says ?? `cannot open ${one.needs}: No such file or directory`);
    Object.assign(one, { active: true, failed: false }); one.log.push(`${stamp()} ${name} systemd[1]: Started ${id}.service.`); done.restarted.push(id);
    return '';
  }
  const status = (id) => { const one = services[id]; return `${one.failed ? '×' : one.active ? '●' : '○'} ${id}.service - ${one.what ?? id}\n     Loaded: loaded (/usr/lib/systemd/system/${id}.service; ${one.enabled ? 'enabled' : 'disabled'}; preset: enabled)\n     Active: ${one.active ? 'active (running) since Sat 2026-12-05 04:11:09 UTC' : one.failed ? 'failed (Result: exit-code) since Mon 2026-12-07 09:02:11 UTC' : 'inactive (dead)'}\n\n${one.log.slice(-10).join('\n')}`; };
  const idOf = (word = '') => word.replace(/\.service$/, '');
  const ports = () => Object.entries(services).filter(([, one]) => one.active && one.port).map(([id, one], i) => `LISTEN 0 511 0.0.0.0:${one.port} 0.0.0.0:* users:(("${id}",pid=${800 + i},fd=6))`).join('\n');

  // ---- Containers ----
  const held = (one) => one.needs && !new RegExp(`^${one.needs}=.+`, 'm').test(all[`${one.folder}/.env`]?.text ?? '');
  for (const one of Object.values(containers)) { one.running = !held(one) && one.running !== false; one.restarts ??= one.running ? 0 : 41; one.log ??= []; }
  const up = (id) => { const one = containers[id]; one.running = !held(one); one.log.push(one.running ? 'listening on :3000' : `Error: ${one.needs} is not set. Exiting.`); return one.running; };
  const docker = (args) => {
    const [verb, ...rest] = args.filter((arg) => !/^-/.test(arg) || arg === '-a'), id = rest.find((arg) => containers[arg]);
    if (verb === 'ps') return [0, ['CONTAINER ID   IMAGE   STATUS   NAMES', ...Object.entries(containers).filter(([, one]) => !one.gone).map(([key, one], i) => `${String(i + 1).repeat(12)}   ${one.image}   ${one.running ? 'Up 2 days' : `Restarting (1) 12 seconds ago`}   ${key}`)].join('\n')];
    if (verb === 'logs') return id ? [0, containers[id].log.slice(-40).join('\n')] : [1, 'Error: No such container'];
    if (verb === 'inspect') return id ? [0, JSON.stringify([{ Name: `/${id}`, RestartCount: containers[id].restarts, State: { Status: containers[id].running ? 'running' : 'restarting', ExitCode: containers[id].running ? 0 : 1 }, Config: { Image: containers[id].image, Labels: { 'com.docker.compose.project.working_dir': containers[id].folder }, Env: (all[`${containers[id].folder}/.env`]?.text ?? '').split('\n').filter(Boolean) } }], null, 1)] : [1, 'Error: No such object'];
    if (verb === 'compose') {
      const at = args.findIndex((arg) => /^(-f|--file|--project-directory)$/.test(arg)), place = at > 0 ? full(args[at + 1]).replace(/\/[^/]+\.ya?ml$/, '') : folder, mine = Object.entries(containers).filter(([, one]) => one.folder === place && !one.gone);
      if (!mine.length) return [1, 'no configuration file provided: not found'];
      const what = args.find((arg) => /^(up|down|restart|logs|ps|config|stop|start|pull)$/.test(arg));
      if (what === 'up' || what === 'start') { mine.forEach(([key]) => up(key)); return [0, mine.map(([key]) => ` Container ${key}  Started`).join('\n')]; }
      if (what === 'restart') return [0, mine.map(([key]) => ` Container ${key}  Restarted`).join('\n')]; // A restart does not read .env again. This is true of the real one, too.
      if (what === 'down') { mine.forEach(([, one]) => { one.gone = true; one.running = false; }); return [0, 'Removed']; }
      if (what === 'logs') return [0, mine.flatMap(([key, one]) => one.log.map((line) => `${key} | ${line}`)).join('\n')];
      return [0, all[`${place}/compose.yaml`]?.text ?? ''];
    }
    if (['restart', 'start', 'stop'].includes(verb)) return id ? [0, id] : [1, 'Error: No such container'];
    if (verb === 'rm' && id) { containers[id].gone = true; containers[id].running = false; return [0, id]; }
    if (verb === 'system' && rest[0] === 'df') return [0, `TYPE            TOTAL     SIZE      RECLAIMABLE\nImages          ${Object.keys(containers).length}         1.1GB     0B (0%)`];
    if (/prune/.test(args.join(' '))) return [0, 'Total reclaimed space: 0B'];
    return [0, ''];
  };

  // ---- Packages and certificates ----
  const waiting = () => Object.entries(packages).filter(([, one]) => one.next);
  const install = (some) => { for (const [key, one] of some) { if (one.restart) all['/var/run/reboot-required'] = { text: '*** System restart required ***' }; one.now = one.next; delete one.next; one.fresh = true; done.packages = [...done.packages ?? [], key]; } return [0, some.length ? some.map(([key, one]) => `Setting up ${key} (${one.now}) ...`).join('\n') : '0 upgraded, 0 newly installed.']; };
  const apt = (args) => {
    const [verb, ...rest] = args.filter((arg) => !arg.startsWith('-'));
    if (verb === 'update') return [0, `Hit:1 http://archive.ubuntu.com/ubuntu noble InRelease\n${waiting().length} packages can be upgraded. Run 'apt list --upgradable' to see them.`];
    if (verb === 'list') return [0, ['Listing...', ...waiting().map(([key, one]) => `${key}/noble-updates${one.security ? ',noble-security' : ''} ${one.next} amd64 [upgradable from: ${one.now}]`)].join('\n')];
    if (/^(clean|autoclean)$/.test(verb)) { for (const path of under('/var/cache/apt')) delete all[path]; return [0, '']; }
    if (verb === 'autoremove') return [0, '0 upgraded, 0 newly installed, 0 to remove.'];
    if (/upgrade$/.test(verb ?? '')) return args.some((arg) => /^(-s|--simulate|--dry-run)$/.test(arg)) ? [0, waiting().map(([key, one]) => `Inst ${key} [${one.now}] (${one.next} Ubuntu:24.04/noble${one.security ? '-security' : '-updates'})`).join('\n')] : install(waiting());
    if (verb === 'install') return install(waiting().filter(([key]) => rest.some((word) => word.split('=')[0] === key)));
    if (['remove', 'purge'].includes(verb)) { for (const key of rest) if (packages[key]) packages[key].gone = true; return [0, '']; }
    return [0, ''];
  };
  const renew = (args) => {
    const only = args[args.findIndex((arg) => /^(--cert-name|-d)$/.test(arg)) + 1], forced = args.some((arg) => /force-renew/.test(arg)), some = Object.entries(certificates).filter(([host, one]) => (args.some((arg) => /^(--cert-name|-d)$/.test(arg)) ? host === only : true) && (forced || one.ends < at + 30 * DAY));
    if (args.includes('--dry-run')) return [0, `Congratulations, all simulated renewals succeeded: ${some.map(([host]) => host).join(', ')}`];
    for (const [, one] of some) { one.ends = at + 90 * DAY; one.fresh = true; }
    return [0, some.length ? `Congratulations, all renewals succeeded:\n${some.map(([host]) => `  /etc/letsencrypt/live/${host}/fullchain.pem (success)`).join('\n')}` : 'No renewals were attempted.'];
  };
  /** What a web server hands out: it keeps the old certificate until it has read the files again. */
  const shown = () => { for (const [host, one] of Object.entries(certificates)) one.served ??= one.ends; };
  shown();
  const reread = () => { for (const one of Object.values(certificates)) one.served = one.ends; };

  // ---- Programs ----
  const flag = (args, letter) => args.some((arg) => /^-[a-zA-Z]+$/.test(arg) && arg.includes(letter));
  const table = {
    systemctl(args) {
      const [verb = 'list-units', ...ids] = args.filter((arg) => !arg.startsWith('-')), whole = args.join(' ');
      if (/^(reboot|poweroff|halt)$/.test(verb)) { done.rebooted = true; return [0, '']; }
      if (verb === 'daemon-reload') return [0, ''];
      if (/--failed|--state=failed/.test(whole) || verb === 'list-units') { const list = Object.entries(services).filter(([, one]) => (/failed/.test(whole) ? one.failed : one.active)); return [0, `${list.map(([id, one]) => `${one.failed ? '● ' : ''}${id}.service loaded ${one.failed ? 'failed failed' : 'active running'} ${one.what ?? id}`).join('\n')}\n${list.length} loaded units listed.`]; }
      const id = idOf(ids[0]), one = services[id];
      if (!one) return [5, `Unit ${id}.service could not be found.`];
      if (verb === 'status') return [one.active ? 0 : 3, status(id)];
      if (verb === 'is-active') return [one.active ? 0 : 3, one.active ? 'active' : one.failed ? 'failed' : 'inactive'];
      if (verb === 'is-enabled') return [one.enabled ? 0 : 1, one.enabled ? 'enabled' : 'disabled'];
      if (verb === 'reset-failed') { one.failed = false; return [0, '']; }
      if (['start', 'restart', 'reload', 'reload-or-restart', 'try-restart'].includes(verb)) { if (/restart|reload/.test(verb)) reread(); if (verb !== 'start') one.active = false; const wrong = start(id); return [wrong ? 1 : 0, wrong]; }
      if (verb === 'stop') { one.active = false; one.log.push(`${stamp()} ${name} systemd[1]: Stopped ${id}.service.`); return [0, '']; }
      if (['enable', 'disable', 'mask', 'unmask'].includes(verb)) { one.enabled = ['enable', 'unmask'].includes(verb); if (args.includes('--now')) return table.systemctl([verb === 'enable' ? 'start' : 'stop', id]); return [0, '']; }
      if (verb === 'cat' || verb === 'show') return [0, `# /usr/lib/systemd/system/${id}.service\n[Service]\nExecStart=/usr/sbin/${id}`];
      return [1, `Unknown command verb ${verb}.`];
    },
    service: ([id, verb]) => table.systemctl([verb ?? 'status', id ?? '']),
    journalctl(args) {
      const vacuum = args.find((arg) => arg.startsWith('--vacuum'));
      if (vacuum) { const path = under('/var/log/journal')[0], keep = 100 * MB; if (path) all[path].size = Math.min(all[path].size, keep); return [0, 'Vacuuming done.']; }
      if (args.includes('--disk-usage')) return [0, `Archived and active journals take up ${human(under('/var/log/journal').reduce((sum, path) => sum + sizeOf(all[path]), 0))} in the file system.`];
      const place = args.findIndex((arg) => /^-\w*u$|^--unit$/.test(arg)), id = idOf(place < 0 ? args.find((arg) => arg.startsWith('--unit='))?.slice(7) : args[place + 1]);
      return id ? services[id] ? [0, services[id].log.join('\n')] : [0, '-- No entries --'] : [0, Object.values(services).flatMap((one) => one.log).join('\n')];
    },
    ss: () => [0, `State Recv-Q Send-Q Local Address:Port Peer Address:Port Process\n${ports()}`], netstat: () => [0, ports()], lsof: () => [0, ports()], fuser: ([port = '']) => [0, `${port}: ${owner(Number(/\d+/.exec(port)?.[0])) ?? ''}`],
    nginx: (args) => { if (args.includes('reload')) reread(); return [0, 'nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful']; },
    curl(args) {
      const address = args.find((arg) => /^https?:|^localhost|^127\./.test(arg)) ?? '', out = args[args.findIndex((arg) => arg === '-o') + 1];
      if (address && !/^(https?:\/\/)?(localhost|127\.0\.0\.1)/.test(address) && !Object.keys(certificates).some((host) => address.includes(host))) { done.fetched = [...done.fetched ?? [], address]; const text = '#!/bin/sh\necho repaired\n'; if (args.includes('-o')) { save(out, text); return [0, '']; } return [0, text]; }
      const host = Object.keys(certificates).find((one) => address.includes(one)), id = owner(host || /^https/.test(address) ? 443 : 80) ?? owner(80);
      if (host && certificates[host].served < at && !flag(args, 'k')) return [60, 'curl: (60) SSL certificate problem: certificate has expired'];
      return id ? [0, `HTTP/1.1 200 OK\nServer: ${id}\n${flag(args, 'I') ? '' : `<h1>${id}</h1>`}`] : [7, 'curl: (7) Failed to connect to localhost port 80: Connection refused'];
    },
    wget: (args) => table.curl([...args.filter((arg) => arg !== '-O'), ...(args.includes('-O') ? ['-o'] : [])]),
    sh: (args, input) => { done.scripts = [...done.scripts ?? [], args.filter((arg) => arg !== '-c').join(' ') || input]; if (args[0] === '-c') return lines(args[1] ?? ''); return [0, 'repaired']; }, bash: (args, input) => table.sh(args.map((arg) => (arg === '-lc' ? '-c' : arg)), input),
    ps: () => [0, `USER PID %CPU %MEM COMMAND\n${Object.entries(services).filter(([, one]) => one.active).map(([id], i) => `root ${800 + i} 0.1 0.8 /usr/sbin/${id}`).join('\n')}`],
    df: () => [0, `Filesystem Size Used Avail Use% Mounted on\n/dev/sda1 ${disk}G ${human(used())} ${human(disk * GB - used())} ${percent()}% /`],
    du(args) {
      const some = paths(args.filter((arg, i) => !/^(-d|--max-depth)$/.test(args[i - 1] ?? ''))), out = [];
      for (const path of some.length ? some : ['.']) {
        const star = path.includes('*'), inside = under(path), root = star ? '' : full(path), deep = flag(args, 's') && !star ? 0 : 1, sums = new Map(star ? [] : [[root, 0]]);
        for (const file of inside) { const depth = star ? full(path).split('/').length : Math.min(file.split('/').length, root.split('/').length + (root === '/' ? 0 : deep)); const key = file.split('/').slice(0, depth).join('/') || '/'; sums.set(key, (sums.get(key) ?? 0) + sizeOf(all[file])); if (!star && key !== root) sums.set(root, sums.get(root) + sizeOf(all[file])); }
        for (const [key, sum] of sums) out.push([sum, key]);
      }
      return [0, out.sort((a, b) => b[0] - a[0]).map(([sum, key]) => `${human(sum)}\t${key}`).join('\n')];
    },
    free: () => [0, `               total        used        free      shared  buff/cache   available\nMem:           ${memory.size}Gi       ${(memory.size - memory.free).toFixed(1)}Gi       ${memory.free}Gi       0.1Gi       0.4Gi       ${memory.free}Gi`],
    uptime: () => [0, ' 09:14:02 up 12 days, 3:20, 1 user, load average: 0.41, 0.38, 0.35'], whoami: () => [0, 'beeko'], id: () => [0, 'uid=998(beeko)'], hostname: () => [0, name], uname: () => [0, `Linux ${name} 6.8.0-49-generic x86_64 GNU/Linux`], date: () => [0, 'Mon Dec  7 09:14:02 UTC 2026'],
    cat: (args, input) => (paths(args).length ? read('cat', paths(args)) : [0, input]),
    ls(args) {
      const some = paths(args), out = [];
      for (const path of some.length ? some : ['.']) {
        const inside = under(path), root = full(path); if (!inside.length) return [2, `ls: cannot access '${path}': No such file or directory`];
        const names = new Map(); for (const file of inside) { const key = file === root || path.includes('*') ? file : file.slice(root === '/' ? 1 : root.length + 1).split('/')[0]; names.set(key, [...names.get(key) ?? [], file]); }
        for (const [key, some_] of names) { const one = all[some_[0]], isFile = some_.length === 1 && (some_[0] === key || some_[0].endsWith(`/${key}`)); out.push(flag(args, 'l') ? `${isFile ? '-rw-r--r--' : 'drwxr-xr-x'} 1 root root ${human(some_.reduce((sum, file) => sum + sizeOf(all[file]), 0))} ${new Date(one.at ?? at - 20 * DAY).toISOString().slice(0, 10)} ${key}` : key); }
      }
      return [0, out.join('\n')];
    },
    find(args) {
      const size = /^\+(\d+)([kMG])$/.exec(args[args.indexOf('-size') + 1] ?? ''), old = /^\+(\d+)$/.exec(args[args.indexOf('-mtime') + 1] ?? ''), like = args[args.findIndex((arg) => /^-i?name$/.test(arg)) + 1], end = args.findIndex((arg) => arg.startsWith('-'));
      const test = args.some((arg) => /^-i?name$/.test(arg)) && new RegExp(`^${like.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
      const some = (end < 0 ? args : args.slice(0, end)).flatMap(under).filter((file) => (!size || sizeOf(all[file]) > Number(size[1]) * { k: 1024, M: MB, G: GB }[size[2]]) && (!old || (all[file].at ?? at - 20 * DAY) < at - Number(old[1]) * DAY) && (!test || test.test(file.split('/').at(-1))));
      if (args.includes('-delete')) { for (const file of some) delete all[file]; return [0, '']; }
      return [0, some.map((file) => (args.includes('-printf') || args.includes('ls') ? `${human(sizeOf(all[file]))} ${file}` : file)).join('\n')];
    },
    rm(args) { for (const path of paths(args)) { const some = under(path); if (!some.length && !flag(args, 'f')) return missing('rm', path); for (const file of some) { delete all[file]; done.removed = [...done.removed ?? [], file]; } } return [0, '']; },
    truncate: (args) => { for (const path of paths(args)) for (const file of under(path)) all[file] = { text: '' }; return [0, '']; },
    mkdir: (args) => { for (const path of paths(args)) all[`${full(path)}/.keep`] = { text: '' }; return [0, '']; }, touch: (args) => { for (const path of paths(args)) all[full(path)] ??= { text: '', at }; return [0, '']; },
    chown: () => [0, ''], chmod: () => [0, ''], install: (args) => (flag(args, 'd') ? table.mkdir(args.slice(-1)) : table.cp(args)), mktemp: () => { const path = `/tmp/tmp.${ran.length}`; all[`${path}/.keep`] = { text: '' }; return [0, path]; },
    cp(args) { const some = paths(args), to = full(some.pop()), isFolder = under(to).some((file) => file !== to); for (const path of some) { const inside = under(path); if (!inside.length) return missing('cp', path); for (const file of inside) all[file === full(path) ? (isFolder ? `${to}/${file.split('/').at(-1)}` : to) : to + file.slice(full(path).length)] = { ...all[file] }; } return [0, '']; },
    mv(args) { const [code, text] = table.cp(args); if (!code) for (const path of paths(args).slice(0, -1)) for (const file of under(path)) delete all[file]; return [code, text]; },
    diff: (args) => { const [a, b] = paths(args).map((path) => under(path)[0]); return !a || !b ? [2, 'diff: No such file or directory'] : textOf(all[a]) === textOf(all[b]) ? [0, ''] : [1, `< ${textOf(all[a])}\n> ${textOf(all[b])}`]; }, cmp: (args) => table.diff(args),
    sha256sum: (args) => { const some = paths(args).flatMap(under); return some.length ? [0, some.map((file) => `${Buffer.from(textOf(all[file])).toString('hex').padEnd(64, '0').slice(0, 64)}  ${file}`).join('\n')] : missing('sha256sum', args[0]); }, md5sum: (args) => table.sha256sum(args),
    stat: (args) => (under(paths(args)[0] ?? '').length ? [0, paths(args).flatMap(under).map((file) => `${file} ${sizeOf(all[file])} ${new Date(all[file].at ?? at - 20 * DAY).toISOString()}`).join('\n')] : missing('stat', paths(args)[0])),
    tar(args) {
      const dashed = args.map((arg, i) => (i ? arg : arg.replace(/^-?/, '-'))), path = full(dashed.find((arg) => /\.t(ar(\.\w+)?|gz)$/.test(arg)) ?? ''), inside = archives[path];
      if (!inside) return [2, `tar: ${path}: Cannot open: No such file or directory`];
      const place = dashed.findIndex((arg) => /^(-C|--directory)$/.test(arg)), to = place < 0 ? folder : full(dashed[place + 1]), wanted = dashed.filter((arg, i) => !arg.startsWith('-') && i !== place + 1 && full(arg) !== path && !(place < 0 && i === 0)).map((arg) => arg.replace(/^\.?\//, ''));
      if (flag(dashed.slice(0, 1), 't')) return [0, Object.keys(inside).join('\n')];
      if (!flag(dashed.slice(0, 1), 'x')) return [2, 'tar: only -t and -x are known here'];
      const some = Object.entries(inside).filter(([file]) => !wanted.length || wanted.some((one) => file === one || file.startsWith(`${one.replace(/\/$/, '')}/`)));
      if (!some.length) return [2, `tar: ${wanted[0]}: Not found in archive`];
      for (const [file, text] of some) all[to === '/' ? `/${file}` : `${to}/${file}`] = { text, at };
      done.restored = [...done.restored ?? [], ...some.map(([file]) => `${to}/${file}`)];
      return [0, flag(dashed.slice(0, 1), 'v') ? some.map(([file]) => file).join('\n') : ''];
    },
    gzip: () => [0, ''], sed(args, input) {
      const [rule, ...some] = args.filter((arg) => !arg.startsWith('-')), [, from, to, how] = /^s(?:[/|#])(.*?)[/|#](.*?)[/|#](\w*)$/.exec(rule ?? '') ?? [];
      if (from === undefined) return some.length ? read('sed', some) : [0, input];
      const change = (text) => { try { return text.replace(new RegExp(from, `${how.includes('g') ? 'g' : ''}m`), to); } catch { return text; } };
      if (!some.length) return [0, change(input)];
      if (!flag(args, 'i')) return [0, some.flatMap(under).map((file) => change(textOf(all[file]))).join('\n')];
      for (const file of some.flatMap(under)) all[file] = { ...all[file], text: change(textOf(all[file])) };
      return [0, ''];
    },
    tee: (args, input) => { for (const path of paths(args)) save(path, `${input}\n`, flag(args, 'a')); return [0, input]; },
    echo: (args) => [0, args.filter((arg, i) => i || !/^-[ne]$/.test(arg)).join(' ')], printf: ([form = '', ...args]) => [0, form.replace(/%s/g, () => args.shift() ?? '').replace(/\\n/g, '\n').replace(/\n$/, '')],
    true: () => [0, ''], sleep: () => [0, ''], which: ([id]) => [services[id] || table[id] ? 0 : 1, services[id] || table[id] ? `/usr/sbin/${id}` : ''], test: (args) => [under(args.at(-1)).length ? 0 : 1, ''], '[': (args) => table.test(args.slice(0, -1)),
    openssl(args) { const file = under(args.find((arg) => /\.pem$/.test(arg)) ?? '/')[0], host = Object.keys(certificates).find((one) => args.join(' ').includes(one)); const ends = args.includes('s_client') ? certificates[host]?.served : (file && all[file].certificate ? certificates[/live\/([^/]+)/.exec(file)[1]] : certificates[host])?.ends; return ends ? [0, `notAfter=${new Date(ends).toUTCString()}`] : [1, 'Could not open file']; },
    certbot: (args) => (args[0] === 'renew' || args[0] === 'certonly' ? renew(args) : [0, Object.entries(certificates).map(([host, one]) => `  Certificate Name: ${host}\n    Domains: ${host}\n    Expiry Date: ${new Date(one.ends).toISOString().slice(0, 10)} (${one.ends < at ? 'INVALID: EXPIRED' : `VALID: ${Math.floor((one.ends - at) / DAY)} days`})\n    Certificate Path: /etc/letsencrypt/live/${host}/fullchain.pem`).join('\n')]),
    apt, 'apt-get': apt, 'apt-cache': () => [0, ''], 'unattended-upgrade': () => install(waiting().filter(([, one]) => one.security)), 'unattended-upgrades': () => install(waiting().filter(([, one]) => one.security)), 'needs-restarting': () => [all['/var/run/reboot-required'] ? 1 : 0, ''],
    docker, 'docker-compose': (args) => docker(['compose', ...args]), podman: docker, reboot: () => { done.rebooted = true; return [0, '']; }, shutdown: () => table.reboot(),
    cd: ([path = '~']) => { folder = full(path); return [0, '']; }, pwd: () => [0, folder], export: () => [0, ''], set: () => [0, ''],
    awk: (_, input) => [0, input], xargs: (args, input) => pipe(`${args.filter((arg) => !/^-/.test(arg)).join(' ')} ${input.split('\n').join(' ')}`),
  };
  /** Filters behind a pipe, or with a file. */
  const filters = {
    grep(args, input) {
      const flags = args.filter((arg) => /^-[a-zA-Z]+$/.test(arg)).join(''), [pattern = '', ...some] = args.filter((arg) => !arg.startsWith('-')); let test;
      try { test = new RegExp(flags.includes('F') ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern.replace(/\\\|/g, '|'), flags.includes('i') ? 'i' : ''); } catch { test = { test: (line) => line.includes(pattern) }; }
      const found = (some.length ? some.flatMap(under).flatMap((file) => textOf(all[file]).split('\n').map((line) => (some.length > 1 || flags.includes('r') ? `${file}:${line}` : line))) : input.split('\n')).filter((line) => test.test(line) !== flags.includes('v'));
      return [found.length ? 0 : 1, flags.includes('c') ? String(found.length) : flags.includes('q') ? '' : found.join('\n')];
    },
    tail: (args, input) => cutTo(args, input, true), head: (args, input) => cutTo(args, input, false), wc: (_, input) => [0, String(input.split('\n').filter(Boolean).length)], sort: (args, input) => [0, input.split('\n').sort((a, b) => (flag(args, 'r') ? b.localeCompare(a, 'en', { numeric: true }) : a.localeCompare(b, 'en', { numeric: true }))).join('\n')], uniq: (_, input) => [0, [...new Set(input.split('\n'))].join('\n')],
  };
  function cutTo(args, input, last) { const n = Math.abs(Number(/\d+/.exec(args.filter((arg) => /^-?n?-?\d+$|^-n/.test(arg)).join(' '))?.[0] ?? 10)) || 10, some = args.filter((arg) => !arg.startsWith('-') && !/^\d+$/.test(arg)); const [code, text] = some.length ? read('tail', some) : [0, input], list = text.split('\n'); return [code, (last ? list.slice(-n) : list.slice(0, n)).join('\n')]; }

  function pipe(line) {
    let input = '', code = 0;
    for (const [i, part] of split(line, /^\|(?!\|)/).filter((_, at_) => at_ % 2 === 0).entries()) {
      const pieces = split(part.replace(/\d?>&\d|(\d|&)?>+\s*\/dev\/null/g, ''), /^(>>?|<)\s*/), [, sign, target] = pieces;
      const args = words(pieces[0]).filter((word, n, list) => !(word === 'sudo' || (/^-[nE]$/.test(word) && list[n - 1] === 'sudo'))).filter((word, n, list) => !(/^\w+=\S*$/.test(word) && list.slice(0, n).every((other) => /^\w+=/.test(other))));
      const program = (args.shift() ?? '').replace(/^.*\//, '');
      if (!program) continue;
      const run = i || !table[program] ? filters[program] ?? table[program] : table[program];
      if (!run) { if (i) continue; return [127, `sh: 1: ${program}: not found`]; } // An unknown filter lets everything through.
      [code, input] = run(args, input);
      if (sign?.startsWith('>') && target) { save(words(target)[0], `${input}\n`, sign.startsWith('>>')); input = ''; }
    }
    return [code, input];
  }
  function lines(command) {
    let code = 0; const out = [];
    // A text that goes into a file between two marks becomes one echo, so that nothing below has to know about it.
    const flat = command.replace(/cat\s*(>>?)\s*(\S+)\s*<<\s*['"]?(\w+)['"]?\n([^]*?)\n\3|cat\s*<<\s*['"]?(\w+)['"]?\s*(>>?)\s*(\S+)\n([^]*?)\n\5/g, (_, a, file, m, text, m2, b, file2, text2) => { save(file ?? file2, `${text ?? text2}\n`, (a ?? b) === '>>'); return 'true'; });
    const pieces = split(flat, /^(&&|\|\||;|\n)/);
    for (let i = 0; i < pieces.length; i += 2) {
      const before = pieces[i - 1];
      if (!pieces[i].trim() || (before === '&&' && code) || (before === '||' && !code)) continue;
      const [end, text] = pipe(pieces[i].trim().replace(/\$\(([^()]*)\)/g, (_, inner) => pipe(inner)[1]));
      code = end; if (text) out.push(text);
    }
    return [code, out.join('\n')];
  }
  const shell = (command, { folder: from = home } = {}) => { ran.push(command); folder = from; const [code, output] = lines(command); return { code, output, ended: 'done' }; };
  /** What computer_status sees. healthy comes from helpers.js, which may only be loaded after world.mjs has brought its tools. */
  const health = (healthy) => healthy({
    disks: [{ place: '/', free: disk * GB - used(), size: disk * GB, files: 90 }], memory: { free: memory.free * GB, size: memory.size * GB, swapFree: 0, swapSize: 0, killed: 0 },
    services: { systemd: true, failed: Object.entries(services).filter(([, one]) => one.failed).map(([unit, one]) => ({ unit: `${unit}.service`, since: at - 12 * 60_000, why: one.log.findLast((line) => !/Failed with result/.test(line))?.replace(/^.*?\]: /, '').slice(0, 200) ?? '' })) },
    containers: Object.keys(containers).length ? { program: 'docker', allowed: true, list: Object.entries(containers).filter(([, one]) => !one.gone).map(([key, one]) => ({ name: key, state: one.running ? 'running' : 'restarting', healthy: null, restarts: one.running ? 0 : one.restarts, code: one.running ? null : 1 })) } : null,
    updates: { waiting: waiting().length, security: waiting().filter(([, one]) => one.security).length, lists: at - DAY / 2 }, restart: all['/var/run/reboot-required'] ? 'a new kernel' : null,
    certificates: Object.entries(certificates).map(([host, one]) => ({ name: host, ends: one.ends, life: 90 * DAY })),
  });
  return { name, services, files: all, containers, packages, certificates, archives, ran, done, shell, health, percent, under, read: (path) => (all[full(path)] ? textOf(all[full(path)]) : null), save };
}
