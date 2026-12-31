// The browser has no network. This is its only way: from a port that only the browser can see to the guard of Beeko, which looks at every address.
import { writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';

const [, , port, guard, ready] = process.argv;
createServer({ allowHalfOpen: true }, (socket) => {
  const out = connect({ path: guard, allowHalfOpen: true });
  socket.on('error', () => out.destroy()).on('close', () => out.destroy()).pipe(out);
  out.on('error', () => socket.destroy()).on('close', () => socket.destroy()).pipe(socket);
}).listen(Number(port), '127.0.0.1', () => writeFileSync(ready, ''));
