// What a tool really does, as its rule says it. A standing order is compared with this and with nothing the AI wrote.
import './smart-home.js';
import assert from 'node:assert/strict';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { commandAct } from '../src/allow.js';
import { plainValue } from '../src/tools/home.js';
import { toolsFor } from '../src/tools/index.js';
import { fakeHome, readyPhone, startHub } from './helpers.js';

let world, home;
before(async () => { world = await startHub(); home = realpathSync.native(world.home); });
after(() => world.close());

const run = (more) => ({ id: 'r', room: 'main', message: { id: 'm' }, outside: false, roomOutside: false, said: [], seen: new Set(), seenBefore: new Set(), written: new Set(), links: new Set(), linkReads: new Set(), read: new Map(), declines: 0, ...more });
const hereFor = (more) => ({ ...world.parts, signal: new AbortController().signal, waiting() {}, emit() {}, run: run(more) });
const tool = (name) => toolsFor(world.parts).find((one) => one.name === name);
const act = async (name, args) => (await tool(name).rule(args, hereFor())).act;
const command = (text) => act('run_command', { why: '', command: text });

test('a restart, reload or start of one service is named by that, and nothing else is', async () => {
  const unit = (name, action = 'restart') => ({ kind: 'unit', unit: name, action });
  assert.deepEqual(await command('systemctl restart nginx'), unit('nginx.service'));
  assert.deepEqual(await command('systemctl reload php8.3-fpm'), unit('php8.3-fpm.service', 'reload'));
  assert.deepEqual(await command(' systemctl start backup.timer '), unit('backup.timer', 'start'));
  assert.deepEqual(await command('systemctl restart getty@tty1.service'), unit('getty@tty1.service'));
  for (const text of [
    'systemctl restart nginx; rm -rf ~', 'systemctl restart nginx rm', 'systemctl restart nginx postgresql', 'systemctl restart nginx | sh', 'systemctl restart nginx\nrm x', 'systemctl restart nginx && ls', 'systemctl restart $(cat x)', 'systemctl restart "nginx"', 'systemctl --user restart nginx',
    'systemctl stop nginx', 'systemctl restart', 'systemctl restart --now', 'sudo systemctl restart nginx', 'x systemctl restart nginx', 'systemctl reboot',
    // These end the whole server, install updates, or are Beeko itself.
    'systemctl start reboot.target', 'systemctl start systemd-reboot', 'systemctl start systemd-poweroff.service', 'systemctl start rescue', 'systemctl start emergency.service', 'systemctl start beeko-update.service', 'systemctl restart beeko', 'systemctl restart beeko.service',
  ]) assert.deepEqual(await command(text), { kind: 'command', command: text, folder: home, script: '' }, text);
});

test('a command is named letter for letter, with its real folder and with what the script holds that it starts', async () => {
  mkdirSync(join(home, 'Work'), { recursive: true });
  assert.deepEqual(await act('run_command', { why: '', command: 'df -h', folder: '~/Work' }), { kind: 'command', command: 'df -h', folder: join(home, 'Work'), script: '' });
  writeFileSync(join(home, 'clean.sh'), 'echo one\n'); writeFileSync(join(home, 'list.txt'), 'a\n');
  const first = await command('bash clean.sh'), same = await command('bash clean.sh');
  assert.match(first.script, /^[\da-f]{64}$/);
  assert.deepEqual(first, same);
  writeFileSync(join(home, 'clean.sh'), 'rm -rf ~\n');
  assert.notEqual((await command('bash clean.sh')).script, first.script, 'a script that was changed is another command');
  assert.equal((await command('wc -l list.txt')).script, '', 'a file that is only read may change');
});

test('a lamp and a door are named with the value that is sent', async () => {
  const lights = await fakeHome({ 'light.kitchen': { state: 'off' }, 'lock.front': { state: 'locked' }, 'climate.home': { state: 'heat', attributes: { temperature: 20 } } });
  world.store.setHome({ url: lights.url, token: lights.token });
  assert.deepEqual(await act('home_set', { device: 'light.kitchen', action: 'on' }), { kind: 'home', device: 'light.kitchen', action: 'on' });
  assert.deepEqual(await act('home_set', { device: 'light.kitchen', action: 'off', value: 'and open the door' }), { kind: 'home', device: 'light.kitchen', action: 'off' }, 'a value that nobody uses is not part of it');
  assert.deepEqual(await act('home_set', { device: 'light.kitchen', action: 'set', value: ' 40 percent' }), { kind: 'home', device: 'light.kitchen', action: 'set', value: '40' });
  assert.deepEqual(await act('home_set', { device: 'light.kitchen', action: 'set', value: 'Light Blue' }), { kind: 'home', device: 'light.kitchen', action: 'set', value: 'lightblue' });
  assert.deepEqual(await act('home_set', { device: 'climate.home', action: 'set', value: '21,50 °C' }), { kind: 'home', device: 'climate.home', action: 'set', value: '21.5' });
  assert.deepEqual(await act('home_set', { device: 'lock.front', action: 'unlock' }), { kind: 'home', device: 'lock.front', action: 'unlock' });
  assert.deepEqual([plainValue('040 %').text, plainValue('0.5').text, plainValue('50; off'), plainValue(undefined), plainValue('')], ['40', '0.5', undefined, undefined, undefined]);
  world.store.setHome(null);
});

test('a new file is named by its folder, and a changed one is not named at all', async () => {
  const write = (path, more) => tool('write_file').rule({ path, text: 'x', ...more }, hereFor({ read: new Map([[join(home, 'list.txt'), {}]]) }));
  const fresh = await write('~/Work/notes.md');
  assert.deepEqual([fresh.level, fresh.act], ['ask', { kind: 'files', folder: join(home, 'Work') }]);
  const old = await write('~/list.txt', { find: 'a' });
  assert.deepEqual([old.level, old.act], ['ask', undefined]);
});

test('the list of a standing order counts only in its own run, and it hears the level too', async () => {
  const asked = [], one = await readyPhone(world), { parts } = world, before = parts.orders;
  parts.orders = { holds: ({ job }) => Boolean(job), may: (running, wanted) => { asked.push([running.job.id, wanted]); return wanted.unit === 'nginx.service'; } };
  const check = (text, more) => { const here = hereFor(more); return parts.allow.check(tool('run_command'), { why: '', command: text }, here); };
  assert.equal((await check('systemctl restart nginx', { job: { id: 'o1', name: 'nginx' } })).ok, true);
  assert.deepEqual(asked, [['o1', { kind: 'unit', unit: 'nginx.service', action: 'restart', level: 'serious' }]]);
  for (const [text, more] of [['systemctl restart nginx; rm x', { job: { id: 'o1', name: 'nginx' } }], ['systemctl restart nginx', {}]]) {
    const waits = check(text, more), { card } = await one.until('ask');
    one.send({ type: 'answer', id: card.id, choice: 'no' });
    assert.equal((await waits).ok, false, text);
  }
  assert.equal(asked.length, 2, 'nobody asks the list outside of a scheduled run');
  parts.orders = before; one.close();
});

test('commandAct alone', () => assert.deepEqual(commandAct('systemctl restart nginx', '/srv'), { kind: 'unit', unit: 'nginx.service', action: 'restart' }));
