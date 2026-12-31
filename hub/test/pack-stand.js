// Loads small archives from a test server with the real loader, in a process of its own. pack.js itself knows only fixed addresses.
// full: 'file' or 'inside', the disk is full while the archive arrives or while it is unpacked. /dev/full is the system's own full disk.
//       'slow', unpacking takes long, and nothing else in this process gets a turn meanwhile, as with the real archive of 119 MB.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const [, , folder, parts, full] = process.argv;
if (full === 'file') { const { createWriteStream } = fs; fs.createWriteStream = () => createWriteStream('/dev/full'); }
if (full === 'inside') { const { openSync } = fs; fs.openSync = (path, flags, ...more) => openSync(flags === 'w' ? '/dev/full' : path, flags, ...more); }
if (full === 'slow') { const { writeSync } = fs; fs.writeSync = (...all) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); return writeSync(...all); }; const { on } = process; process.on = (event, ...all) => (event === 'disconnect' ? process : on.call(process, event, ...all)); }
syncBuiltinESMExports();
const { main } = await import('../src/voice/pack.js');
await main(folder, JSON.parse(parts));
