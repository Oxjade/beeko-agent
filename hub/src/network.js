// The addresses of this server, and where they lead: into the network at home, into a VPN or onto the internet.
import { execFile } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { lookup as dns } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { groupOf, isLink, isPrivate } from './way.js';

/** Networks that exist only inside this server, or that lead through a tunnel. No phone at home is in one of these. */
const INSIDE = /^(docker|podman|br-|lxcbr|lxdbr|cni|waydroid|veth|virbr|vmnet|vboxnet|utun|tun|tap|tailscale|zt|wg|vEthernet|VMware|VirtualBox|ZeroTier)/i;
const VPN = /^(utun|tun|tailscale|zt|wg|ZeroTier)/i;

/** Every address in the network at home, the best one first. A public one is never among them. out: the address this server itself uses to reach others.
 *  @param {ReturnType<typeof networkInterfaces>} interfaces @param {string|null} [out] @returns {string[]} */
export function addressesOf(interfaces, out) {
  const rank = (address) => (address === out ? 0 : address.startsWith('192.168.') ? 1 : address.startsWith('10.') ? 2 : 3);
  return Object.entries(interfaces)
    .filter(([name]) => !INSIDE.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((item) => item.family === 'IPv4' && !item.internal && isPrivate(item.address))
    .map((item) => item.address)
    .sort((a, b) => rank(a) - rank(b));
}

const listed = (interfaces, wanted) => Object.entries(interfaces).filter(([name]) => wanted(name)).flatMap(([name, list]) => (list ?? []).map((item) => ({ name, ...item }))).filter((item) => !item.internal && !isLink(item.address));
/** Whether this server stands on the internet itself: it has a public address, and not only behind a router. */
export function isOpen(interfaces) {
  const own = listed(interfaces, (name) => !INSIDE.test(name)), four = own.filter((item) => item.family === 'IPv4');
  return (four.length ? four : own).some((item) => !isPrivate(item.address));
}
/** Addresses in a VPN, to name them as a possible BEEKO_ADDRESS. @returns {{ name: string, address: string }[]} */
export const vpnOf = (interfaces) => listed(interfaces, (name) => VPN.test(name)).filter((item) => item.family === 'IPv4' && isPrivate(item.address)).map(({ name, address }) => ({ name, address }));
/** Whether somebody at this address is in the same network. At home a phone may also come with a public IPv6 address of the same line, or with the one it gave itself.
 *  address: missing when the connection ended before anybody could look. */
export function isNear(address, interfaces) {
  if (isPrivate(address) || (/^fe/i.test(address) && isLink(address))) return true;
  const group = groupOf(address);
  return group.includes(':') && listed(interfaces, () => true).some((item) => item.family === 'IPv6' && groupOf(item.address) === group);
}

/** Null when no way leads out. Nothing is sent: the socket only asks the system which way it would take to an address that nobody has.
 *  @returns {Promise<string|null>} */
const wayOut = () => new Promise((resolve) => {
  const socket = createSocket('udp4');
  const end = (error) => { const address = error ? null : socket.address().address; socket.close(); resolve(address); };
  socket.once('error', end);
  socket.connect(9, '192.0.2.1', end);
});

/** All addresses behind a name. */
const lookup = async (name) => (await dns(name, { all: true })).map((item) => item.address);

/** The real network. Tests put another one in its place.
 *  @typedef {{ interfaces: typeof networkInterfaces, wayOut: () => Promise<string|null>, lookup?: (name: string) => Promise<string[]> }} Network @type {Network} */
export const realNetwork = { interfaces: networkInterfaces, wayOut, lookup };

// ---- Where the line of this machine is ----

/** Words with which rented servers name themselves. The long number stands in every machine of Azure. */
const RENTED = /amazon|google|digitalocean|hetzner|vultr|linode|akamai|upcloud|scaleway|openstack|alibaba|oraclecloud|ovh|netcup|7783-7084-3265-9085-8269-3286-77/i;
/** A stick or a phone with a contract that counts every megabyte. */
const PAID = /^(wwan|wwp|rmnet|ppp|cdc-?wdm|usb)/i;
const FACTS = ['sys_vendor', 'product_name', 'bios_vendor', 'chassis_asset_tag', 'chassis_vendor'].map((name) => `/sys/class/dmi/id/${name}`);

/** The machine that lies so many steps away on the way out, or null when it does not say so. Every step may give an answer when a packet dies there.
 *  @param {number} steps @param {{ os?: string, signal?: AbortSignal }} [options] @returns {Promise<string|null>} */
export const stepOut = (steps, { os = process.platform, signal } = {}) => new Promise((resolve) => {
  const to = '1.1.1.1', args = { win32: ['-n', '1', '-w', '1500', '-i', String(steps), to], darwin: ['-n', '-c', '1', '-t', '2', '-m', String(steps), to] }[os] ?? ['-n', '-c', '1', '-W', '2', '-t', String(steps), to];
  execFile('ping', args, { timeout: 4000, signal, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } }, (_, text) => resolve(stepIn(text ?? '', to)));
});
/** The address in the answer of ping that is not the one it looked for. In every language of Windows. */
export const stepIn = (text, to) => text.split('\n').slice(1).filter((line) => !line.includes(to)).map((line) => /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/.exec(line)?.[1]).find(Boolean) ?? null;

/** Whether this machine stands at home or in a data centre, because only at home can it measure the line of the person. null: nobody can tell, and then it is taken for one at home.
 *  metered: its way out counts every megabyte.
 *  @param {{ interfaces?: typeof networkInterfaces, out?: string|null, step?: typeof stepOut, read?: (path: string) => Promise<string>, container?: boolean, signal?: AbortSignal }} [here] @returns {Promise<{ place: 'home'|'rented'|null, metered: boolean }>} */
export async function placeOf({ interfaces = networkInterfaces, out, step = stepOut, read = (path) => readFile(path, 'utf8'), container = false, signal } = {}) {
  const all = interfaces(), own = out === undefined ? await wayOut() : out, by = Object.entries(all).find(([, list]) => list?.some(({ address }) => own && address === own))?.[0] ?? '', metered = PAID.test(by);
  const facts = (await Promise.all(FACTS.map((path) => read(path).catch(() => '')))).join(' ');
  if (RENTED.test(facts)) return { place: 'rented', metered: false };
  if (metered) return { place: 'home', metered };
  if (isOpen(all)) return { place: 'rented', metered }; // At home the public address is the one of the router.
  if (container && isPublicStep(await step(2, { signal }))) return { place: 'rented', metered }; // It only sees the network inside. The next step is the one of the real machine.
  return { place: listed(all, (name) => !INSIDE.test(name) || container).length ? 'home' : null, metered };
}
const isPublicStep = (address) => Boolean(address) && !isPrivate(address) && !isLink(address);

/** The first machine of the provider: the first one on the way out that is no longer in the home. Some of them never say that they are there. @returns {Promise<string|null>} */
export async function providerOf({ step = stepOut, signal } = {}) {
  for (let steps = 2; steps <= 5; steps++) {
    const address = await step(steps, { signal });
    if (address && (isPublicStep(address) || address.startsWith('100.'))) return address;
  }
  return null;
}
