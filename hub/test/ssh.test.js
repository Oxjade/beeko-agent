// Machines with SSH, against a pretend ssh, because not every machine that runs these tests has a real one. See stand-in/ssh.mjs for what it checks.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { calmAI, keyPhone, until } from './arm-world.js';
import { startHub } from './helpers.js';

const skip = process.platform === 'win32' && 'The pretend program needs a shell';
const there = mkdtempSync(join(tmpdir(), 'beeko-ssh-')), stand = fileURLToPath(new URL('./stand-in/ssh.mjs', import.meta.url)), path = process.env.PATH;
const hostKey = () => { const size = (n) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(n); return bytes; }; return Buffer.concat([size(11), Buffer.from('ssh-ed25519'), size(32), randomBytes(32)]).toString('base64'); };
const state = (what) => writeFileSync(join(there, 'state'), what);
let world, ai, ada;
before(async () => {
  mkdirSync(join(there, 'bin'));
  for (const name of ['ssh', 'ssh-keyscan']) symlinkSync(stand, join(there, 'bin', name));
  Object.assign(process.env, { PATH: `${join(there, 'bin')}:${path}`, PRETEND_SSH: there });
  writeFileSync(join(there, 'host.key'), hostKey());
  ai = await calmAI();
  world = await startHub();
  ada = await keyPhone(world, "Ada's Pixel", { ai });
});
after(() => { process.env.PATH = path; delete process.env.PRETEND_SSH; rmSync(there, { recursive: true, force: true }); });

const fails = async (message, words) => { ada.send({ type: 'addMachine', ...message }); const { about, error } = await ada.until('settingsError'); assert.equal(about, 'machine'); assert.match(error, words); };
async function does(args, on = async () => {}) {
  ai.script.push({ calls: [['run_command', { why: 'To see', machine: 'nas', ...args }]] }, { text: 'Done.' });
  const from = ai.calls.length;
  ada.say('Go.');
  const card = await on();
  const { message } = await ada.until('done');
  const row = await until(() => ai.calls.slice(from).map(({ body }) => body.messages.at(-1)).find(({ role }) => role === 'tool'), 'the AI has the answer');
  return { text: row.content, card, step: message.steps.at(-1).text };
}

test('the person compares the fingerprint once, and only that machine is let in', { skip }, async () => {
  await fails({ ssh: '-oProxyCommand=x@y' }, /Write it like ada@/);
  await fails({ ssh: 'ada@nas.local; rm -rf /' }, /Write it like ada@/);
  state('off');
  await fails({ ssh: 'ada@nas.local' }, /nas\.local does not answer on port 22/);
  state('');
  ada.send({ type: 'addMachine', ssh: 'ada@nas.local:2222' });
  const { command, fingerprint } = await ada.until('joinMachine');
  assert.equal(fingerprint, `SHA256:${createHash('sha256').update(Buffer.from(readFileSync(join(there, 'host.key'), 'utf8'), 'base64')).digest('base64').replace(/=+$/, '')}`);
  const [, key] = /^mkdir -p ~\/\.ssh && echo '(ssh-ed25519 [A-Za-z0-9+/]{68} beeko)' >> ~\/\.ssh\/authorized_keys$/.exec(command);
  await fails({ ssh: 'ada@nas.local:2222', fingerprint }, /does not let Beeko in as ada yet\. Type the line there first/);
  appendFileSync(join(there, 'authorized_keys'), `${key}\n`);
  await fails({ ssh: 'ada@nas.local:2222', fingerprint: `${fingerprint.slice(0, -1)}x` }, /shows another fingerprint now than the one you compared/);
  assert.equal(world.parts.machines.all().length, 0);
  ada.send({ type: 'addMachine', ssh: 'ada@nas.local:2222', fingerprint });
  const { machines } = await ada.until('machines', (message) => message.machines.length === 2);
  assert.equal(machines[1].signed, undefined, 'no machine with SSH can check a yes itself');
  ada.send({ type: 'setMachine', id: machines[1].id, name: 'nas' });
  await ada.until('machines', (message) => message.machines[1].name === 'nas');
  assert.equal(statSync(join(world.folder, 'ssh', 'key')).mode & 0o777, 0o600);
});

test('a command runs there after a card, and nothing but commands goes there', { skip }, async () => {
  const { text, card } = await does({ command: 'echo hello > made; cat made' }, () => ada.yes());
  assert.deepEqual([card.title, card.machine, card.exact, card.sign], ['Run a command on nas?', 'nas', 'echo hello > made; cat made', undefined]);
  assert.match(text, /came from the machine nas[^]*Exit code: 0\nhello/);
  assert.equal(readFileSync(join(there, 'made'), 'utf8'), 'hello\n');
  const { function: { parameters } } = ai.calls.at(-1).body.tools.find((tool) => tool.function.name === 'read_file');
  assert.equal(parameters.properties.machine, undefined);
  const serious = await does({ command: 'rm made', folder: "~/it's" }, () => ada.no());
  assert.equal(serious.card.exact, "cd ~/'it'\\''s' || exit 1\nrm made");
  assert.deepEqual([serious.card.serious, serious.card.warning], [true, 'This can delete files.']);
  assert.ok(existsSync(join(there, 'made')));
  // The card names private places there as it does here, although nobody can look at the files.
  for (const [command, places] of [['echo key >> ~/.ssh/authorized_keys', 'a private place: ~/.ssh/authorized_keys'], ['cat /etc/shadow', 'a private place: /etc/shadow'], ['cat .bashrc /home/ada/.netrc', '2 private places: .bashrc and /home/ada/.netrc'], ['ls made > /dev/null; du -sh /srv/media', undefined]]) {
    const { card: { warning } } = await does({ command }, () => ada.no());
    assert.equal(warning, places && `This command touches ${places}.`, command);
  }
  assert.match((await does({ command: 'sh -c "exit 3"' }, () => ada.yes())).text, /Exit code: 3[^]*ended with an error/);
  // Nothing of the person who runs this server is used: no agent, no settings, no password.
  const calls = readFileSync(join(there, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(([name]) => name === 'ssh');
  for (const args of calls) for (const wanted of ['BatchMode=yes', 'StrictHostKeyChecking=yes', 'IdentitiesOnly=yes', 'IdentityAgent=none', 'PasswordAuthentication=no', 'ForwardAgent=no', '/dev/null', '--']) assert.ok(args.includes(wanted), wanted);
});

test('"Always allow" counts for that machine only', { skip }, async () => {
  assert.equal((await does({ command: 'uptime' }, () => ada.yes('always'))).card.always, 'Always allow this');
  assert.match(world.parts.allow.list()[0].label, /^uptime on nas$/);
  assert.equal((await does({ command: 'uptime' })).card, undefined);
  ai.script.push({ calls: [['run_command', { why: 'To see', command: 'uptime' }]] }, { text: 'Done.' });
  ada.say('Go.');
  assert.equal((await ada.no()).title, 'Run a command on Test PC?', 'here it asks');
  await ada.until('done');
});

test('off, broken in the middle, another key, and no longer let in', { skip }, async () => {
  state('off');
  const off = await does({ command: 'touch off' }, () => ada.yes());
  assert.match(off.text, /nas is offline\. Nothing was done there\./);
  const row = () => world.parts.machines.list({ deviceId: 'nobody' })[1];
  assert.deepEqual([row().here, row().problem], [false, undefined], 'the list does not say that it is there');
  assert.equal(off.step, 'nas is offline. Nothing was done there.');
  state('breaks');
  const { text: broke, step } = await does({ command: `touch broke\n# ${'long '.repeat(20)}` }, () => ada.yes());
  assert.equal(step, `The line to nas broke. Part of it may have happened. Cut off: touch broke # ${'long '.repeat(13)}l...`);
  assert.match(broke, /The line to nas broke\. Part of it may have happened\./);
  assert.doesNotMatch(broke, /did not happen/);
  assert.equal(row().here, true, 'it answered again');
  assert.ok(existsSync(join(there, 'broke')));
  state('');
  const right = readFileSync(join(there, 'host.key'), 'utf8');
  writeFileSync(join(there, 'host.key'), hostKey());
  assert.match((await does({ command: 'touch other' }, () => ada.yes())).text, /Nothing was done there\. The key of nas is not the one that the person compared/);
  assert.match(row().problem, /^The key of nas is not the one that you compared/);
  writeFileSync(join(there, 'host.key'), right);
  writeFileSync(join(there, 'authorized_keys'), '');
  assert.match((await does({ command: 'touch other' }, () => ada.yes())).text, /Nothing was done there\. nas does not let Beeko in any more/);
  assert.match(row().problem, /^nas does not let Beeko in any more/);
  assert.equal(existsSync(join(there, 'other')), false);
  const secret = readFileSync(join(world.folder, 'ssh', 'key'), 'utf8');
  assert.ok(!JSON.stringify(ai.calls.map(({ body }) => body)).includes(secret.split('\n')[2]));
  ada.send({ type: 'setMachine', id: world.parts.machines.all()[0].id, remove: true });
  await until(() => !world.parts.machines.all().length);
  assert.equal(readFileSync(join(world.folder, 'ssh', 'known_hosts'), 'utf8').trim(), '', 'a removed machine is forgotten');
});
