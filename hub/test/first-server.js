// What a new server meets in its first hour, on 127.0.0.1: a search service, and a place that hands out the browser. Nothing is loaded from the internet.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { crc32, deflateRawSync } from 'node:zlib';
import { Installer } from '../src/browser/install.js';

/** @param {[name: string, content: string|Buffer, mode?: number][]} files */
export function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, content, mode = 0o100644] of files) {
    const bytes = Buffer.from(content), packed = deflateRawSync(bytes), label = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt16LE(label.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(crc32(bytes), 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(bytes.length, 24);
    entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(mode * 65536, 38); entry.writeUInt32LE(at, 42);
    parts.push(head, label, packed); list.push(entry, label); at += 30 + label.length + packed.length;
  }
  const all = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, all, end]);
}

/** Hands out a browser of 12 MB that starts this program. how can be changed: pause between two parts, and cut: so many bytes, and then the line breaks. */
export async function browserShop(program) {
  const bytes = zip([['shell/chrome-headless-shell', `#!/bin/sh\nexec ${program} "$@"\n`, 0o100755], ['shell/filling', randomBytes(12e6)]]), how = { pause: 100, cut: 0 };
  const server = createServer(async (request, response) => {
    response.on('error', () => {}).writeHead(200, { 'content-length': bytes.length });
    for (let at = 0; at < bytes.length && !response.destroyed; at += 4e5) {
      if (how.cut && at >= how.cut) return void response.destroy();
      response.write(bytes.subarray(at, at + 4e5));
      await new Promise((done) => setTimeout(done, how.pause));
    }
    response.end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const versions = { version: '1.0' }, own = { url: `http://127.0.0.1:${server.address().port}/shell.zip`, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), unpacked: 100e6 };
  versions.linux64 = versions['linux-arm64'] = own;
  return { how, Installer: class extends Installer { constructor(options) { super({ ...options, versions, service: false, container: false, system: 'linux', ...how.options }); } }, close() { server.closeAllConnections(); server.close(); } };
}
