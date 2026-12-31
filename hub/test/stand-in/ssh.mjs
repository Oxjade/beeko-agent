#!/usr/bin/env node
// Pretends to be ssh and ssh-keyscan, because this machine has neither. The "machine" is a folder: its keys are checked as a real one does, and commands run in it.
// It writes to the file behind -E what the real ssh writes there, as far as Beeko reads it.
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

const world = process.env.PRETEND_SSH, args = process.argv.slice(2), read = (name) => (existsSync(`${world}/${name}`) ? readFileSync(`${world}/${name}`, 'utf8').trim() : '');
appendFileSync(`${world}/calls`, `${JSON.stringify([basename(process.argv[1]), ...args])}\n`);
const after = (flag) => args[args.indexOf(flag) + 1], state = read('state');
if (basename(process.argv[1]) === 'ssh-keyscan') {
  if (state === 'off') process.exit(1);
  console.log(`# ${args.at(-1)}:${after('-p')} SSH-2.0-OpenSSH_9.6\n${after('-p') === '22' ? args.at(-1) : `[${args.at(-1)}]:${after('-p')}`} ssh-ed25519 ${read('host.key')}`);
  process.exit(0);
}
const set = Object.fromEntries(args.flatMap((one, at) => (args[at - 1] === '-o' ? [one.split(/=(.*)/s)] : []))), say = (text) => appendFileSync(after('-E'), `${text}\r\n`), fail = (text) => { say(text); process.exit(255); };
const [login, command] = args.slice(args.indexOf('--') + 1), [, host] = login.split('@');
say('debug1: OpenSSH_9.6p1');
if (state === 'off') fail(`ssh: connect to host ${host} port ${after('-p')}: No route to host`);
const place = after('-p') === '22' ? host : `[${host}]:${after('-p')}`;
if (set.StrictHostKeyChecking !== 'yes' || !readFileSync(set.UserKnownHostsFile.replaceAll('"', ''), 'utf8').split('\n').includes(`${place} ssh-ed25519 ${read('host.key')}`)) fail('Host key verification failed.');
if ((statSync(after('-i')).mode & 0o077) !== 0) fail('WARNING: UNPROTECTED PRIVATE KEY FILE!');
// The key file is taken apart by its own rules, so a wrong one would not pass.
const file = Buffer.from(readFileSync(after('-i'), 'utf8').split('\n').slice(1, -2).join(''), 'base64'), take = (bytes, at) => { const size = bytes.readUInt32BE(at); return [bytes.subarray(at + 4, at + 4 + size), at + 4 + size]; };
let at = 15; const parts = [];
for (let i = 0; i < 3; i++) { const [part, next] = take(file, at); parts.push(part.toString()); at = next; }
const [open, next] = take(file, at + 4), [inside] = take(file, next);
let to = 8; const own = [];
for (let i = 0; i < 4; i++) { const [part, then] = take(inside, to); own.push(part); to = then; }
const made = createPublicKey(createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), own[2].subarray(0, 32)]), format: 'der', type: 'pkcs8' })).export({ format: 'jwk' }).x;
if (file.subarray(0, 15).toString() !== 'openssh-key-v1\0' || parts.join() !== 'none,none,' || !inside.subarray(0, 4).equals(inside.subarray(4, 8)) || inside.length % 8 || Buffer.from(made, 'base64url').compare(own[1])) fail('Load key: error in libcrypto');
if (!read('authorized_keys').includes(open.toString('base64'))) fail(`${login}: Permission denied (publickey).`);
say(`Authenticated to ${host} ([127.0.0.1]:${after('-p')}) using "publickey".`);
say(`debug1: Sending command: ${command}`);
if (state === 'breaks') { spawnSync('sh', ['-c', command], { cwd: world, stdio: 'ignore' }); fail(`Timeout, server ${host} not responding.`); }
const { status } = spawnSync('sh', ['-c', command], { cwd: world, stdio: ['ignore', 'inherit', 'inherit'] });
say(`debug1: Exit status ${status}`);
process.exit(status);
