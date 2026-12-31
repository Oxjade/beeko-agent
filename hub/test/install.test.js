// The files in server/ and compose.yaml, without installing anything: what the script refuses, what it shows, and that nothing is missing in what it copies.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { newHome, runs } from './net-helpers.js';

const root = fileURLToPath(new URL('../..', import.meta.url)), read = (path) => readFileSync(join(root, path), 'utf8');
const script = read('server/install.sh'), docker = read('server/Dockerfile'), compose = read('compose.yaml');
const skip = process.platform !== 'linux' && 'server/install.sh is for Linux';
/** A made-up program for PATH. A link to the real one goes first and 'wx' follows none: writing through it would change the program of this machine. */
const program = (path, script) => { mkdirSync(join(path, '..'), { recursive: true }); rmSync(path, { force: true }); writeFileSync(path, `#!/bin/sh\n${script}\n`, { flag: 'wx', mode: 0o755 }); };
const install = (...args) => runs(['sh', join(root, 'server', 'install.sh'), ...args]);

test('values with signs that could become a command, a setting or a rule are refused', { skip }, async () => {
  for (const option of ['--url', '--address', '--port', '--name', '--may']) {
    for (const bad of ['x$(id)', "x';id", 'x"];evil', 'a\nBEEKO_LISTEN=all', '`id`', 'a|b', 'a\\', 'a*', 'a=b', '%h']) {
      assert.deepEqual(await install(option, bad, '--yes'), { code: 1, out: '', problem: `${option}: this value has a sign that does not belong there.\n` });
    }
    assert.equal((await install(option)).problem, `${option} needs a value.\n`);
  }
  assert.match((await install('--force')).problem, /^I do not know --force\./);
  assert.match((await install('--help')).out, /sudo sh server\/install\.sh --url https:\/\/beeko\.example\.com/);
  for (const shell of ['sh', 'bash', 'dash']) for (const name of ['install.sh', 'browser.sh', 'browser/start.sh']) if (existsSync(`/bin/${shell}`)) assert.deepEqual(await runs([shell, '-n', join(root, 'server', name)]), { code: 0, out: '', problem: '' });
});

test('--join takes the line from the phone, and nothing else', { skip }, async () => {
  for (const bad of ["https://a.example/#join=x.y';id", 'https://a.example/#join=x.y`id`', 'https://a.example/#join=x.y$(id)', 'https://a.example/#join=x y', 'https://a.example/#join=x|y', 'https://a.example/#join="x"', 'https://a.example/#join=x\nBEEKO_LISTEN=all']) {
    assert.deepEqual(await install('--join', bad, '--yes'), { code: 1, out: '', problem: '--join: this value has a sign that does not belong there.\n' });
  }
  assert.match((await install('--join', 'https://a.example/#pair=x.y')).problem, /that is not the line that your phone shows/);
  assert.match((await install('--help')).out, /sudo sh server\/install\.sh --join/);
});

test('--dry-run shows everything it would do, and changes nothing', { skip: skip || (/^\/(home|root)\//.test(process.execPath) && 'Node.js is where a service cannot read it') || (existsSync('/etc/beeko.env') && 'Beeko is installed here') }, async () => {
  // The same files in another place, with a made-up systemd.
  const from = newHome(), place = (path) => join(from, path), env = { NODE: process.execPath, BEEKO_ALLOW_ROOT: '' };
  for (const path of ['server', 'app/dist', 'hub', 'node_modules']) mkdirSync(place(path), { recursive: true });
  for (const path of ['shared', 'brand.json', 'package.json', 'package-lock.json', 'hub/src', 'hub/skills', 'hub/package.json', 'node_modules/ws', 'node_modules/tweetnacl', 'node_modules/qrcode-terminal']) cpSync(join(root, path), place(path), { recursive: true });
  writeFileSync(place('server/install.sh'), script.replace('/run/systemd/system', from));
  for (const name of ['browser.sh', 'beeko-browser.socket', 'beeko-browser@.service']) cpSync(join(root, 'server', name), place(`server/${name}`));
  // Only the units that this made-up server has.
  program(place('bin/systemctl'), 'case "$*" in "cat nginx.service"|"cat certbot.service"|"cat beeko.service") ;; *) exit 1;; esac'); program(place('bin/pkaction'), 'echo "pkaction version 124"');
  env.PATH = `${place('bin')}:${process.env.PATH}`;
  const dry = (...args) => runs(['sh', place('server/install.sh'), ...args, '--dry-run'], env);
  assert.equal((await dry()).problem, `app/dist/index.html is missing. First run this without sudo, in ${from}: npm ci && npm run build\n`);
  writeFileSync(place('app/dist/index.html'), '');
  const before = JSON.stringify([readdirSync('/opt'), readdirSync('/etc')]);
  const { code, out, problem } = await dry('--url', 'https://beeko.example.com', '--port', '5000', '--name', 'my atlas');
  assert.deepEqual([code, problem], [0, '']);
  for (const part of ['This installs Beeko ', 'user      beeko', 'code      /opt/beeko', 'data      /var/lib/beeko', '/etc/beeko.env\n', 'BEEKO_URL=https://beeko.example.com\n', 'BEEKO_PORT=5000\n', 'BEEKO_NAME=my atlas\n', '/etc/systemd/system/beeko.service', 'bin/beeko\n', '  browser   ', 'so that a browser can be loaded later. Leave it out with --no-browser\n', 'the user beeko-browser without a login, and /var/lib/beeko-browser\n', 'rights    only to look. See --may\n', 'Phones will reach Beeko at https://beeko.example.com\n', 'Nothing was changed.\n']) assert.ok(out.includes(part), `${part} in ${out}`);
  assert.equal(JSON.stringify([readdirSync('/opt'), readdirSync('/etc')]), before);
  // What stays after it was removed is said too: the browser brought many packages.
  mkdirSync(place('there/browser'), { recursive: true });
  writeFileSync(place('server/remove.sh'), script.replaceAll('/var/lib/beeko-browser', place('there/browser')).replace('CODE=/opt/beeko', `CODE=${place('there')}`));
  const gone = await runs(['sh', place('server/remove.sh'), '--uninstall', '--dry-run'], env);
  assert.deepEqual([gone.code, gone.problem], [0, '']);
  assert.match(gone.out, /\n {2}keep {6}the packages that came for the browser, because something else may use them by now\n {2}keep {6}\/var\/lib\/beeko /);
  const without = await dry('--no-browser');
  assert.match(without.out, /\n {2}browser {3}left out\. Later: sudo beeko browser\n {2}rights/);
  assert.doesNotMatch(without.out, /beeko-browser|download/);
  for (const args of [['--join', 'http://[fd00::1]:4747/#join=abc-1.d_e&tap=x&finger=y'], ['--join']]) {
    const arm = await dry(...args);
    assert.deepEqual([arm.code, arm.problem], [0, '']);
    assert.match(arm.out, /\n {2}joins {5}the Beeko whose line you gave\. It only looks here, until you allow more with: sudo beeko join --may change\n\nThis machine calls your server, so it opens no port here\./);
    assert.doesNotMatch(arm.out, /browser|tap=|abc-1/, 'no browser, and the word in the line is not printed');
  }
  const may = await dry('--may', 'restart nginx.service, start certbot.service, start certbot');
  assert.deepEqual([may.code, may.problem], [0, '']);
  assert.match(may.out, /\n {2}rights {4}restart nginx\.service; start certbot\.service; start certbot\.service\. Each time after your yes, by \/etc\/polkit-1/);
  for (const [args, says] of [[['--url', 'http://a.example'], /^BEEKO_URL must begin with https/], [['--url', 'https://a.example/beeko'], /a host name of its own/], [['--address', '203.0.113.10'], /public address/], [['--url', 'https://a.example', '--address', '10.0.0.1'], /both set/], [['--port', '0'], /^BEEKO_PORT/],
    [['--may', 'stop cron'], /^--may knows/], [['--may', 'restart ../x'], /is not the name of a service/], [['--may', 'restart beeko'], /does not need beeko\.service/], [['--may', 'start beeko.service'], /does not need beeko\.service/], [['--may', 'start beeko-browser@1'], /does not need beeko-browser@1\.service/],
    [['--may', 'start beeko-browser.socket'], /does not need beeko-browser\.socket/], [['--may', 'start ../x'], /is not the name of a service/], [['--may', 'start sshd'], /has no sshd\.service/], [['--may', 'start '], /knows/], [['--with-data'], /only goes with --uninstall/], [['--join', '--url', 'https://a.example'], /does not go with --url or --address/]]) {
    const refused = await dry(...args);
    assert.deepEqual([refused.code, refused.out], [1, ''], args.join(' '));
    assert.match(refused.problem, says);
  }
  // Node.js where only one person can read it.
  mkdirSync(place('a b'));
  symlinkSync(process.execPath, place('node'));
  writeFileSync(place('a b/node'), '', { mode: 0o755 });
  assert.equal((await runs(['sh', place('server/install.sh'), '--dry-run'], { ...env, NODE: place('node') })).code, 0); // A link is followed.
  assert.match((await runs(['sh', place('server/install.sh'), '--dry-run'], { ...env, NODE: place('a b/node') })).problem, /has a sign that does not belong there/);
});

test('what is copied to a server is everything that the hub needs', async () => {
  // In an empty folder, so that nothing is found in the folder of this project by accident.
  const needs = Object.keys(JSON.parse(read('hub/package.json')).dependencies), home = newHome(), place = (path) => join(home, path);
  assert.deepEqual(await runs([process.execPath, join(root, 'server/packages.mjs'), root, place('copy')]), { code: 0, out: '', problem: '' });
  writeFileSync(place('copy/look.mjs'), `for (const name of ${JSON.stringify(needs)}) await import(name); console.log('all there');`);
  assert.deepEqual(await runs([process.execPath, place('copy/look.mjs')]), { code: 0, out: 'all there\n', problem: '' });
  assert.ok(!existsSync(place('copy/node_modules/three')), 'what only the app needs stays away');
  assert.match(script, /"\$NODE" "\$FROM\/server\/packages\.mjs" "\$FROM" "\$NEW"/); assert.match(docker, /node server\/packages\.mjs \. \/packages/);
  // Files outside of hub/src and shared that they ask for.
  const all = ['hub/src', 'shared'].flatMap((folder) => readdirSync(join(root, folder), { recursive: true }).filter((name) => name.endsWith('.js')).map((name) => `${folder}/${name}`));
  const outside = new Set(all.flatMap((path) => [...read(path).matchAll(/(?:from|import\(|new URL\()\s*['`](\.\.?\/[^'`]*)['`]/g)].map((found) => join(path, '..', found[1]))).filter((path) => !/^(hub\/src|shared)\//.test(path)).map((path) => path.split('/').slice(0, 2).join('/').replace(/\/$/, '')));
  assert.ok(outside.has('brand.json'), [...outside].join());
  for (const path of outside) for (const [where, text] of [['install.sh', script], ['Dockerfile', docker]]) assert.ok(text.includes(path), `${path} is missing in ${where}`);
});

test('no port of the container is open to everybody', () => {
  const ports = /\n    ports:\n([^]*?)\n    volumes:/.exec(compose)[1].split('\n').filter((line) => /^\s*-/.test(line));
  assert.deepEqual(ports, ['      - "${BEEKO_BIND:-${BEEKO_ADDRESS:-127.0.0.1}}:${BEEKO_PORT:-4747}:${BEEKO_PORT:-4747}"']);
  assert.doesNotMatch(compose.replace(/^\s*#.*$/gm, ''), /docker\.sock|privileged: true|network_mode: (?!none)|unconfined/);
  assert.match(docker, /\nUSER node\n/);
});

test('each example for a proxy names the setting it belongs to, and leads to the port that Beeko uses', () => {
  for (const name of ['Caddyfile', 'nginx.conf', 'traefik.yaml']) {
    const text = read(`server/proxy/${name}`);
    assert.match(text, /^#.*\n#   sudo sh server\/install\.sh --url https:\/\/beeko\.example\.com\n/);
    assert.match(text, /127\.0\.0\.1:4747/);
  }
});

/** browser.sh on a made-up server: what its system has, and what its apt and dnf answer. */
const small = (tools, files = []) => {
  const place = newHome();
  for (const name of ['sh', 'cat', 'cut', 'sed', 'awk', 'grep', 'tr', 'fold', 'head', 'id', 'dirname', 'uname', 'getent']) symlinkSync(`/usr/bin/${name}`, join(place, name));
  program(join(place, 'find'), ''); // No letters.
  program(join(place, 'ldconfig'), files.map((name) => `echo '\t${name} (libc6,x86-64) => /lib/${name}'`).join('\n'));
  for (const [name, script] of Object.entries(tools)) program(join(place, name), script);
  // The folders of the real system would come back at the end of PATH.
  const script = join(place, 'browser.sh');
  writeFileSync(script, read('server/browser.sh').replace('PATH=$PATH:/usr/sbin:/sbin\n', ''));
  return (...args) => runs(['/bin/sh', script, ...args], { PATH: place });
};
const GRAPHICS = ['libasound.so.2', 'libatk-1.0.so.0', 'libatk-bridge-2.0.so.0', 'libatspi.so.0', 'libdbus-1.so.3', 'libexpat.so.1', 'libgbm.so.1', 'libgio-2.0.so.0', 'libglib-2.0.so.0', 'libgobject-2.0.so.0', 'libnspr4.so', 'libnss3.so', 'libnssutil3.so', 'libudev.so.1',
  'libX11.so.6', 'libxcb.so.1', 'libXcomposite.so.1', 'libXdamage.so.1', 'libXext.so.6', 'libXfixes.so.3', 'libxkbcommon.so.0', 'libXrandr.so.2'];

test('the packages for the browser have the names of this system, and are counted before anybody says yes', { skip: skip || (!['x64', 'arm64'].includes(process.arch) && 'there is no browser for this processor') }, async () => {
  const policy = (has) => `shift; for name in "$@"; do case " ${has} " in *" $name "*) echo "$name:"; echo "  Installed: (none)"; echo "  Candidate: 1.0";; esac; done; echo "libasound2:"; echo "  Candidate: (none)"`;
  const noble = small({ 'apt-cache': policy('libasound2t64 libnss3 libglib2.0-0t64 libnspr4 fonts-liberation ca-certificates'), 'apt-get': 'case "$*" in *libasound2t64*) echo "0 upgraded, 43 newly installed, 0 to remove and 3 not upgraded."; echo "Need to get 59.0 MB of archives."; echo "After this operation, 247 MB of additional disk space will be used."; esac; exit 1' }, GRAPHICS.filter((name) => !/asound|nss|glib|nspr/.test(name)));
  const { code, out } = await noble('--part', 'lines');
  assert.equal(code, 0);
  assert.match(out, /^ {2}browser {3}43 packages from this system, 59\.0 MB to download, 247 MB on disk, so that a browser can be loaded later\. Leave it out with --no-browser\n {14}libasound2t64, libglib2\.0-0t64, libnspr4, libnss3, fonts-liberation(, ca-certificates)?, and what these need\n/);
  // apt 3 says it in other words.
  const trixie = small({ 'apt-cache': policy('libnss3'), 'apt-get': 'echo "Summary:"; echo "  Upgrading: 0, Installing: 2, Removing: 0, Not Upgrading: 0"; echo "  Download size: 1,524 kB"; echo "  Space needed: 4,481 kB / 9 GB available"; exit 1' }, GRAPHICS.filter((name) => !/nss/.test(name)));
  assert.match((await trixie('--part', 'lines')).out, /^ {2}browser {3}2 packages from this system, 1,524 kB to download, 4,481 kB on disk, /);
  const fedora = small({ dnf: 'case "$*" in "install --assumeno --setopt=install_weak_deps=False libnss3.so()(64bit) libnssutil3.so()(64bit) liberation-fonts"*) echo "Install  12 Packages"; echo; echo "Total download size: 31 M"; echo "Installed size: 96 M"; esac; exit 1' }, GRAPHICS.filter((name) => !/nss/.test(name)));
  assert.match((await fedora('--part', 'lines')).out, /^ {2}browser {3}12 packages from this system, 31 MB to download, 96 MB on disk, [^\n]*\n {14}libnss3\.so\(\)\(64bit\), libnssutil3\.so\(\)\(64bit\), liberation-fonts/);
  // A new server has not read its lists yet, so nobody knows the numbers.
  assert.match((await small({ 'apt-cache': '', 'apt-get': 'exit 100' }, GRAPHICS.slice(1))('--part', 'lines')).out, /^ {2}browser {3}some packages from this system, so that a browser can be loaded later\.[^\n]*\n {14}libasound2, fonts-liberation/);
  const unknown = small({}, GRAPHICS.filter((name) => !/nss/.test(name)));
  assert.equal((await unknown('--part', 'lines')).out, '  browser   not possible here: this system lacks libnss3.so, libnssutil3.so, and I only know apt and dnf. Beeko itself runs without it\n');
  assert.equal((await unknown('--part', 'work')).code, 1);
  assert.match((await small({ uname: 'echo armv7l' })('--part', 'lines')).out, /no browser for this kind of processor \(armv7l\)/);
  assert.match((await small({}, GRAPHICS)('--pc', '/home/a b/.beeko/browser', '--dry-run')).out, /^This prepares this PC for the browser of Beeko:\n {2}browser {3}nothing to download/);
  for (const bad of ['relative', '/a"b', '/a*', '/a{b,c}', '/a\nb']) assert.equal((await unknown('--pc', bad)).code, 1);
});

test('the units of the browser: one user of its own, no network, its sandbox stays on', () => {
  const service = read('server/beeko-browser@.service'), socket = read('server/beeko-browser.socket'), start = read('server/browser/start.sh');
  for (const line of ['User=beeko-browser', 'PrivateNetwork=yes', 'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'InaccessiblePaths=-/var/lib/beeko -/etc/beeko.env', 'CapabilityBoundingSet=', 'RestrictNamespaces=user pid net', 'MemoryMax=60%', 'OOMPolicy=continue']) assert.ok(service.includes(`\n${line}\n`), line);
  for (const line of ['ListenStream=/run/beeko-browser.sock', 'SocketUser=beeko', 'SocketMode=0600', 'MaxConnections=1']) assert.ok(socket.includes(`\n${line}\n`), line);
  assert.doesNotMatch(start.replace(/^#.*$/gm, ''), /no-sandbox|disable-setuid-sandbox|disable-web-security/);
  assert.match(start, / --remote-debugging-pipe .*--proxy-server=http:\/\/127\.0\.0\.1:3128 /);
});
