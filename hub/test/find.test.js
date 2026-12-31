// Finding the servers of a mail address: large providers, addresses of a company behind them, the name service, and what a provider says in its own paper. Nothing here reaches the outside.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { findServers, placeIn } from '../src/connect/find.js';
import { fakeAI, readyPhone, startHub, testNet } from './helpers.js';

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref());
const outside = { resolve: (host, options, done) => done(null, [{ address: host.startsWith('home.') ? '192.168.1.5' : '93.184.216.34', family: 4 }]), allowed: (ip) => !ip.startsWith('192.168.') };
/** A name service and web pages that a test writes down. asked: all that went to the outside. */
function world({ mx = {}, srv = {}, papers = {}, ...more } = {}) {
  const asked = [], look = (list) => async (name) => { asked.push(name); if (!list[name]) throw Object.assign(new Error('queryMx ENOTFOUND'), { code: 'ENOTFOUND' }); return list[name]; };
  return { asked, net: { ...outside, dns: { resolveMx: look(mx), resolveSrv: look(srv) }, ask: async (where) => { asked.push(where); return papers[where] === undefined ? { status: 404, text: '' } : { status: 200, text: papers[where] }; }, ...more } };
}
const mail = (address, net) => findServers({ kind: 'mail', address }, { net }), calendar = (address, net) => findServers({ kind: 'calendar', address }, { net });
const paper = ({ imap = 'imap.host.example', smtp = 'smtp.host.example', way = 'SSL', user = '%EMAILADDRESS%', sign = 'password-cleartext' } = {}) => `<?xml version="1.0"?><clientConfig version="1.1"><emailProvider id="x">
  <incomingServer type="pop3"><hostname>pop.host.example</hostname><port>995</port><socketType>SSL</socketType><username>${user}</username><authentication>${sign}</authentication></incomingServer>
  <incomingServer type="imap"><hostname>plain.host.example</hostname><port>143</port><socketType>plain</socketType><username>${user}</username><authentication>${sign}</authentication></incomingServer>
  <incomingServer type="imap"><hostname>${imap}</hostname><port>993</port><socketType>${way}</socketType><username>${user}</username><authentication>${sign}</authentication></incomingServer>
  <outgoingServer type="smtp"><hostname>${smtp}</hostname><port>587</port><socketType>STARTTLS</socketType><username>${user}</username><authentication>${sign}</authentication></outgoingServer></emailProvider></clientConfig>`;

test('Large providers are known without asking anybody, with the place where the password is made', async () => {
  const { net, asked } = world();
  for (const [address, imap, smtp, page] of [
    ['ada@yahoo.co.uk', 'imap.mail.yahoo.com:993', 'smtp.mail.yahoo.com:465', 'login.yahoo.com/account/security'], ['ada@gmx.de', 'imap.gmx.net:993', 'mail.gmx.net:465'], ['ada@web.de', 'imap.web.de:993', 'smtp.web.de:587'],
    ['ada@t-online.de', 'secureimap.t-online.de:993', 'securesmtp.t-online.de:465', 'email.t-online.de'], ['Ada@GMAIL.com', 'imap.gmail.com:993', 'smtp.gmail.com:465', 'myaccount.google.com/apppasswords'], ['ada@icloud.com', 'imap.mail.me.com:993', 'smtp.mail.me.com:587', 'account.apple.com'],
  ]) {
    const found = await mail(address, net); assert.deepEqual([found.way, found.imap, found.smtp, found.page], ['found', imap, smtp, page], address);
    if (page) assert.ok(found.says.includes(page), 'the page stands in the sentence, so the app can make a link of it');
  }
  assert.deepEqual([(await calendar('ada@gmx.de', net)).server, (await calendar('ada@icloud.com', net)).server], ['https://caldav.gmx.net', 'https://caldav.icloud.com']);
  assert.deepEqual(asked, []);
});

test('An address of a company says by its mail server where it lives. What takes no password is said honestly', async () => {
  const { net, asked } = world({ mx: {
    'shop.example': [{ priority: 5, exchange: 'alt1.aspmx.l.google.com' }, { priority: 1, exchange: 'ASPMX.L.GOOGLE.COM.' }], 'firm.example': [{ priority: 0, exchange: 'firm-example.mail.protection.outlook.com' }],
    'private.example': [{ priority: 10, exchange: 'mail.protonmail.ch' }], 'studio.example': [{ priority: 10, exchange: 'mx01.mail.icloud.com' }], 'fake.example': [{ priority: 10, exchange: 'google.com.evil.example' }],
  } });
  const shop = await mail('ada@shop.example', net); assert.deepEqual([shop.way, shop.name, shop.imap, shop.app, shop.page], ['found', 'Gmail', 'imap.gmail.com:993', true, 'myaccount.google.com/apppasswords']);
  assert.deepEqual(await mail('ada@firm.example', net), { way: 'closed', name: 'Microsoft', says: 'Microsoft accepts no password here. Beeko cannot connect this mailbox yet.' });
  assert.deepEqual([await mail('ada@private.example', net), await mail('ada@proton.me', net)].map(({ way, says }) => [way, says]), Array(2).fill(['closed', 'Proton gives mail only to its own apps. Beeko cannot connect this mailbox.']));
  assert.equal((await mail('ada@studio.example', net)).imap, 'imap.mail.me.com:993');
  assert.equal((await mail('ada@fake.example', net)).way, 'none');
  assert.deepEqual([(await calendar('ada@shop.example', net)).says, (await calendar('ada@studio.example', net)).server], ['Google accepts no password for calendars. Beeko cannot connect this calendar yet.', 'https://caldav.icloud.com']);
  assert.ok(!asked.join(' ').includes('ada'), 'only the part behind the @ goes out');
});

test('The name service and the paper of the provider name the servers, and only encrypted ones count', async () => {
  const srv = { '_imaps._tcp.own.example': [{ name: 'later.own.example', port: 993, priority: 20, weight: 0 }, { name: 'Mail.own.example', port: 993, priority: 10, weight: 0 }], '_submission._tcp.own.example': [{ name: 'mail.own.example', port: 587, priority: 0, weight: 0 }], '_caldavs._tcp.own.example': [{ name: 'dav.own.example', port: 443, priority: 0, weight: 0 }], '_imaps._tcp.none.example': [{ name: '', port: 0, priority: 0, weight: 0 }] };
  const one = world({ srv, mx: { 'club.example': [{ priority: 1, exchange: 'mx3.bighost.example' }] }, papers: { 'https://autoconfig.paper.example/mail/config-v1.1.xml': paper({ user: '%EMAILLOCALPART%' }), 'https://autoconfig.thunderbird.net/v1.1/bighost.example': paper({ way: 'STARTTLS' }), 'https://autoconfig.sign.example/mail/config-v1.1.xml': paper({ sign: 'OAuth2' }), 'https://autoconfig.number.example/mail/config-v1.1.xml': paper({ imap: '10.0.0.1' }), 'https://autoconfig.home.example/mail/config-v1.1.xml': paper({ imap: 'home.host.example' }) } });
  assert.deepEqual(await mail('ada@own.example', one.net), { way: 'found', imap: 'mail.own.example:993', smtp: 'mail.own.example:587' });
  assert.deepEqual(await calendar('ada@own.example', one.net), { way: 'found', server: 'https://dav.own.example' });
  assert.deepEqual(await mail('ada@paper.example', one.net), { way: 'found', imap: 'imap.host.example:993', smtp: 'smtp.host.example:587', user: 'ada' });
  assert.deepEqual(await mail('ada@club.example', one.net), { way: 'found', imap: 'imap.host.example:993', smtp: 'smtp.host.example:587' });
  assert.deepEqual(await mail('ada@sign.example', one.net), { way: 'closed', says: 'Your mail provider accepts no password here. Beeko cannot connect this mailbox yet.' });
  assert.equal((await mail('ada@number.example', one.net)).way, 'none', 'nobody can look at a number and know whose it is');
  assert.deepEqual(await mail('ada@home.example', one.net), { way: 'none', imap: 'home.host.example:993', smtp: 'smtp.host.example:587' }, 'into the home network only when the person says so');
  assert.equal((await mail('ada@none.example', one.net)).way, 'none');
  assert.ok(!one.asked.join(' ').includes('ada'));
  assert.equal(placeIn('<incomingServer type="imap"><hostname>a.example</hostname><port>143</port><socketType>plain</socketType></incomingServer>', 'incomingServer', 'imap'), null);
});

test('A paper that never ends or a name service that never answers holds nobody up', async (t) => {
  const awake = setInterval(() => {}, 100); t.after(() => clearInterval(awake)); // The limit alone does not keep a program running.
  const never = () => new Promise(() => {}), { net } = world({ ask: never, dns: { resolveMx: never, resolveSrv: never }, patience: 300 }), from = Date.now();
  assert.deepEqual(await mail('ada@slow.example', net), { way: 'none' }); assert.ok(Date.now() - from < 2000);
  const long = `<clientConfig>${'<incomingServer type="imap">'.repeat(7000)}${'<hostname>'.repeat(5000)}`, start = Date.now(); placeIn(long, 'incomingServer', 'imap'); assert.ok(Date.now() - start < 1000);
});

test('The phone asks the hub, and a mailbox of an unknown name needs no servers from the person', async (t) => {
  const ai = await fakeAI(), hub = await startHub({ net: { ...testNet, dns: { resolveMx: async (domain) => (domain === 'shop.test' ? [{ priority: 1, exchange: 'aspmx.l.google.com' }] : domain === 'firm.test' ? [{ priority: 1, exchange: 'x.mail.protection.outlook.com' }] : []), resolveSrv: async (name) => (/own\.test$/.test(name) ? [{ name: 'mail.own.test', port: 1, priority: 0, weight: 0 }] : []) } } }), one = await readyPhone(hub, ai);
  t.after(() => { one.close(); hub.close(); ai.close(); });
  one.send({ type: 'findServers', kind: 'mail', address: 'ada@shop.test' }); const { type, ...found } = await one.until('servers'); assert.deepEqual([found.address, found.way, found.app, found.imap], ['ada@shop.test', 'found', true, 'imap.gmail.com:993']);
  const failed = async (wanted) => { one.send({ type: 'setConnection', kind: 'mail', ...wanted }); return (await one.until('settingsError')).error; };
  assert.equal(await failed({ address: 'ada@firm.test', password: 'x' }), 'Microsoft accepts no password here. Beeko cannot connect this mailbox yet.');
  assert.match(await failed({ address: 'ada@own.test', password: 'x' }), /^mail\.own\.test (did not answer|offers)/);
  assert.equal(await failed({ address: 'ada@shop.test' }), 'Enter the app password.');
});
