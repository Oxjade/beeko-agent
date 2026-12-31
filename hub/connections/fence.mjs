// Runs inside a program that somebody else made, before its first line. Node's own fence (--permission) keeps it from files, other programs and Node's inside, but not from the network.
// So this closes the network, except for the hosts that hub/src/connect/catalogue.js names. It is a belt and no wall: the program still runs as the user of Beeko. That is why only tried programs are offered.
import dgram from 'node:dgram';
import dns from 'node:dns';
import { open } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';

const hosts = new Set((process.env.BEEKO_HOSTS ?? '').split(' ').filter(Boolean));
delete process.env.BEEKO_HOSTS;
const refused = (what) => Object.assign(new Error(`This program may not reach ${what}.`), { code: 'ERR_ACCESS_DENIED' });
const fix = (object, name, value) => Object.defineProperty(object, name, { value, writable: false, configurable: false });
const close = (object, names, what) => { for (const name of names) if (typeof object[name] === 'function') fix(object, name, () => { throw refused(what); }); };

const { connect } = net.Socket.prototype, { lookup } = dns;
fix(net.Socket.prototype, 'connect', function (...args) {
  const ready = Array.isArray(args[0]) ? args[0] : args, [first, second] = ready, then = ready.findLast((one) => typeof one === 'function');
  // A copy, so that what is looked at here is what is used. An own way to look up names could send a good name anywhere.
  const how = first && typeof first === 'object' ? { ...first } : Number.isNaN(Number(first)) ? { path: first } : { port: first, host: typeof second === 'string' ? second : 'localhost' };
  delete how.lookup;
  if (how.path || !hosts.has(how.host)) throw refused(how.path ?? how.host ?? 'this server');
  return connect.call(this, how, then);
});
fix(dns, 'lookup', (host, ...rest) => { if (!hosts.has(host)) throw refused(host); return lookup(host, ...rest); });
const words = Object.keys(dns).filter((name) => /^(resolve|reverse|lookupService)/.test(name));
close(dns, words, 'the name servers'); close(dns.promises, [...words, 'lookup'], 'the name servers');
for (const { prototype } of [dns.Resolver, dns.promises.Resolver]) for (const one of [prototype, Object.getPrototypeOf(prototype)]) close(one, Object.getOwnPropertyNames(one).filter((name) => /^(resolve|reverse)/.test(name)), 'the name servers');
close(dgram.Socket.prototype, ['bind', 'connect', 'send'], 'the network');
close(net.Server.prototype, ['listen'], 'the network');
close(process, ['kill', '_kill', '_debugProcess'], 'other programs');
// Node's fence also refuses to change the rights and the time of an open file. Careful programs do that each time they save, and could never save twice. Nobody else gets into the folder, so leaving it out harms nothing.
const file = await open(import.meta.filename);
for (const name of ['chmod', 'chown', 'utimes']) fix(Object.getPrototypeOf(file), name, async () => {});
await file.close();
syncBuiltinESMExports(); // Also for those who import single names.
