// How phones reach this server, and who is at the door. Nothing here opens a port.
import { BlockList, isIP } from 'node:net';

/** A list of ranges such as 10.0.0.0/8, that can say whether an address is in it. Throws when one is not a range. */
export const listOf = (ranges) => {
  const list = new BlockList();
  for (const range of ranges) {
    const [address, bits] = range.split('/'), kind = isIP(address) === 6 ? 'ipv6' : 'ipv4';
    list.addSubnet(address, Number(bits ?? (kind === 'ipv6' ? 128 : 32)), kind);
  }
  return { has: (address) => { const kind = isIP(address); return kind > 0 && list.check(address, kind === 6 ? 'ipv6' : 'ipv4'); } };
};
const HERE = ['127.0.0.0/8', '::1'], INSIDE = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', 'fc00::/7'];
const LOOPBACK = listOf(HERE), PRIVATE = listOf([...HERE, ...INSIDE]), LINK = listOf(['169.254.0.0/16', 'fe80::/10']);
// All four also understand an IPv4 address that is written as IPv6, and say no to anything that is no address.
export const isLoopback = (address) => LOOPBACK.has(address);
/** Whether only machines in the same private network or VPN can have this address. */
export const isPrivate = (address) => PRIVATE.has(address);
/** An address that a machine gives itself, good only on its own cable or Wi-Fi. No phone can be sent there, and in a cloud other things than phones have one. */
export const isLink = (address) => LINK.has(address);

/** A setting that cannot be used. A new start would fail again until somebody changes it. */
export class WrongSetting extends Error {}
const wrong = (text) => { throw new WrongSetting(text); };
const SAFE = 'Set BEEKO_URL to your own domain with HTTPS, or BEEKO_ADDRESS to an address in a private network such as Tailscale, WireGuard or OpenVPN.';

/** Reads BEEKO_URL and BEEKO_ADDRESS. Null: nothing was chosen.
 *  @returns {{ mode: 'url', origin: string, host: string } | { mode: 'address', name: string } | null} */
export function chosen({ url = '', address = '' }) {
  [url, address] = [url.trim(), address.trim().replace(/^\[(.+)\]$/, '$1')]; // An IPv6 address is often copied with its brackets.
  if (/^https:/i.test(address)) [url, address] = [url || address, '']; // The wrong one of the two names, but what is meant is clear.
  if (url && address) wrong('BEEKO_URL and BEEKO_ADDRESS are both set. Use BEEKO_URL for a domain with HTTPS, or BEEKO_ADDRESS for a private network.');
  if (url) {
    let read;
    try { read = new URL(url); } catch { wrong('BEEKO_URL is not a web address. Write it like https://beeko.example.com'); }
    if (read.protocol !== 'https:') wrong('BEEKO_URL must begin with https://. Without HTTPS, others could read and change the app on its way to your phone.');
    if (read.username || read.password || read.search || read.hash) wrong('BEEKO_URL takes only a name, like https://beeko.example.com');
    // The browser keeps the key of a phone for the whole host name, whatever the path is.
    if (read.pathname !== '/') wrong('BEEKO_URL needs a host name of its own, like https://beeko.example.com. On a name that Beeko shares, every other page there could read the key that your phone keeps.');
    return { mode: 'url', origin: read.origin, host: read.host };
  }
  if (!address) return null;
  if (/^[^:]+:\d+$/.test(address)) wrong('BEEKO_ADDRESS takes an address without a port. The port goes into BEEKO_PORT.');
  if (!isIP(address) && (/^[\d.]+$/.test(address) || !/^[a-z\d]([a-z\d.-]*[a-z\d])?$/i.test(address))) wrong('BEEKO_ADDRESS takes only an address or a name, such as 100.101.102.103. A name with HTTPS goes into BEEKO_URL.');
  if (isLink(address)) wrong(`${address} is an address that a machine gives itself, and no phone can use it. ${SAFE}`);
  if (isIP(address) && !isPrivate(address)) wrong(`BEEKO_ADDRESS is a public address, and without HTTPS others could read and change the app on its way to your phone. ${SAFE}`);
  return { mode: 'address', name: address.toLowerCase() };
}

/** Where the name in BEEKO_ADDRESS leads. Empty: nowhere at the moment. @param {(name: string) => Promise<string[]>} lookup @returns {Promise<string[]>} */
export async function leadsTo(name, lookup) {
  if (isIP(name)) return [name];
  const all = (await lookup(name).catch(() => [])).filter((address) => !isLink(address));
  if (all.some((address) => !isPrivate(address))) wrong(`${name} leads to a public address, and without HTTPS others could read and change the app on its way to your phone. ${SAFE}`);
  if (all.length && all.every(isLoopback)) wrong(`On this server ${name} leads only to the server itself, probably because of a line in /etc/hosts. Set BEEKO_ADDRESS to the address in your private network.`);
  return all.filter((address) => !isLoopback(address));
}

/** Reads BEEKO_LISTEN: more addresses to listen on. @returns {string[]|'all'} */
export function listensOn(text = '') {
  if (text.trim() === 'all') return 'all';
  const all = text.split(',').map((item) => item.trim().replace(/^\[(.+)\]$/, '$1')).filter(Boolean);
  if (all.some((address) => !isIP(address))) wrong('BEEKO_LISTEN takes addresses of this server with commas between them, or the word all.');
  return all;
}
/** Reads BEEKO_PROXY: whose word about others counts. In a container the proxy is never at 127.0.0.1. */
export function trustedIn(text = '', container = false) {
  const all = text.split(',').map((item) => item.trim()).filter(Boolean);
  try {
    if (all.some((range) => /\/0*$/.test(range))) throw new Error('Everybody');
    return listOf(all.length ? all : container ? [...HERE, ...INSIDE] : HERE);
  } catch { return wrong('BEEKO_PROXY takes addresses or ranges with commas between them, such as 10.0.0.5, 172.18.0.0/16.'); }
}

const WHOLE = /^(?:\[([\da-f:.]+)\]|(\d+\.\d+\.\d+\.\d+))(?::\d+)?$/i;
/** One network that belongs to one person: an IPv4 address, or the first half of an IPv6 address. Empty when it is no address, as with a connection that ended at once. */
export function groupOf(address) {
  const plain = String(address ?? '').replace(/%.*$/, ''), old = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(plain)?.[1];
  if (old || isIP(plain) !== 6) return old ?? (isIP(plain) ? plain : '');
  const [left, right] = plain.split('::').map((half) => half.split(':').filter(Boolean));
  const parts = right ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${parts.slice(0, 4).map((part) => Number.parseInt(part, 16).toString(16)).join(':')}::/64`;
}
/** Who is at the other end. A proxy adds the address it saw at the end of X-Forwarded-For, and everything before that can be made up, so it is read from the end.
 *  trusted: from trustedIn, or null when no proxy is expected. Then the header counts for nothing.
 *  @returns {string} an address, a range, 'here' for this server itself, or 'proxy' when the proxy does not say it */
export function clientOf(request, trusted) {
  const peer = request.socket.remoteAddress ?? '';
  if (!trusted?.has(peer)) return isLoopback(peer) ? 'here' : groupOf(peer);
  for (const hop of String(request.headers['x-forwarded-for'] ?? '').split(',').slice(-20).reverse()) {
    const text = hop.trim(), [, six, four] = WHOLE.exec(text) ?? [], address = six ?? four ?? text;
    if (!isIP(address)) break;
    if (!trusted.has(address)) return groupOf(address);
  }
  return 'proxy';
}
