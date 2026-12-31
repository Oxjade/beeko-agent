// Machines where nothing of Beeko can be installed. Beeko signs in there with the program ssh of this server and a key of its own, never with a password, and only runs commands.
// It knows each machine by the key that the person compared once, in a list of its own. The keys and settings of whoever runs this server are never used.
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomId } from '../../../shared/protocol.js';
import { closedThere, commandRule, touches, warnings } from '../allow.js';
import { PlainError } from '../checks.js';
import { called } from '../name.js';
import { readText, writePrivate } from '../store.js';
import { machineName } from './joined.js';

/** @typedef {import('./machines.js').Machine} Machine */

const COMMAND_SECONDS = 120, SIGN_IN_SECONDS = 20, MOST_OUTPUT = 200_000, KINDS = ['ssh-ed25519', 'ecdsa-sha2-nistp256', 'rsa-sha2-512', 'ssh-rsa'];
const NOWHERE = process.platform === 'win32' ? 'NUL' : '/dev/null';
const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

/** "ada@192.168.1.20", with a port behind a colon when it is another one than 22. */
function addressOf(text) {
  const [, user, host, port = '22'] = /^([A-Za-z0-9_][\w.-]{0,31})@([A-Za-z0-9](?:[A-Za-z0-9.-]{0,252}[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(text.trim()) ?? [];
  if (!user || port < 1 || port > 65_535) throw new PlainError('Write it like ada@192.168.1.20, with the name you sign in with there.');
  return { login: `${user}@${host}`, user, host, port: Number(port) };
}
const known = ({ host, port }) => (port === 22 ? host : `[${host}]:${port}`);

/** A text with its length before it, as SSH writes everything. */
const part = (value) => { const bytes = Buffer.from(value), size = Buffer.alloc(4); size.writeUInt32BE(bytes.length); return Buffer.concat([size, bytes]); };
/** A new key in the form that ssh reads. Not made with ssh-keygen, because some systems have ssh without it. */
function newKey() {
  const { d, x } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' }), [secret, open] = [d, x].map((text) => Buffer.from(text, 'base64url'));
  const whole = Buffer.concat([part('ssh-ed25519'), part(open)]), twice = randomBytes(4), one = Buffer.alloc(4, 0);
  one.writeUInt32BE(1);
  let inside = Buffer.concat([twice, twice, whole, part(Buffer.concat([secret, open])), part('beeko')]);
  for (let fill = 1; inside.length % 8; fill++) inside = Buffer.concat([inside, Buffer.from([fill])]);
  const file = Buffer.concat([Buffer.from('openssh-key-v1\0'), part('none'), part('none'), part(''), one, part(whole), part(inside)]);
  return { file: `-----BEGIN OPENSSH PRIVATE KEY-----\n${file.toString('base64').match(/.{1,70}/g).join('\n')}\n-----END OPENSSH PRIVATE KEY-----\n`, open: `ssh-ed25519 ${whole.toString('base64')} beeko\n` };
}

/** Starts a program without a shell. started: whether it is there at all. @returns {Promise<{ code: number|null, output: string, ended: 'done'|'timeout'|'stopped' }>} */
function start(program, args, { signal, seconds }) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '', ended = 'done';
    const stop = (how) => () => { ended = how; child.kill('SIGKILL'); };
    const timer = setTimeout(stop('timeout'), seconds * 1000), stopped = stop('stopped');
    signal?.addEventListener('abort', stopped, { once: true });
    if (signal?.aborted) stopped();
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { if (output.length < MOST_OUTPUT) output += text; });
    const over = (then) => { clearTimeout(timer); signal?.removeEventListener('abort', stopped); then(); };
    child.on('error', (error) => over(() => reject(error))).on('close', (code) => over(() => resolve({ code, output: output.slice(0, MOST_OUTPUT), ended })));
  });
}

export class Ssh {
  /** @param {import('../server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }
  #path(name) { return this.parts.store.path('ssh', name); }
  /** What ssh is told each time. Nothing in here comes from the AI. log: what ssh itself says goes there, so that it can be told from the output of the command. */
  #args({ port }, log) {
    const set = {
      BatchMode: 'yes', StrictHostKeyChecking: 'yes', UserKnownHostsFile: `"${this.#path('known_hosts')}"`, GlobalKnownHostsFile: NOWHERE, UpdateHostKeys: 'no', IdentitiesOnly: 'yes', IdentityAgent: 'none',
      PreferredAuthentications: 'publickey', PasswordAuthentication: 'no', KbdInteractiveAuthentication: 'no', ForwardAgent: 'no', ForwardX11: 'no', ClearAllForwardings: 'yes', PermitLocalCommand: 'no', ControlMaster: 'no', ControlPath: 'none',
      ConnectTimeout: '8', ConnectionAttempts: '1', ServerAliveInterval: '4', ServerAliveCountMax: '2', LogLevel: 'DEBUG1',
    };
    return ['-F', NOWHERE, '-T', '-E', log, '-i', this.#path('key'), ...Object.entries(set).flatMap(([name, value]) => ['-o', `${name}=${value}`]), '-p', String(port)];
  }
  /** The key that Beeko shows. Made once. @returns {string} "ssh-ed25519 AAAA... beeko" */
  key() {
    if (!existsSync(this.#path('key')) || !existsSync(this.#path('key.pub'))) {
      mkdirSync(this.#path(''), { recursive: true, mode: 0o700 });
      const { file, open } = newKey();
      writePrivate(this.#path('key'), file);
      chmodSync(this.#path('key'), 0o600);
      writePrivate(this.#path('key.pub'), open);
    }
    return readFileSync(this.#path('key.pub'), 'utf8').trim();
  }
  secrets() { return [readText(this.#path('key'))?.split('\n').slice(1, -2).join('\n')]; }

  /** Asks a machine who it is. Without a fingerprint it only says what the person has to compare, and with the one that was compared it signs in.
   *  @param {string} text @param {string} [compared] @param {AbortSignal} [signal] @returns {Promise<{ command: string, fingerprint: string, machine?: undefined } | { machine: Partial<Machine> }>} */
  async meet(text, compared, signal) {
    const at = addressOf(text), here = called(this.parts.name);
    const found = await start('ssh-keyscan', ['-T', '6', '-p', String(at.port), '-t', 'ed25519,ecdsa,rsa', at.host], { signal, seconds: SIGN_IN_SECONDS }).catch((error) => {
      throw error.code === 'ENOENT' ? new PlainError(`There is no program ssh on ${here}. Install it there first. On Debian and Ubuntu it is called openssh-client.`) : error;
    });
    signal?.throwIfAborted();
    const keys = found.output.split('\n').map((row) => /^\S+ (ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d{3}) ([A-Za-z0-9+/]{40,}={0,2})\s*$/.exec(row)).filter(Boolean).map(([, kind, key]) => ({ kind, key }));
    const [best] = keys.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
    if (!best) throw new PlainError(`${at.host} does not answer on port ${at.port}. Check that it is on, that SSH runs there, and that ${here} is in its network or VPN.`);
    const fingerprint = `SHA256:${createHash('sha256').update(Buffer.from(best.key, 'base64')).digest('base64').replace(/=+$/, '')}`;
    if (!compared) return { fingerprint, command: `mkdir -p ~/.ssh && echo '${this.key()}' >> ~/.ssh/authorized_keys` };
    if (compared !== fingerprint) throw new PlainError(`${at.host} shows another fingerprint now than the one you compared. Somebody may stand in between. Start again, and compare it once more.`);
    const hostKey = `${known(at)} ${best.kind} ${best.key}`, machine = { ssh: at.login, port: at.port, hostKey };
    this.#remember(machine, true);
    const { begun, code, output, why } = await this.#run(machine, 'uname -s; uname -n', { signal, seconds: SIGN_IN_SECONDS });
    if (!begun || code !== 0) {
      this.forget(machine);
      throw new PlainError(/Permission denied/.test(why) ? `${at.host} does not let Beeko in as ${at.user} yet. Type the line there first, signed in as ${at.user}.` : `Beeko could not sign in as ${at.login}. ${why.split('\n').at(-1).slice(0, 160)}`.trim());
    }
    const [system = '', name = ''] = output.split('\n').map((row) => row.trim());
    return { machine: { ...machine, os: system === 'Darwin' ? 'mac' : 'linux', system: /^[\w ./-]{1,40}$/.test(system) ? (system === 'Darwin' ? 'macOS' : system) : '', name: /^(localhost)?$/.test(name) ? at.host : machineName(name.split('.')[0]) || at.host } };
  }
  /** The keys of the machines are written new each time, so that a removed one is gone from there too. */
  #remember(one, add) {
    const rows = (readText(this.#path('known_hosts')) ?? '').split('\n').filter((row) => row && row.split(' ')[0] !== one.hostKey.split(' ')[0]);
    writePrivate(this.#path('known_hosts'), [...rows, ...(add ? [one.hostKey] : []), ''].join('\n'));
  }
  forget(one) { this.#remember(one, false); }

  /** begun: whether the command was sent. why: what ssh itself said when it did not work. */
  async #run(one, command, { signal, seconds }) {
    const folder = this.#path(''), log = `${folder.length < 200 ? folder : tmpdir()}/log-${randomId(9)}`;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    try {
      const result = await start('ssh', [...this.#args(one, log), '--', one.ssh, command], { signal, seconds });
      const said = readText(log) ?? '', begun = /^debug1: Sending command: /m.test(said);
      return { ...result, begun, why: said.split('\n').filter((row) => row && !/^(debug\d|Authenticated to|Transferred|Bytes per second)/.test(row)).join('\n').trim(), over: result.ended === 'done' && result.code === 255 && !/debug1: Exit status 255/.test(said) };
    } finally { rmSync(log, { force: true }); }
  }

  /** The rule for a command there. It reads the words of the command as the one of this server does, but it cannot look at the files behind them. @param {Machine} one @param {string} name */
  rule(one, name, { command, folder, why }) {
    if (command.length > 2000) throw new PlainError('Not run. Too long to check on a phone.');
    if (command.includes('[hidden]')) throw new PlainError('Not run. "[hidden]" stands for a secret that Beeko does not show. The command would not hold the real value.');
    if (`${command}${folder}`.includes('\0')) throw new PlainError('Not run. The command holds a zero byte.');
    const [, home, rest] = /^(~\/?)?(.*)$/s.exec(folder ?? ''), whole = folder && folder !== '~' ? `cd ${home ? '~/' : ''}${quoted(rest)} || exit 1\n${command}` : command;
    const { nested, always, log, looks } = commandRule(command), risks = warnings(log ? '' : command, name);
    return {
      level: risks.length ? 'serious' : 'ask', same: whole, found: { command: whole, looks },
      card: {
        about: 'command', title: `Run a command on ${name}?`, exact: whole, machine: name, said: why,
        warning: [touches(closedThere(whole)), /\s{20}/.test(command) && 'It has a long gap in it. Read it to the end.', nested && 'This runs another command inside it.', ...risks].filter(Boolean).join(' ') || undefined,
      },
      ...(always && !risks.length && { always: { kind: 'command', values: [one.id, whole], command, label: `${whole} on ${name}`, button: 'Always allow this', from: `text on ${name}` } }),
    };
  }
  /** @param {Machine} one @param {string} name @param {string} command @param {AbortSignal} signal */
  async run(one, name, command, signal) {
    const { code, output, ended, begun, why, over } = await this.#run(one, command, { signal, seconds: COMMAND_SECONDS });
    const text = output.trimEnd() || '(no output)', may = `Part of it may have happened.`, away = `${name} is offline. Nothing was done there.`, broke = `The line to ${name} broke. ${may}`;
    if (!begun && ended === 'done') {
      if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/.test(why)) return { ok: false, trouble: `The key of ${name} is not the one that you compared, so Beeko does not go in. If SSH was set up again there, remove it and add it again.`, text: `Nothing was done there. The key of ${name} is not the one that the person compared. Either SSH was set up again there, or somebody stands in between. The person can remove ${name} under Connections and add it again.` };
      if (/Permission denied/.test(why)) return { ok: false, trouble: `${name} does not let Beeko in any more. Its key is no longer in the file ~/.ssh/authorized_keys there.`, text: `Nothing was done there. ${name} does not let Beeko in any more.` };
      if (code === 255) return { ok: false, text: away, done: away, offline: true };
    }
    if (ended === 'done' && over) return { ok: false, cut: true, text: `${broke}\n${text}`, done: broke };
    if (ended !== 'done') return { ok: false, text: `${ended === 'timeout' ? `Stopped after ${COMMAND_SECONDS} seconds.` : 'Stopped by the person.'} ${begun ? `${may} It may still be running on ${name}, because SSH does not end what it started.` : 'Nothing was done there.'}\n${text}` };
    return { ok: code === 0, text: `Exit code: ${code}\n${text}`, ...(code !== 0 && { note: 'The command ended with an error. Part of it may have happened. Check before you repeat it.' }) };
  }
}
