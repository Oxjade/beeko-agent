// Reading the settings, telling addresses apart, and names for the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersTo, ownPage } from '../src/hosts.js';
import { called, serverName } from '../src/name.js';
import { addressesOf, isNear, isOpen, vpnOf } from '../src/network.js';
import { chosen, clientOf, groupOf, isLink, isLoopback, isPrivate, leadsTo, listensOn, trustedIn, WrongSetting } from '../src/way.js';
import { at, LOOP } from './net-helpers.js';

test('BEEKO_URL and BEEKO_ADDRESS', () => {
  assert.deepEqual(chosen({ url: ' https://Agent.Example.test/ ' }), { mode: 'url', origin: 'https://agent.example.test', host: 'agent.example.test' });
  assert.deepEqual(chosen({ address: 'https://a.example:8443' }), { mode: 'url', origin: 'https://a.example:8443', host: 'a.example:8443' }); // The wrong name, but clear.
  assert.deepEqual([chosen({}), chosen({ url: '', address: ' ' })], [null, null]);
  for (const [address, name] of [['100.101.102.103', '100.101.102.103'], ['[fd7a:115c::1]', 'fd7a:115c::1'], ['fd7a:115c::1', 'fd7a:115c::1'], ['Atlas.Tail1.ts.net', 'atlas.tail1.ts.net'], ['atlas', 'atlas']]) assert.deepEqual(chosen({ address }), { mode: 'address', name });
  for (const bad of [
    { url: 'http://a.example' }, { url: 'a.example' }, { url: 'https://u:p@a.example' }, { url: 'https://a.example/?x' }, { url: 'https://a.example/#x' }, { url: 'https://a.example/beeko' }, { url: 'https://a.example//b.example' },
    { url: 'https://a.example', address: '10.0.0.1' }, { address: '203.0.113.10' }, { address: '::ffff:203.0.113.10' }, { address: '2a01:4f8::1' }, { address: '[2a01:4f8::1]' }, { address: 'http://10.0.0.1' }, { address: '10.0.0.1:4747' },
    { address: 'a b' }, { address: '-x' }, { address: '010.0.0.1' }, { address: '10.0.0' }, { address: '169.254.169.254' }, { address: 'fe80::1' }, { address: '0.0.0.0' }, { address: '::' }, { address: 'x\nBEEKO_LISTEN=all' }, { address: '$(id)' },
  ]) assert.throws(() => chosen(bad), WrongSetting, JSON.stringify(bad));
});

test('BEEKO_LISTEN and BEEKO_PROXY', () => {
  assert.deepEqual([listensOn(), listensOn(' all '), listensOn('10.0.0.5, [fd7a::1],')], [[], 'all', ['10.0.0.5', 'fd7a::1']]);
  assert.deepEqual(['127.0.0.1', '::1', '::ffff:127.0.0.1', '172.18.0.1', ''].map((one) => trustedIn().has(one)), [true, true, true, false, false]);
  assert.deepEqual(['127.0.0.1', '172.18.0.1', '203.0.113.5'].map((one) => trustedIn('', true).has(one)), [true, true, false]);
  assert.deepEqual(['10.0.0.5', '172.18.3.4', '127.0.0.1'].map((one) => trustedIn('10.0.0.5, 172.18.0.0/16').has(one)), [true, true, false]);
  for (const bad of ['nonsense', '10.0.0.0/33', '10.0.0.0/x', '0.0.0.0/0', '::/0', '10.0.0.0/', '10.0.0']) assert.throws(() => trustedIn(bad), WrongSetting, bad);
  for (const bad of ['eth0', 'ALL', '10.0.0.5:80', '*']) assert.throws(() => listensOn(bad), WrongSetting, bad);
});

test('where a name leads', async () => {
  const names = { good: ['100.101.102.103', 'fd7a::1'], link: ['fe80::1', '192.168.1.5'], open: ['203.0.113.10'], both: ['10.0.0.1', '2a01::1'], self: ['127.0.1.1'] };
  const lookup = async (name) => { if (!names[name]) throw new Error('ENOTFOUND'); return names[name]; };
  assert.deepEqual(await Promise.all(['good', 'link', 'gone', '10.0.0.9'].map((name) => leadsTo(name, lookup))), [['100.101.102.103', 'fd7a::1'], ['192.168.1.5'], [], ['10.0.0.9']]);
  for (const name of ['open', 'both', 'self']) await assert.rejects(leadsTo(name, lookup), WrongSetting, name);
});

test('private, public and no address at all', () => {
  for (const [address, is] of [['10.1.2.3', true], ['172.31.0.1', true], ['172.32.0.1', false], ['100.127.255.255', true], ['100.128.0.1', false], ['::ffff:203.0.113.10', false], ['::ffff:192.168.1.4', true], ['::ffff:c0a8:104', true],
    ['fd7a:115c::1', true], ['2a01::1', false], ['169.254.1.1', false], ['fe80::1%eth0', false], ['0.0.0.0', false], ['::', false], ['', false], ['nonsense', false], [undefined, false], ['%eth0', false]]) assert.equal(isPrivate(address), is, String(address));
  assert.deepEqual([isLink('169.254.1.1'), isLink('fe80::1%eth0'), isLink('10.0.0.1'), isLoopback('::1'), isLoopback(undefined)], [true, true, false, true, false]);
  assert.deepEqual([undefined, null, '', '%eth0', 'nonsense', '1.2.3.4', '::ffff:1.2.3.4', 'fe80::1%eth0', '2a01:4f8:0001:2::1'].map(groupOf), ['', '', '', '', '', '1.2.3.4', '1.2.3.4', 'fe80:0:0:0::/64', '2a01:4f8:1:2::/64']);
  assert.equal(groupOf('2a01:4f8:1:2:3:4:5:6'), groupOf('2a01:4f8:0001:2::1'));
  assert.notEqual(groupOf('2a01:4f8:1:3::1'), groupOf('2a01:4f8:1:2::1'));
});

test('who is at the other end of a proxy', () => {
  const from = (peer, header, trusted = trustedIn()) => clientOf({ socket: { remoteAddress: peer }, headers: header === undefined ? {} : { 'x-forwarded-for': header } }, trusted);
  assert.equal(from('203.0.113.66', '10.0.0.1'), '203.0.113.66'); // Not a proxy, so its header is nothing.
  assert.deepEqual([from('127.0.0.1'), from('127.0.0.1', undefined, null), from('127.0.0.1', '203.0.113.66', null), from(undefined)], ['proxy', 'here', 'here', '']);
  assert.equal(from('::ffff:127.0.0.1', '203.0.113.66'), '203.0.113.66');
  assert.equal(from('127.0.0.1', '1.1.1.1, 203.0.113.66'), '203.0.113.66'); // The first one is made up.
  assert.equal(from('127.0.0.1', '203.0.113.66, 127.0.0.1'), '203.0.113.66');
  assert.deepEqual(['x'.repeat(9000), '203.0.113.66, <b>', '', ','].map((header) => from('127.0.0.1', header)), ['proxy', 'proxy', 'proxy', 'proxy']);
  assert.deepEqual([from('127.0.0.1', '203.0.113.66:5123'), from('127.0.0.1', '[2a01:4f8:1:2::9]:80')], ['203.0.113.66', '2a01:4f8:1:2::/64']);
});

test('what kind of network this is', () => {
  const home = { ...LOOP, eth0: [...at('192.168.1.20'), ...at('2a02:8:1:2::5'), ...at('fe80::5')] };
  for (const [open, network] of [
    [true, { eth0: [...at('203.0.113.10'), ...at('10.19.0.5')] }], [true, { eth0: [...at('2a01:4f8::1'), ...at('fe80::1')] }], [true, { vmbr0: at('203.0.113.10') }], [false, home], [false, LOOP], [false, {}], [false, { eth0: at('172.31.5.4') }],
    [false, { enp3s0: at('192.168.1.20'), tailscale0: at('100.101.102.103'), docker0: at('172.17.0.1') }], [false, { eth0: [...at('169.254.3.4'), ...at('fe80::1')] }], [false, { eth0: undefined }],
  ]) assert.equal(isOpen({ ...LOOP, ...network }), open, JSON.stringify(network));
  assert.deepEqual(vpnOf({ ...LOOP, eth0: at('203.0.113.10'), tailscale0: [...at('100.101.102.103'), ...at('fd7a::1')], docker0: at('172.17.0.1'), wg0: at('10.8.0.1'), tun0: at('203.0.113.9') }).map((one) => one.address), ['100.101.102.103', '10.8.0.1']);
  assert.deepEqual(addressesOf({ ...LOOP, eth0: [...at('203.0.113.10'), ...at('10.19.0.5')] }, '203.0.113.10'), ['10.19.0.5']); // Never a public one.
  for (const [who, near] of [['192.168.1.7', true], ['::ffff:192.168.1.7', true], ['2a02:8:1:2:9:9:9:9', true], ['fe80::9%eth0', true], ['2a02:8:1:3::1', false], ['203.0.113.66', false], ['::ffff:203.0.113.66', false], ['169.254.169.254', false], ['', false], [undefined, false], ['%eth0', false], ['::', false]]) assert.equal(isNear(who, home), near, String(who));
});

test('names of the server, and the names it answers to', () => {
  assert.deepEqual([['', 'atlas.example.org'], ['', 'localhost'], ['', '4f1c2ab39d0e'], ['', 'ip-10-0-3-17.ec2.internal'], ['', '12345'], [' my\nbox ', 'x'], [undefined, 'studio.local']].map(([given, host]) => serverName(given, host)), ['atlas', '', '', '', '', 'my box', 'studio']);
  assert.deepEqual([called(''), called('', true), called('atlas', true)], ['your server', 'Your server', 'atlas']);
  const own = ['', 'agent.example.test', undefined];
  for (const host of ['agent.example.test', 'AGENT.example.test:443', 'agent.example.test.', '127.0.0.1:4747', '[::1]:4747', '203.0.113.10', 'atlas', 'atlas.local:4747', 'atlas.tail1.ts.net', 'localhost']) assert.equal(answersTo(host, own), true, host);
  for (const host of [undefined, '', 'evil.example', 'agent.example.test.evil.example', 'evil.example:4747', 'a b', '<b>', 'xagent.example.test']) assert.equal(answersTo(host, own), false, String(host));
  const url = 'https://agent.example.test';
  for (const [origin, host, given, may] of [
    [url, 'agent.example.test', url, true], [url, '127.0.0.1:4747', url, true], [undefined, 'x', url, true], ['capacitor://localhost', 'x', url, true], ['https://evil.example', 'agent.example.test', url, false], ['null', '127.0.0.1:4747', url, false],
    ['http://127.0.0.1:4747', '127.0.0.1:4747', url, false], [`${url}.evil.example`, '127.0.0.1:4747', url, false], [`${url}:8443`, 'agent.example.test', url, false], ['http://agent.example.test', 'agent.example.test', url, false],
    ['http://192.168.1.5:4747', '192.168.1.5:4747', '', true], ['http://evil.example', '192.168.1.5:4747', '', false], ['http://192.168.1.5:8080', '192.168.1.5:4747', '', false],
  ]) assert.equal(ownPage({ origin, host }, given), may, `${origin} at ${host}`);
});
