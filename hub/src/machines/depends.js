// What hangs on a machine or a container at home, for the card before it stops: its name, what goes down with it, and whether Beeko itself runs there.
// Everything here only looks, at paths that the service itself needs for that. Names come from the service, so they are cut to letters that a name has.
import { readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import brand from '../../../brand.json' with { type: 'json' };
import { listed } from '../checks.js';

export const DEPENDS_MS = 6000;
const MOST = 8;
/** A name as a card shows it. Nothing of a sentence is left in it. */
export const nameOf = (text) => String(text ?? '').replace(/^\//, '').replace(/[^\p{L}\p{N} ._:@-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const names = (all) => listed(all.map(nameOf).filter(Boolean), MOST);

/** Where Beeko itself runs: the number of its container, the numbers of its network cards, and its names.
 *  @returns {{ container?: string, cards: string[], names: string[] }} */
export function self() {
  let container;
  // Docker and Podman lay these three files into each container, and the place they come from holds its number. On the machine around it they come from nowhere.
  try { container = readFileSync('/proc/self/mountinfo', 'utf8').split('\n').map((line) => line.split(' ')).filter(([, , , , at]) => /^\/etc\/(hostname|hosts|resolv\.conf)$/.test(at)).map(([, , , from]) => /containers\/([0-9a-f]{64})\//.exec(from)?.[1]).find(Boolean); } catch { /* No Linux. */ }
  return { container, cards: Object.values(networkInterfaces()).flat().filter(({ internal }) => !internal).map(({ mac }) => mac.toUpperCase()), names: [hostname()] };
}

/** What usually hangs on something with such a name or image. A guess by its name, and the words say so. grave: the person may not get back in from outside. */
const ROLES = [
  [/opnsense|pfsense|openwrt|mikrotik|vyos|router|firewall/, 'By its name this is the router. While it is off, nothing at home reaches the internet, and nobody can switch it on again from here.', true],
  [/wireguard|wg-?easy|tailscale|headscale|openvpn|zerotier|netbird|cloudflared/, 'By its name this is the way in from outside. If your phone comes in through it, you lose the line and cannot start it again from there.', true],
  [/pi-?hole|adguard|unbound|technitium|dnsmasq|\bbind9?\b/, 'By its name it finds the addresses for the devices at home. While it is off, the internet may seem dead for all of them.'],
  [/home-?assistant|hass|haos/, 'By its name this is Home Assistant. Lights and heating cannot be controlled while it is off.'],
  [/portainer/, 'This is Portainer itself. When it is off, Beeko cannot start it again through Portainer.', true],
  [/traefik|caddy|nginx-?proxy|swag|haproxy|\bnpm\b/, 'By its name other pages are reached through it. They may be gone while it is off.'],
  [/postgres|mariadb|mysql|mongo|redis|valkey|influx/, 'By its name it holds the data of other programs. They may stop working while it is off.'],
  [/truenas|openmediavault|\bomv\b|\bnas\b|samba|nfs/, 'By its name other machines keep files on it. They cannot reach them while it is off.'],
];
const roleOf = (...about) => ROLES.find(([is]) => is.test(about.join(' ').toLowerCase()));

const STOPS = /^(stop|shutdown|reboot|restart|suspend|pause|reset|kill|delete)$/, BACK = /^(reboot|restart|reset)$/;
/** What it means that Beeko itself runs there. */
const mine = (deed, what) => (BACK.test(deed) ? `Beeko itself runs in this ${what}. It is gone until the ${what} is up again, and this answer breaks off here.` : `Beeko itself runs in this ${what}. After this it is gone, and you cannot start it again from this phone.`);

/** Whether something would bring it back, and how old that is. */
async function backupOf(soft, node, id) {
  const stores = (await soft(`/nodes/${node}/storage`))?.data;
  if (!Array.isArray(stores)) return 'Beeko could not see if there is a backup.';
  const lists = await Promise.all(stores.filter(({ content, active }) => /\bbackup\b/.test(content) && active !== 0).map(({ storage }) => soft(`/nodes/${node}/storage/${encodeURIComponent(storage)}/content?content=backup&vmid=${id}`)));
  const last = Math.max(0, ...lists.flatMap((list) => list?.data ?? []).filter((one) => String(one.vmid) === id).map(({ ctime }) => Number(ctime) || 0));
  const days = Math.floor((Date.now() / 1000 - last) / 86_400);
  if (last) return `The last backup that Beeko finds is ${days < 1 ? 'less than a day' : days === 1 ? '1 day' : `${days} days`} old.`;
  return lists.some((list) => !list) ? 'Beeko could not see if there is a backup.' : 'Beeko finds no backup of it.';
}

/**
 * What a card says about it. null: Beeko does not know such a path.
 * @typedef {{ name?: string, what?: string, detail?: string, warning: string[], grave: boolean, own?: boolean, before?: { state?: string, since?: number }, none?: string }} Hanging
 *   none: it is not there, and that is what the AI hears. before: how it was, to see later whether it really started again
 */

/** @param {(path: string) => Promise<any>} get asks the service for one path that only looks, and gives its JSON @param {{ type?: string, name: string }} one @param {string} method @param {string} path @param {any} value the content
 *  @param {{ me?: ReturnType<typeof self>, lasting: (seconds: number) => string }} more @returns {Promise<Hanging|null>} */
export async function hangsOn(get, one, method, path, value, { me = self(), lasting }) {
  const soft = (from) => get(from).catch(() => undefined); // Why it failed is the business of whoever asks.
  if (one.type === 'proxmox') {
    const [, node, kind, id, rest, deed_] = /^\/nodes\/([^/]+)\/(qemu|lxc)\/(\d+)(\/status\/(\w+))?$/.exec(path) ?? [], deed = method === 'DELETE' && !rest ? 'delete' : method === 'POST' ? deed_ : undefined, at = `/nodes/${node}/${kind}/${id}`;
    if (id && deed) {
      const [now, config, backup] = await Promise.all([soft(`${at}/status/current`), STOPS.test(deed) ? soft(`${at}/config`) : undefined, deed === 'delete' ? backupOf(soft, node, id) : '']), { name = '', status, uptime } = now?.data ?? {};
      const cards = Object.entries(config?.data ?? {}).filter(([field]) => /^net\d+$/.test(field)).flatMap(([, text]) => String(text).toUpperCase().match(/(?:[0-9A-F]{2}:){5}[0-9A-F]{2}/g) ?? []);
      const own = cards.some((card) => me.cards.includes(card)), perhaps = !own && name && me.names.some((known) => known?.toLowerCase() === name.toLowerCase()), what = kind === 'qemu' ? 'virtual machine' : 'container';
      const role = STOPS.test(deed) && status !== 'stopped' ? roleOf(name) : undefined;
      return {
        name: nameOf(name) && `${nameOf(name)} (${id})`, what, own, before: { state: status, since: uptime }, grave: own || perhaps || Boolean(role?.[2]),
        detail: status ? `It is a ${what} on ${nameOf(node)}, and it ${status === 'running' ? `has run for ${lasting(uptime ?? 0)}` : `is ${nameOf(status)}`}.` : `Beeko could not see how this ${what} is now.`,
        warning: STOPS.test(deed) ? [
          deed === 'delete' && `The ${what} and its disks are gone for good. ${backup}`,
          own ? mine(deed, what) : perhaps && `It has the same name as the machine that Beeko runs on. If it is that one, ${BACK.test(deed) ? 'Beeko is gone until it is up again' : 'you cannot start it again from this phone'}.`,
          role?.[1], !role && !own && deed !== 'delete' && status !== 'stopped' && (['reboot', 'reset'].includes(deed) ? 'Nothing on it runs until it is back.' : 'Everything that runs on it stops with it.'),
        ].filter(Boolean) : [],
      };
    }
    const [, whole] = /^\/nodes\/([^/]+)\/(?:status|stopall|suspendall)$/.exec(path) ?? [];
    if (whole && method === 'POST' && (!path.endsWith('/status') || value?.command)) {
      const all = (await soft('/cluster/resources'))?.data, on = Array.isArray(all) ? all.filter((item) => item.node === whole && ['qemu', 'lxc'].includes(item.type) && item.status === 'running') : null, own = me.names.some((known) => known?.toLowerCase() === whole.toLowerCase());
      const routers = (on ?? []).filter(({ name }) => roleOf(name)?.[2]);
      return { grave: true, own, detail: on && !on.length ? 'Nothing runs on it now.' : undefined, warning: [
        !on ? 'Beeko could not see what runs on it.' : on.length && `${on.length === 1 ? 'This runs on it and stops' : 'These run on it and stop'} with it: ${names(on.map(({ name, vmid }) => name || vmid))}.`,
        own && mine(value?.command === 'reboot' ? 'reboot' : 'stop', 'machine'), !own && 'If Beeko or the network of your home runs on it, you lose the line to it.', routers.length && roleOf(routers[0].name)[1].replace('this is', `${nameOf(routers[0].name)} is`),
      ].filter(Boolean) };
    }
    return null;
  }
  if (one.type === 'portainer') {
    const [, end, id, deed_] = /^\/endpoints\/([^/]+)\/docker\/containers\/([^/]+?)(?:\/(\w+))?$/.exec(path) ?? [], deed = method === 'DELETE' && !deed_ ? 'delete' : method === 'POST' ? deed_ : undefined;
    const all = async (where) => { const list = await soft(`/endpoints/${where}/docker/containers/json?all=1`); return Array.isArray(list) ? list.map((item) => ({ id: String(item.Id), name: nameOf(item.Names?.[0]), image: String(item.Image ?? ''), state: item.State, status: item.Status, labels: Object(item.Labels), net: String(item.HostConfig?.NetworkMode ?? '') })) : null; };
    const project = 'com.docker.compose.project', service = 'com.docker.compose.service', isOwn = (item) => Boolean(me.container) && item.id === me.container;
    if (id && ['start', 'stop', 'restart', 'pause', 'unpause', 'kill', 'delete'].includes(deed)) {
      const list = await all(end);
      if (!list) return { grave: false, detail: 'Beeko could not see how this container is now.', warning: deed === 'delete' ? ['What it kept in itself is gone for good.'] : [] };
      const it = list.find((item) => item.name === id || item.id === id) ?? list.find((item) => /^[0-9a-f]{8,}$/.test(id) && item.id.startsWith(id));
      if (!it) return { grave: false, warning: [], none: `There is no container ${nameOf(id)} there. Look at the list first.` };
      const own = isOwn(it), stops = STOPS.test(deed), perhaps = !me.container && `${it.image} ${it.name}`.toLowerCase().includes(brand.name.toLowerCase()); // Without its own number only the name is left.
      // Compose writes on each container what it waits for: "db:service_healthy:false,cache:service_started:false".
      const waits = list.filter((item) => item !== it && item.labels[project] && item.labels[project] === it.labels[project] && String(item.labels['com.docker.compose.depends_on'] ?? '').split(',').some((text) => text.split(':')[0] === it.labels[service]));
      const net = list.filter((item) => [`container:${it.id}`, `container:${it.name}`].includes(item.net)), role = stops && it.state === 'running' ? roleOf(it.image.replace(/^.*\/(?=[^/]+$)/, (path_) => (/portainer|nginxproxymanager/.test(path_) ? path_ : '')), it.name) : undefined;
      return {
        name: it.name, what: 'container', own, before: { state: it.state }, grave: own || perhaps || deed === 'delete' || Boolean(role?.[2]),
        detail: `It is a container of ${nameOf(it.image.split('/').at(-1))}${it.status ? `. Now: ${nameOf(it.status)}` : ''}.`,
        warning: stops ? [
          deed === 'delete' && 'The container and what it kept in itself are gone for good. What lies in a volume stays.', own ? mine(deed, 'container') : perhaps && `By its name this may be ${brand.name} itself. If it is, ${BACK.test(deed) ? 'it is gone until the container is up again' : 'you cannot start it again from this phone'}.`,
          waits.length > 0 && `${names(waits.map(({ name }) => name))} ${waits.length > 1 ? 'need' : 'needs'} it and may stop working.`, net.length > 0 && `${names(net.map(({ name }) => name))} ${net.length > 1 ? 'use' : 'uses'} its network and ${net.length > 1 ? 'lose' : 'loses'} it.`, role?.[1],
        ].filter(Boolean) : [],
      };
    }
    const [, stack, doing] = /^\/stacks\/(\d+)(?:\/(start|stop))?$/.exec(path) ?? [], does = method === 'DELETE' && !doing ? 'delete' : method === 'POST' ? doing : undefined;
    if (stack && does) {
      const { Name: name, EndpointId: where } = await soft(`/stacks/${stack}`) ?? {}, of = name ? (await all(where))?.filter((item) => item.labels[project] === String(name).toLowerCase()) : null, own = Boolean(of?.some(isOwn));
      return { name: nameOf(name), what: 'stack', own, grave: own || does === 'delete' || (does === 'stop' && Boolean(of?.some((item) => roleOf(item.image, item.name)?.[2]))), warning: does === 'start' ? [] : [
        does === 'delete' && 'Portainer deletes the stack and its containers. They are gone for good.', !of ? 'Beeko could not see what belongs to it.' : of.length > 0 && `${of.length === 1 ? 'This belongs' : 'These belong'} to it and ${of.length === 1 ? 'stops' : 'stop'}: ${names(of.map((item) => item.name))}.`, own && mine('stop', 'container'),
      ].filter(Boolean) };
    }
  }
  return null;
}
