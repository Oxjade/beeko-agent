// Loading the voice from a server that sends something else than expected. Small archives, made here, over real HTTP, unpacked in a process of its own.
// After each: no folder, nothing half done, no process.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { bytesFor, whyNot } from '../src/voice/pack.js';
import { voicePack } from '../src/voice/packs.js';

const STAND = fileURLToPath(new URL('./pack-stand.js', import.meta.url));
let server, base; const homes = [], files = new Map(), HALF = Symbol('half');
before(async () => {
  server = createServer((request, answer) => {
    const file = files.get(request.url), body = file?.[HALF] ?? file;
    if (!file) return answer.writeHead(404).end();
    answer.writeHead(200, { 'content-length': body.length });
    if (!file[HALF]) return answer.end(body);
    answer.write(body.subarray(0, body.length >> 1)); if (file.cut) setTimeout(() => answer.destroy(), 30); // Otherwise it stands still there, as on a bad line.
  }).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); for (const home of homes) rmSync(home, { recursive: true, force: true }); });

/** A tar with these entries: [name, text, type?]. Type 2 is a link, and text is where it leads. */
function tar(...entries) {
  const blocks = [];
  for (const [name, text, type = '0'] of entries) {
    const head = Buffer.alloc(512), body = Buffer.from(type === '0' ? text : '');
    head.write(name, 0); head.write('0000644\0', 100); head.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124); head.write('        ', 148); head.write(type, 156); if (type !== '0') head.write(text, 157); head.write('ustar\x0000', 257);
    head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148);
    blocks.push(head, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
const sumOf = (data) => createHash('sha256').update(data).digest('hex');
/** What pack.js would know about this file. sent: what the server sends instead of it. */
function offer(path, archive, into, { sent = archive } = {}) { files.set(path, sent); return { url: base + path, bytes: archive.length, algorithm: 'sha256', sum: sumOf(archive), hex: true, into, cut: 'package/' }; }
const program = () => offer('/program.tgz', tar(['package/index.js', 'exports.speak = 1;'], ['package/test_wavs/a.wav', 'not needed']), 'node_modules/program');
const voice = (entries, more) => offer('/voice.tgz', Array.isArray(entries) ? tar(...entries) : entries, 'pack', more);
const GOOD = [['package/voice.bin', 'v'.repeat(3000)], ['package/tts.json', '{}']];

/** Loads these parts into a new folder. The result: how it ended, and what is left. */
async function load(parts, { full = '', signal = new AbortController().signal, onpart = () => {} } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'beeko-pack-')), folder = join(home, 'voice'), kids = []; homes.push(home);
  const pack = voicePack(folder, { start: () => { const kid = fork(STAND, [folder, JSON.stringify(parts), full]); kids.push(kid); return kid; } });
  const error = await pack.load(onpart, signal).then(() => null, (problem) => problem);
  return { home, folder, error, pack, kid: kids[0] };
}
/** Nothing of it is left. */
function gone({ home, pack, kid }) { assert.deepEqual(readdirSync(home), []); assert.equal(pack.there(), false); assert.throws(() => process.kill(kid.pid, 0), { code: 'ESRCH' }); }

test('what is right is there as a whole, with the licence, and without what nobody needs', async () => {
  const seen = [], parts = [program(), voice(GOOD)], { home, folder, error, pack } = await load(parts, { onpart: (bytes) => seen.push(bytes) });
  assert.equal(error, null); assert.equal(pack.there(), true); assert.deepEqual(readdirSync(home), ['voice']); assert.equal(seen.at(-1), parts[0].bytes + parts[1].bytes);
  assert.deepEqual(readdirSync(join(folder, 'pack')).sort(), ['LICENSE-VOICE.txt', 'tts.json', 'voice.bin']); assert.equal(readFileSync(join(folder, 'pack', 'voice.bin'), 'utf8'), 'v'.repeat(3000));
  assert.deepEqual(readdirSync(join(folder, 'node_modules', 'program')), ['index.js']);
  assert.deepEqual(pack.damaged(), []);
  await pack.remove(); assert.deepEqual(readdirSync(home), []); await pack.remove(); // Somebody was quicker on another phone. It is gone, and that is what was asked for.
});
test('a file that is gone, too short or too long is found by its size', async () => {
  const { folder, pack } = await load([program(), voice(GOOD)]);
  appendFileSync(join(folder, 'pack', 'voice.bin'), 'x'); assert.deepEqual(pack.damaged(), ['pack/voice.bin']); writeFileSync(join(folder, 'pack', 'voice.bin'), 'v'.repeat(2999)); assert.deepEqual(pack.damaged(), ['pack/voice.bin']);
  writeFileSync(join(folder, 'pack', 'voice.bin'), 'v'.repeat(3000)); assert.deepEqual(pack.damaged(), []); rmSync(join(folder, 'node_modules', 'program', 'index.js')); assert.deepEqual(pack.damaged(), ['node_modules/program/index.js']); assert.equal(pack.there(), true);
  writeFileSync(join(folder, 'ready.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(folder, 'ready.json'), 'utf8')), files: undefined })); assert.deepEqual(pack.damaged(), [], 'one that was loaded before the sizes were written down');
});
for (const [name, kind, says, make] of [
  ['a file that was changed on the way', 'wrong', /checksum is wrong/, () => { const archive = tar(...GOOD), sent = Buffer.from(archive); sent[sent.length >> 1] ^= 1; return voice(archive, { sent }); }],
  ['one byte more than there should be', 'wrong', /More came/, () => { const archive = tar(...GOOD); return voice(archive, { sent: Buffer.concat([archive, Buffer.alloc(1)]) }); }],
  ['one byte less', 'wrong', /checksum is wrong/, () => { const archive = tar(...GOOD); return voice(archive, { sent: archive.subarray(0, -1) }); }],
  ['a line that breaks in the middle', 'away', /./, () => { const archive = tar(...GOOD); return voice(archive, { sent: { [HALF]: archive, cut: true } }); }],
  ['a file that is not there', 'away', /^127\.0\.0\.1:\d+ answered 404\.$/, () => ({ ...voice(GOOD), url: `${base}/nothing.tgz` })],
  ['a server that cannot be reached', 'away', /./, () => ({ ...voice(GOOD), url: 'http://127.0.0.1:1/voice.tgz' })],
  // The checksum is right for all below, so only the unpacking can stop them.
  ['a name that leads outside', 'wrong', /outside/, () => voice([...GOOD, ['package/../../../evil.txt', 'x']])],
  ['a name from the top of the disk', 'wrong', /outside/, () => voice([...GOOD, [join(tmpdir(), 'beeko-evil.txt'), 'x']])],
  ['a link', 'wrong', /link/, () => voice([...GOOD, ['package/tts2.json', '/etc/passwd', '2']])],
  ['a second name for a file outside', 'wrong', /link/, () => voice([...GOOD, ['package/tts2.json', '../../evil.txt', '1']])],
  ['an archive that ends in the middle of a file', 'wrong', /too early/, () => { const whole = tar(['package/voice.bin', 'v'.repeat(3000)]); return voice(gzipSync(gunzipSync(whole).subarray(0, 1500))); }],
]) test(`${name}: nothing is installed, and nothing stays`, async () => {
  const result = await load([program(), make()]);
  assert.equal(result.error.kind, kind, result.error.message); assert.match(result.error.message, says); gone(result);
  assert.equal(existsSync(join(tmpdir(), 'beeko-evil.txt')) || existsSync(join(result.home, '..', 'evil.txt')), false);
});
for (const [full, when] of [['file', 'while it arrives'], ['inside', 'while it is unpacked']]) test(`the disk is full ${when}: it says so, and gives back what it took`, { skip: !existsSync('/dev/full') && 'this system has no full disk to try with' }, async () => {
  const result = await load([program(), voice(GOOD)], { full }); assert.equal(result.error.kind, 'full', result.error.message); gone(result);
});
test('stopped while it was loading: the process ends, and nothing stays', async () => {
  const stop = new AbortController(), archive = tar(...GOOD), result = await load([program(), voice(archive, { sent: { [HALF]: archive } })], { signal: stop.signal, onpart: () => setTimeout(() => stop.abort(), 100) });
  assert.ok(result.error); assert.equal(result.kid.signalCode, 'SIGKILL'); gone(result);
});
test('when Beeko ends while it loads, the loader ends too, and the next start deletes what is there and says what happened', async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-pack-')), folder = join(home, 'voice'), archive = tar(...GOOD); homes.push(home);
  const kid = fork(STAND, [folder, JSON.stringify([program(), voice(archive, { sent: { [HALF]: archive } })])]); await new Promise((done) => kid.on('message', ({ bytes }) => bytes > 1 && done()));
  const ended = new Promise((done) => kid.once('exit', done)); kid.disconnect(); assert.equal(await ended, 1);
  assert.deepEqual(readdirSync(home), [`voice.new-${kid.pid}`]); mkdirSync(`${folder}.old`); writeFileSync(join(`${folder}.old`, 'voice.bin'), 'x');
  const pack = voicePack(folder); assert.equal(pack.sweep(), true); assert.deepEqual(readdirSync(home), []); assert.equal(pack.sweep(), false);
});
// Unpacking the real archive takes half a minute on a small server, and no event gets a turn meanwhile.
const slow = () => { const archive = tar(...Array.from({ length: 60 }, (_, i) => [`package/${i}.bin`, `${i}`.repeat(9000)]), ...GOOD); return [voice(archive)]; }, gone_ = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const until = async (check, what) => { for (let i = 0; i < 100; i++) { if (check()) return; await new Promise((done) => setTimeout(done, 100)); } throw new Error(`It never happened: ${what}`); };
test('Beeko is killed while its loader unpacks: the loader notices it by itself, and does not finish', async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-pack-')), folder = join(home, 'voice'); homes.push(home);
  const beeko = fork('-e', [`const kid = require('node:child_process').fork(${JSON.stringify(STAND)}, ${JSON.stringify([folder, JSON.stringify(slow()), 'slow'])}, { execArgv: [] }); process.send(kid.pid); setInterval(() => {}, 1000);`], { execPath: process.execPath, execArgv: [] });
  const pid = await new Promise((done) => beeko.once('message', done)); await until(() => existsSync(`${folder}.new-${pid}/pack/3.bin`), 'it unpacks');
  beeko.kill('SIGKILL'); await until(() => gone_(pid), 'the loader ends'); assert.equal(existsSync(folder), false); assert.equal(existsSync(`${folder}.new-${pid}/pack/50.bin`), false, 'it did not go on to the end');
  assert.equal(voicePack(folder).sweep(), true); assert.deepEqual(readdirSync(home), []);
});
test('a loader that is still at work is ended before a new one begins, and what it had written goes', { skip: process.platform !== 'linux' && 'only Linux says what a process is' }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-pack-')), folder = join(home, 'voice'), kid = fork(STAND, [folder, JSON.stringify(slow()), 'slow']); homes.push(home);
  const ended = new Promise((done) => kid.once('exit', (code, signal) => done(signal))); await until(() => existsSync(`${folder}.new-${kid.pid}/pack/3.bin`), 'it unpacks');
  mkdirSync(`${folder}.new-${process.pid}`); // This number belongs to another program by now, here to this one.
  assert.equal(voicePack(folder).sweep(), true); assert.equal(await ended, 'SIGKILL'); assert.deepEqual(readdirSync(home), []);
});
test('which system runs here is asked once, and without the open connections', () => {
  const { getReport } = process.report; let asked = 0; process.report.getReport = (...all) => { asked += 1; return getReport.apply(process.report, all); };
  try { const first = whyNot(); assert.equal(whyNot(), first); assert.equal(asked, 0); } finally { process.report.getReport = getReport; }
  const child = `const { report } = process, { getReport } = report, seen = []; report.getReport = (...all) => { seen.push(report.excludeNetwork); return getReport.apply(report, all); }; const { whyNot } = await import(${JSON.stringify(new URL('../src/voice/pack.js', import.meta.url).href)}); whyNot(); whyNot(); console.log(JSON.stringify([seen, report.excludeNetwork ?? false]));`;
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', child], { encoding: 'utf8' })), [process.platform === 'linux' ? [true] : [], false]);
});
test('which servers can speak themselves', () => {
  const good = { machine: 'linux-x64', cores: 2, glibc: '2.36', window: undefined };
  assert.equal(whyNot(good), null); assert.equal(whyNot({ ...good, machine: 'linux-arm64', glibc: '2.17' }), null); assert.equal(whyNot({ ...good, machine: 'win32-x64', glibc: undefined }), null);
  assert.equal(whyNot({ ...good, cores: 1 }), 'cores'); assert.equal(whyNot({ ...good, machine: 'linux-arm' }), 'system'); assert.equal(whyNot({ ...good, machine: 'freebsd-x64' }), 'system');
  assert.equal(whyNot({ ...good, glibc: '' }), 'system', 'Alpine has none'); assert.equal(whyNot({ ...good, glibc: '2.12' }), 'system');
  assert.equal(whyNot({ ...good, window: '45.8.2' }), 'system', 'inside the program of a window no process of ours can be started');
  assert.equal(Math.round(bytesFor('linux-x64') / 1e6), 141);
});
