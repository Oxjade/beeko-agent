// Services in the home: Proxmox, Portainer, Pi-hole, Uptime Kuma, and any other one with an address. Looking at known paths is free, everything else asks the person.
// The token goes into the header here and nowhere else.
import { createHash } from 'node:crypto';
import { connect, isIP } from 'node:net';
import { isHomeHost } from '../../../shared/address.js';
import { randomId } from '../../../shared/protocol.js';
import { brief, listed, PlainError } from '../checks.js';
import { guardedLookup, isPublic, pageToText } from '../web.js';
import { DEPENDS_MS, hangsOn, nameOf, self } from './depends.js';
import { farServices, farShown, setFar } from './far.js';
import { ask, hostOf, lookAt, Silent, Unknown } from './pin.js';

const no = (text) => { throw new PlainError(text); };
const MOST = 20, SLOW_MS = 60_000, LOOK_MS = 20_000;
const tidy = (text, max = 60) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max);
const same = (a, b) => a.origin === b.origin;

// ---- What only looks ----

const NAME = '[A-Za-z0-9][\\w.-]*', NUMBER = /^\d{1,4}$/;
/** A path that only looks. {name} stands for one name without special characters. ask: the only additions behind a question mark, with what they may be; one that ends in ! has to be there. keep: the only fields that go on to the AI. */
const look = (path, { ask: may = {}, keep, make } = {}) => ({ is: new RegExp(`^${path.replace(/[.]/g, '\\.').replace(/\{\w+\}/g, NAME)}$`), may, keep, make });
const pick = (text) => Object.fromEntries(text.split(' ').map((name) => [name, true]));
const GUEST = pick('vmid name status cpu cpus mem maxmem disk maxdisk uptime lock template tags');
const COUNTS = pick('Time TotalMemory TotalCPU RunningContainerCount StoppedContainerCount HealthyContainerCount UnhealthyContainerCount ImageCount VolumeCount');
const DEEDS = { start: 'Start', stop: 'Stop', shutdown: 'Shut down', reboot: 'Restart', restart: 'Restart', suspend: 'Pause', pause: 'Pause', resume: 'Continue', unpause: 'Continue', reset: 'Reset', kill: 'Kill' };
const DELETING = 'What is deleted there does not come back.';
const POWER = 'Whoever does this can do anything on that machine. Read the content before you say yes.', STEERS = 'This changes for every device at home where names on the internet lead, or who gets in. Read the content before you say yes.';
const STACK = pick('Id Name Type Status EndpointId'), CONTAINER = pick('Id Names Image State Status Created');

/** The services Beeko knows. Every path here stands in the documents and programs that LAB/machines/facts names. What holds passwords of other programs is shortened or not in the list.
 *  base: where its paths begin. port: added when the person typed only a name. ui: the page that people see, which is not part of it. try: shows whether the token is right. refuse: not even with a yes.
 *  grave: more than one machine or everything in it is gone or stops. hard: stops without saving. login: it wants a name and a password in place of a token.
 *  heavy: what looks like any other order and is much more, as [which path, what the card says about it, when it counts].
 *  does: what a path does, as [what, which one, where to look afterwards, how it should be then]. deletes: what goes, and what that means @type {Record<string, any>} */
export const KINDS = {
  proxmox: {
    name: 'Proxmox', base: '/api2/json', port: 8006, https: true, try: '/access/permissions',
    header: (token) => ({ authorization: `PVEAPIToken=${token}` }), token: (text) => { const token = text.replace(/^PVEAPIToken[=\s]+/i, ''); return /^\S+@\S+![^\s=]+=\S+$/.test(token) ? token : no('The token of Proxmox looks like beeko@pve!phone=1a2b3c4d-... Take all of it, also the part before the =.'); },
    fine: ({ data } = {}) => (data && typeof data === 'object' ? Object.keys(data).length > 0 || no('Proxmox knows this token, but the token may see nothing yet. Give it a role under Datacenter, Permissions, such as PVEAuditor.') : false),
    looks: [
      look('/access/permissions'), look('/cluster/status'), look('/nodes'), look('/nodes/{node}/version'), look('/nodes/{node}/status'),
      look('/cluster/resources', { keep: pick('id type node name status vmid cpu maxcpu mem maxmem disk maxdisk uptime storage template') }),
      ...['qemu', 'lxc'].flatMap((guest) => [look(`/nodes/{node}/${guest}`, { keep: GUEST }), look(`/nodes/{node}/${guest}/{id}/status/current`, { keep: { ...GUEST, qmpstatus: true, ha: true } })]),
      look('/nodes/{node}/storage', { keep: pick('storage type content used total avail active enabled shared') }), look('/nodes/{node}/storage/{storage}/content', { ask: { content: /^backup$/, vmid: /^\d{1,9}$/ }, keep: pick('volid ctime size vmid content format notes protected') }), look('/nodes/{node}/apt/update', { keep: pick('Package OldVersion Version') }),
      look('/nodes/{node}/tasks', { ask: { typefilter: /^\w{1,30}$/, limit: NUMBER }, keep: pick('upid type id status starttime endtime node') }),
    ],
    does: [
      [/^(\/nodes\/([^/]+)\/(?:qemu|lxc)\/([^/]+)\/status\/)(\w+)$/, ([, before, node, id, deed]) => DEEDS[deed] && [DEEDS[deed], `${id} on ${node}`, `${before}current`, deed]],
      [/^\/nodes\/([^/]+)\/status$/, ([, node], { command } = {}) => ({ reboot: ['Restart', `${node} with everything on it`], shutdown: ['Shut down', `${node} with everything on it`] })[command]],
      [/^\/nodes\/([^/]+)\/vzdump$/, ([, node], { vmid, all } = {}) => (all ? ['Back up', `everything on ${node}`] : /^\d+$/.test(vmid) && ['Back up', `${vmid} on ${node}`])], [/^\/nodes\/([^/]+)\/(?:qemu|lxc)\/(\d+)\/snapshot$/, ([, node, id]) => ['Take a snapshot of', `${id} on ${node}`]],
      [/^\/nodes\/([^/]+)\/(?:qemu|lxc)\/(\d+)\/snapshot\/([^/]+)\/rollback$/, ([, node, id, name]) => ['Go back to', `the snapshot ${name.slice(0, 40)} of ${id} on ${node}`]],
      [/^\/nodes\/([^/]+)\/(stopall|suspendall)$/, ([, node, deed]) => [deed === 'stopall' ? 'Shut down' : 'Pause', `everything on ${node}`]],
    ],
    deletes: [
      [/^\/nodes\/[^/]+\/(qemu|lxc)\/(\d+)$/, ([, kind, id]) => [`${kind === 'qemu' ? 'the virtual machine' : 'the container'} ${id}`]],
      [/^\/nodes\/[^/]+\/(?:qemu|lxc)\/(\d+)\/snapshot\/([^/]+)$/, ([, id, name]) => [`the snapshot ${name} of ${id}`, 'Nobody can go back to it after that. The machine itself stays.']],
      [/^\/nodes\/[^/]+\/storage\/([^/]+)\/content\/(.+)$/, ([, storage, name]) => [`${name.split(/[/:]/).at(-1)} from the storage ${storage}`, 'This may be a disk or a backup. It is gone for good.']],
    ],
    grave: /^\/nodes\/[^/]+\/(status|stopall|suspendall|migrateall|wakeonlan)$/, hard: /\/status\/(stop|reset)$/,
    heavy: [
      [/\/rollback$/, 'What changed on it since that snapshot is gone.'], [/^\/nodes\/[^/]+\/(qemu|lxc)$/, 'It overwrites the machine that has this number now, with all its disks.', ({ force }) => Boolean(Number(force))],
      [/^\/access\//, 'This decides who may do what at Proxmox.'], [/\/(execute|termproxy|vncshell|spiceshell)$|\/agent(\/|$)/, POWER],
    ],
  },
  portainer: {
    name: 'Portainer', base: '/api', port: 9443, https: true, try: '/endpoints',
    header: (token) => ({ 'x-api-key': token }), fine: (answer) => Array.isArray(answer),
    looks: [
      look('/system/status'), look('/system/version'), look('/endpoints', { keep: { ...pick('Id Name Type Status'), Snapshots: COUNTS } }), look('/stacks', { keep: STACK }), look('/stacks/{id}', { keep: STACK }),
      look('/endpoints/{id}/docker/containers/json', { ask: { all: /^(0|1|true|false)$/ }, keep: CONTAINER }),
      look('/endpoints/{id}/docker/containers/{container}/json', { keep: { ...pick('Id Name Created RestartCount'), Config: pick('Image'), HostConfig: pick('RestartPolicy'), State: { ...pick('Status Running Paused Restarting OOMKilled ExitCode Error StartedAt FinishedAt'), Health: pick('Status FailingStreak') } } }),
      look('/endpoints/{id}/docker/containers/{container}/stats', { ask: { 'stream!': /^(false|0)$/, 'one-shot': /^(true|1)$/ }, keep: { name: true, memory_stats: pick('usage limit'), networks: true } }),
      look('/endpoints/{id}/docker/version', { keep: pick('Version ApiVersion Os Arch KernelVersion') }), look('/endpoints/{id}/docker/info', { keep: pick('Name ServerVersion OperatingSystem NCPU MemTotal Containers ContainersRunning ContainersPaused ContainersStopped Images Warnings') }),
      look('/endpoints/{id}/docker/system/df', { keep: { LayersSize: true, Images: pick('RepoTags Size Containers'), Volumes: pick('Name UsageData'), Containers: pick('Names Image SizeRw') } }), look('/endpoints/{id}/docker/volumes', { keep: { Volumes: pick('Name Driver CreatedAt') } }),
    ],
    does: [
      [/^(\/endpoints\/[^/]+\/docker\/containers\/)([^/]+)\/(start|stop|restart|pause|unpause|kill)$/, ([, before, id, deed]) => [`${DEEDS[deed]} the container`, id.slice(0, 40), `${before}${id}/json`, deed]],
      [/^\/stacks\/([^/]+)\/(start|stop)$/, ([, id, deed]) => [`${DEEDS[deed]} the stack`, id, `/stacks/${id}`]],
    ],
    deletes: [
      [/^\/endpoints\/[^/]+\/docker\/containers\/([^/]+)$/, ([, id]) => [`the container ${id.slice(0, 40)}`]],
      [/^\/stacks\/([^/]+)$/, ([, id]) => [`the stack ${id}`]],
      [/^\/endpoints\/[^/]+\/docker\/volumes\/([^/]+)$/, ([, name]) => [`the volume ${name.slice(0, 60)}`, 'Everything that a program stored in it is gone for good.']],
      [/^\/endpoints\/[^/]+\/docker\/images\/(.+)$/, ([, name]) => [`the image ${name.slice(0, 60)}`, 'A container that needs it has to load it again.']],
      [/^\/endpoints\/([^/]+)$/, ([, id]) => [`the environment ${id}`, 'Portainer forgets that machine. What runs there goes on.']],
    ],
    grave: /\/prune$/, hard: /\/kill$/,
    heavy: [[/\/containers\/create$|\/exec(\/|$)|\/archive$|\/docker\/(services|plugins|swarm)\/|^\/(stacks|custom_templates)(\/create(\/.*)?|\/\d+)?$/, POWER], [/^\/(users|teams|team_memberships|roles|settings|endpoints|registries)(\/|$)(?!\d+\/docker)/, 'This decides who may do what at Portainer, or what it reaches.']],
  },
  'pi-hole': {
    name: 'Pi-hole', base: '/api', ui: /\/admin(\/.*)?$/, try: '/dns/blocking', session: true, fine: (answer) => typeof answer?.blocking === 'string',
    looks: [
      ...['/dns/blocking', '/stats/summary', '/stats/upstreams', '/stats/query_types', '/history', '/history/clients', '/queries', '/domains', '/groups', '/clients', '/lists', '/network/gateway', '/network/routes', '/network/interfaces', '/network/devices', '/dhcp/leases', '/padd', '/search/{domain}'].map((path) => look(path)),
      ...['client', 'system', 'database', 'ftl', 'host', 'sensors', 'version', 'messages', 'messages/count', 'metrics'].map((path) => look(`/info/${path}`)), ...['dnsmasq', 'ftl', 'webserver'].map((path) => look(`/logs/${path}`)),
      look('/stats/top_domains', { ask: { blocked: /^(true|false)$/, count: NUMBER } }), look('/stats/top_clients', { ask: { blocked: /^(true|false)$/, count: NUMBER } }), look('/stats/recent_blocked', { ask: { count: NUMBER } }),
    ],
    does: [[/^\/dns\/blocking$/, (_, { blocking, timer } = {}) => typeof blocking === 'boolean' && [...switched('blocking', blocking, timer), '/dns/blocking', blocking]]],
    refuse: /^\/auth(\/|$)/, grave: /^\/(teleporter|action\/flush\/.*)$/, heavy: [[/^\/config(\/|$)/, STEERS]],
  },
  adguard: {
    name: 'AdGuard Home', base: '/control', ui: /\/(login\.html|install\.html)?$/, try: '/status', login: true,
    header: (token) => ({ authorization: `Basic ${Buffer.from(token).toString('base64')}` }), fine: (answer) => typeof answer?.protection_enabled === 'boolean',
    looks: [
      look('/status', { keep: pick('version running protection_enabled protection_disabled_duration dns_addresses dns_port dhcp_available') }), look('/stats', { make: statsIn }),
      look('/querylog', { ask: { 'limit!': /^\d{1,3}$/, search: /^[\w.:-]{1,253}$/, reason: /^\w{1,40}$/ }, make: queriesIn }), look('/filtering/check_host', { ask: { 'name!': /^[\w.-]{1,253}$/ } }),
      look('/filtering/status', { keep: { enabled: true, interval: true, filters: pick('name enabled rules_count last_updated'), user_rules: true } }),
      ...['/clients', '/dhcp/status', '/rewrite/list', '/blocked_services/get', '/safebrowsing/status', '/parental/status', '/safesearch/status', '/stats/config', '/querylog/config'].map((path) => look(path)),
    ],
    does: [[/^\/protection$/, (_, { enabled, duration } = {}) => typeof enabled === 'boolean' && [...switched('blocking', enabled, duration / 1000), '/status', enabled]]],
    refuse: /^\/(login|logout|install(\/.*)?)$/, grave: /^\/(stats_reset|querylog_clear|dhcp\/(reset|reset_leases)|update)$/,
    heavy: [[/^\/(dns_config|rewrite\/(add|update)|dhcp\/(set_config|add_static_lease|update_static_lease)|tls\/configure|filtering\/set_rules|access\/set|profile\/update)$/, STEERS]],
  },
  'uptime-kuma': {
    name: 'Uptime Kuma', base: '', port: 3001, ui: /\/(dashboard|status|settings|manage-status-page|add)(\/.*)?$/, try: '/metrics',
    header: (token, path) => ({ authorization: path === '/metrics' ? `Basic ${Buffer.from(`:${token}`).toString('base64')}` : `Bearer ${token}` }),
    fine: (answer, text) => /^monitor_status\{/m.test(text) || /^# HELP /m.test(text),
    looks: [look('/metrics', { make: monitorsIn }), look('/api/info'), look('/api/monitors')], does: [],
  },
};
const isKind = (id) => Object.hasOwn(KINDS, id ?? '');
const kindOf = (one) => (isKind(one.type) ? KINDS[one.type] : { name: one.name, base: '', looks: [], does: [], header: () => one.headers ?? {} });

// ---- Answers in few words ----

const BYTES = new Set(['mem', 'maxmem', 'disk', 'maxdisk', 'used', 'total', 'avail', 'free', 'available', 'usage', 'limit', 'MemTotal', 'TotalMemory', 'LayersSize', 'Size', 'SizeRw']), TIMES = new Set(['starttime', 'endtime', 'Created', 'Time']);
const sized = (bytes) => { const step = Math.min(4, Math.max(0, Math.floor(Math.log2(Math.max(1, bytes)) / 10))); return `${Number((bytes / 1024 ** step).toFixed(step > 2 ? 1 : 0))} ${['bytes', 'KB', 'MB', 'GB', 'TB'][step]}`; };
const lasting = (seconds) => { const parts = [[Math.floor(seconds / 86400), 'day'], [Math.floor(seconds / 3600) % 24, 'hour'], [Math.floor(seconds / 60) % 60, 'minute'], [Math.floor(seconds % 60), 'second']].filter(([much]) => much).slice(0, 2); return parts.map(([much, what]) => `${much} ${what}${much === 1 ? '' : 's'}`).join(' ') || '0 seconds'; };
/** The numbers of Proxmox and Portainer as words, because nobody reads 16647729152 right. */
function plainly(value, zone) {
  if (Array.isArray(value)) return value.map((one) => plainly(one, zone));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, typeof one !== 'number' ? plainly(one, zone) : BYTES.has(name) && one > 1e4 ? sized(one) : name === 'uptime' && one > 0 ? lasting(one)
    : name === 'cpu' && one <= 1 ? `${(one * 100).toFixed(1)} %` : TIMES.has(name) && one > 1e9 ? new Date(one * 1000).toLocaleString('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }) : one]));
}
/** What a card says about a switch for all of the home. */
const switched = (what, on, seconds) => [`Switch ${what} ${on ? 'on' : 'off'}`, !on && seconds > 0 ? `for ${lasting(seconds)}` : ''];
/** What AdGuard Home counted, with only the first ten of each list. */
function statsIn(text) {
  const { time_units: unit, num_dns_queries: asked, num_blocked_filtering: blocked, num_replaced_safebrowsing: harmful, num_replaced_parental: adult, avg_processing_time: seconds, dns_queries: spans = [], top_queried_domains, top_blocked_domains, top_clients } = json(text) ?? {};
  const top = (list) => Object.fromEntries((Array.isArray(list) ? list : []).slice(0, 10).flatMap((one) => Object.entries(Object(one))));
  return { over: `the last ${spans.length || ''} ${unit}`.replace(/\s+/g, ' '), asked, blocked, ...(asked > 0 && { share: `${((blocked / asked) * 100).toFixed(1)} %` }), harmful, adult, ...(seconds >= 0 && { answered: `in ${(seconds * 1000).toFixed(1)} ms` }), blocked_most: top(top_blocked_domains), asked_most: top(top_queried_domains), devices: top(top_clients) };
}
/** Its list of questions, one short line for each. */
function queriesIn(text) { return (Array.isArray(json(text)?.data) ? json(text).data : []).map(({ time, client, client_info: info, question, reason, rules }) => ({ time: String(time).slice(0, 19), from: info?.name || client, name: question?.name, reason, ...(rules?.length && { rule: rules[0]?.text }) })); }
/** Only these fields. */
const kept = (value, keep) => (keep === true || !value || typeof value !== 'object' ? value : Array.isArray(value) ? value.map((one) => kept(one, keep)) : Object.fromEntries(Object.entries(value).filter(([name]) => Object.hasOwn(keep, name)).map(([name, one]) => [name, kept(one, keep[name])])));
const rows = (value) => (Array.isArray(value) ? value.length ? value.map((one) => JSON.stringify(one)).join('\n') : 'An empty list.' : JSON.stringify(value));

/** What Uptime Kuma measures, one line for each thing it watches, instead of a hundred lines for programs. */
function monitorsIn(text) {
  const all = new Map(), word = { 0: 'down', 1: 'up', 2: 'being checked', 3: 'in maintenance' };
  for (const line of text.split('\n')) {
    const [, what, inside, value] = /^(monitor_\w+)\{(.*)\} (\S+)$/.exec(line) ?? [];
    if (!what) continue;
    const about = Object.fromEntries([...inside.matchAll(/([a-z_]+)="((?:[^"\\]|\\.)*)"/g)].map(([, name, said]) => [name, said.replace(/\\(.)/g, (_, sign) => (sign === 'n' ? ' ' : sign))]));
    const id = about.monitor_id ?? `${about.monitor_type} ${about.monitor_name}`, one = all.get(id) ?? { name: about.monitor_name, type: about.monitor_type, at: [about.monitor_url, about.monitor_hostname].find((place) => place && !['null', 'https://', 'http://'].includes(place)) };
    all.set(id, one);
    const span = about.window ? ` ${about.window}` : /_(\d+d)$/.test(what) ? ` ${/_(\d+d)$/.exec(what)[1]}` : '';
    if (what === 'monitor_status') one.status = word[value] ?? value;
    else if (what === 'monitor_response_time') one.answered = value === '-1' ? undefined : `in ${value} ms`;
    else if (what.startsWith('monitor_uptime_ratio')) one[`up${span}`] = `${(value * 100).toFixed(2)} %`;
    else if (what === 'monitor_cert_days_remaining') one.certificate = `${value} days left`;
  }
  return [...all.values()].sort((a, b) => Number(a.status === 'up') - Number(b.status === 'up'));
}

// ---- Where a request goes ----

/** Turns what the AI wrote as a path into an address of this service, or says why not. Only the saved address counts, whatever the path tries. @returns {{ url: URL, path: string }} path: without where the paths of the service begin */
export function addressOf(one, written) {
  const { base } = kindOf(one), root = new URL(one.url), start = root.pathname.replace(/\/$/, '') + base;
  let text = String(written).trim();
  const other = `Not sent. ${one.name} is at ${root.host}, and I only go there. No card can change that.`;
  if (/[\p{C}\\]/u.test(text)) no('Not sent. The path holds a sign that no path has.');
  if (text.includes('[hidden]')) no('Not sent. Leave out the key. It is added by itself.');
  if (/^[a-z][\w+.-]*:/i.test(text)) { const whole = URL.parse(text); if (!whole || !same(whole, root) || whole.username) no(other); text = whole.pathname + whole.search; }
  if (/^\/\//.test(text)) no(other);
  if (!text.startsWith('/')) text = `/${text}`;
  const url = URL.parse(text === start || text.startsWith(`${start}/`) ? text : start + text, root);
  if (!url || !same(url, root) || !(url.pathname === start || url.pathname.startsWith(`${start}/`))) no(other);
  url.hash = '';
  return { url, path: url.pathname.slice(start.length) || '/' };
}
/** The entry of the list that this address fits, with everything behind the question mark. */
function listedAt(one, { url, path }) {
  const given = [...url.searchParams.keys()];
  return kindOf(one).looks.find(({ is, may }) => is.test(path) && new Set(given).size === given.length && (url.search === '' || given.length > 0) && Object.keys(may).every((name) => !name.endsWith('!') || given.includes(name.slice(0, -1)))
    && given.every((name) => { const rule = Object.hasOwn(may, name) ? may[name] : Object.hasOwn(may, `${name}!`) ? may[`${name}!`] : null; return rule?.test(url.searchParams.get(name)); }));
}
/** What went wrong with the line, as a sentence that helps. from: the machine that tried it for the server. */
export function trouble({ code = '' }, { url, name, near }, from) {
  const { hostname, port, protocol } = new URL(url), host = hostOf(new URL(url)), other = protocol === 'https:' ? 'http' : 'https';
  if (code === 'EPUBLIC') return `${hostname} leads to an address on the internet${near ? ' now, and it was one in your home' : ''}. Without HTTPS nothing is sent there.`;
  if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_NODATA'].includes(code)) return `${from ?? 'Your server'} does not find ${host}. Try the number of the machine, such as 192.168.1.20.`;
  if (code === 'ECONNREFUSED') return `${host} is there, but nothing answers${port ? ` on port ${port}` : ''}. Is ${name} running, and is the port right?`;
  if (/SSL|TLS|EPROTO|^HPE_/.test(code)) return `${hostname} does not speak ${protocol.slice(0, -1)} there. Try ${other}:// at the beginning.`;
  if (['ECONNRESET', 'EPIPE'].includes(code)) return `${hostname} ended the line without an answer.${protocol === 'http:' ? ' Perhaps it wants https:// at the beginning.' : ''}`;
  return from ? `${host} does not answer. Is it on, and is ${from} in the same network?` : `${host} does not answer. Is it on? If it stands in another network than your server, add a machine there under Connections first.`;
}

// ---- The saved ones ----

/** print: the certificate the person agreed to. next: one that waits for them. was: what was there before it.
 *  @typedef {{ id: string, type?: string, name: string, url: string, near: boolean, at: number, token?: string, headers?: Record<string, string>, print?: string, next?: string, was?: string, problem?: string }} Service */
const FILE = 'services.json', CHANGED = (name) => `The certificate of ${name} changed. The person has to look at it in the app under Connections. Nothing was sent.`;

export class Services {
  /** The open sessions of Pi-hole. @type {Map<string, { sid: string|null, csrf: string|null }>} */
  #sessions = new Map();
  /** What Beeko itself runs in, so that a card can say when it is about to end itself. */ me;
  /** @param {any} parts @param {{ file?: string, changed?: () => void }} [own] for a machine that belongs to another one, where the list goes to that server and not to phones */
  constructor(parts, { file = FILE, changed } = {}) { this.parts = parts; this.file = file; this.changed = changed; this.me = self(); if (parts.name) this.me.names.push(parts.name); }
  /** @returns {Service[]} */
  all() { return this.parts.store.read(this.file, []); }
  one(id) { return this.all().find((one) => one.id === id); }
  /** Whether it belongs here, also when another machine reaches it. */
  has(id) { return Boolean(this.one(id)) || farServices(this.parts).some((one) => one.id === id); }
  #write(all) { this.parts.store.write(this.file, all); }
  #change(id, more) { this.#write(this.all().map((one) => (one.id === id ? JSON.parse(JSON.stringify({ ...one, ...more })) : one))); }
  /** By its name, as the AI writes it. */
  find(name) {
    const all = this.all(), names = namesOf(this.parts, all);
    return called(all, name) ?? no(names.length ? `There is no service called ${brief(name)}. There are: ${listed(names, 20)}.` : 'No service is connected. The person can do it in the app under Connections.');
  }

  /** Every form of every token, so that none of them reaches the AI, a phone or a log, also when a service repeats what it was sent. */
  secrets(only) {
    const own = (only ? [only] : this.all()).flatMap((one) => {
      const session = this.#sessions.get(one.id), headers = Object.values(kindOf(one).header?.(one.token ?? '', '/metrics') ?? {}), { token = '' } = one;
      return [token, token.split('=').slice(1).join('='), ...(kindOf(one).login ? [token.split(':').slice(1).join(':')] : []), ...headers, ...headers.map((value) => value.replace(/^\w+[ =]/, '')), ...(one.headers?.authorization?.startsWith('Basic ') ? [Buffer.from(one.headers.authorization.slice(6), 'base64').toString().split(':').slice(1).join(':')] : []), session?.sid, session?.csrf];
    }).filter((text) => text?.length > 3);
    return [...new Set(own.flatMap((text) => [text, encodeURIComponent(text), JSON.stringify(text).slice(1, -1), Buffer.from(text).toString('base64').replace(/=+$/, ''), Buffer.from(text).toString('base64url'), text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign])]))].sort((a, b) => b.length - a.length);
  }
  #clean(one, text) { return this.secrets(one).reduce((clean, secret) => clean.replaceAll(secret, '[hidden]'), String(text)); }

  /** What the phones see: no token, and a certificate that waits for the person as an entry of its own. */
  shown() {
    return [...this.all().map((one) => ({
      id: one.id, kind: 'home', name: one.name, text: new URL(one.url).host, may: 'send', ...(one.problem && { problem: one.problem }),
      ...((one.next || one.print) && { tools: [{ name: 'certificate', title: 'Certificate', text: `SHA256 ${one.next ?? one.print}`, ...(one.next && one.was && { was: one.print ? `SHA256 ${one.was}` : one.was }), state: !one.next ? 'ok' : one.was ? 'changed' : 'new', reads: true, on: true }] }),
    })), ...farShown(this.parts)];
  }
  /** Which certificate each phone was shown, so that a yes counts only for that one. */
  prints() { return [...this.all().filter((one) => one.next).map((one) => [one.id, one.next]), ...farServices(this.parts).filter(({ certificate }) => certificate && certificate.state !== 'ok').map(({ id, certificate }) => [id, certificate.text])]; }
  /** All phones hear how it stands. The message belongs to the ability connect, which puts these beside its own. */
  async tell() { if (this.changed) return this.changed(); const { abilities } = await import('../abilities.js'), { getConnections } = abilities.find(({ name }) => name === 'connect').actions ?? {}; for (const phone of this.parts.connected()) getConnections?.(this.parts, phone); }
  #trouble(id, more) { const before = this.one(id); if (before && Object.entries(more).some(([name, value]) => before[name] !== value)) { this.#change(id, more); this.tell(); } }

  // ---- What the page asks for ----

  /** Connects a service, gives it a new token, agrees to its certificate, or takes it away. It is tried first, and only looking counts as trying.
   *  @param {{ id?: string, tested?: string, address?: string, user?: string, password?: string, app?: string, accept?: boolean|string, remove?: boolean }} wanted   setConnection. accept: the one that waits, or on another machine the very one that a phone signed. tested: one of KINDS. app: the name that the person gives another one
   *  @param {any} [phone] */
  async set(wanted, phone) {
    if (wanted.machine || (wanted.id && !this.one(wanted.id) && this.has(wanted.id))) return setFar(this.parts, { ...wanted, name: isKind(wanted.tested) ? KINDS[wanted.tested].name : undefined }, phone, namesOf(this.parts));
    const old = wanted.id && (this.one(wanted.id) ?? no('That service is already gone.')), said = (did, one) => phone && this.parts.told(`${did} ${one.name}`, phone);
    if (old && wanted.remove) { await this.#leave(old); this.#write(this.all().filter((one) => one.id !== old.id)); return said('disconnected', old); }
    if (old && wanted.accept) {
      const print = wanted.accept === true ? old.next : wanted.accept.replace(/^SHA256 /, '');
      if (!print) return;
      if (phone && phone.looked?.get?.(old.id) !== old.next) { this.tell(); no('The certificate changed just now, or your phone was away. Look at it again.'); }
      this.#change(old.id, { print, next: undefined, was: undefined, problem: undefined });
      said('agreed to the certificate of', old);
      try { await this.#try(this.one(old.id)); } catch (error) { if (!(error instanceof PlainError)) throw error; this.#change(old.id, { problem: error.message }); }
      return;
    }
    const type = old ? old.type : wanted.tested, kind = isKind(type) ? KINDS[type] : null;
    if (type && !kind) no('Beeko does not know this service.');
    if (!old && this.all().length >= MOST) no(`There is room for ${MOST} services.`);
    const { url, near } = wanted.address ? await this.#place(wanted.address, kind, type) : old ? { url: new URL(old.url), near: old.near } : no('Enter the address of the service.');
    const stays = old && same(url, new URL(old.url)), secret = wanted.password?.trim(), has = secret ? keyOf(secret, wanted.user?.trim() || (stays && kind?.login ? old.token.split(':')[0] : undefined), kind) : stays ? { token: old.token, headers: old.headers } : {}; // The saved token goes to no other address.
    if (kind && !has.token) no(kind.login ? `Enter the name and the password of ${kind.name}.` : `Enter the token of ${kind.name}.`);
    const others = this.all().filter((one) => one.id !== old?.id), host = url.host, free = (name) => !others.some((one) => one.name.toLowerCase() === name.toLowerCase());
    const given = tidy(wanted.app, 40) || (old?.name ?? kind?.name ?? hostOf(url)), name = free(given) ? given : free(`${given} at ${hostOf(url)}`) ? `${given} at ${hostOf(url)}` : `${given} at ${host} ${others.length + 1}`;
    /** @type {Service} */
    const one = { id: old?.id ?? randomId(6), type, name, url: url.href, near, at: this.parts.clock.now(), ...has, ...(stays && { print: old.print, next: old.next, was: old.was }) };
    if (url.protocol === 'https:' && !one.next) await this.#certificate(one);
    if (!one.next) await this.#try(one);
    if (phone?.deviceId && !this.parts.store.device(phone.deviceId)) no('This phone was removed.');
    this.#sessions.delete(one.id); // It belonged to the token before.
    const clean = JSON.parse(JSON.stringify(one));
    this.#write([...this.all().filter(({ id }) => id !== one.id), clean]);
    said(old ? 'changed' : 'connected', one);
  }
  /** What a phone signs before a machine that belongs to another server connects a service, takes a new token for it or believes its certificate. @returns {Promise<{ title: string, exact: string }>} */
  async card(wanted, me) {
    const old = wanted.id && (this.one(wanted.id) ?? no('That service is already gone.'));
    if (old && wanted.accept) { if (`SHA256 ${old.next}` !== wanted.accept) no('The certificate changed just now. Look at it again.'); return { title: `Trust this certificate of ${nameOf(old.name)}?`, exact: `Address: ${old.url}\nCertificate: ${wanted.accept}` }; }
    const type = old ? old.type : wanted.tested, kind = isKind(type) ? KINDS[type] : null, { url } = wanted.address ? await this.#place(String(wanted.address), kind, type) : old ? { url: old.url } : no('Enter the address of the service.');
    const key = kind?.login ? 'name and password' : 'token';
    return { title: old ? `Let ${me} use a new ${key} for ${nameOf(old.name)}?` : `Let ${me} use ${nameOf(wanted.app || kind?.name || 'this service')}?`, exact: `Address: ${url}\nSigns in: ${wanted.password || old ? `with the ${key} that you typed. It stays on ${me}.` : 'without a token'}` };
  }
  /** For the server that this machine belongs to: no token. */
  told() { return this.shown().map(({ id, name, text, problem, tools }) => ({ id, name, text, type: this.one(id).type, ...(problem && { problem }), ...(tools && { certificate: tools[0] }) })); }
  /** The address as the person typed it, with what they left out. */
  async #place(typed, kind, type) {
    const text = typed.trim(), bare = !text.includes('://'), url = URL.parse(bare ? `https://${text.replace(/^\/+/, '')}` : text) ?? no('That is not an address. It looks like http://192.168.1.20:8080.'), host = hostOf(url);
    const near = isHomeHost(url.hostname) || (isIP(host) ? !isPublic(host) : await this.#leadsHome(host));
    if (near === null) no(trouble({ code: 'ENOTFOUND' }, { url: url.href }, this.parts.name));
    if (bare && near && !kind?.https) url.protocol = 'http:'; // At home hardly anything has a certificate.
    if (!/^https?:$/.test(url.protocol)) no('The address has to begin with http:// or https://.');
    if (url.username || url.password) no('Write the address without a name before an @. What opens the service goes into the field below.');
    if (url.search && !kind) no('Leave out the question mark and what stands behind it. Only the address of the service itself belongs here.');
    if (kind?.port && bare && !/^[^/]*:\d+/.test(text)) url.port = kind.port;
    if (kind) url.pathname = url.pathname.replace(kind.ui ?? /$^/, '').replace(new RegExp(`${type === 'proxmox' ? '/api2(/json)?' : kind.base}/?$`), '') || '/';
    url.search = url.hash = '';
    if (url.protocol === 'http:' && !near) no('This address is on the internet. It has to begin with https://, or everybody on the way can read along.');
    return { url, near };
  }
  /** Whether every address of this name is one at home. null: nobody knows the name. */
  #leadsHome(host) { return new Promise((done) => guardedLookup(() => true, this.parts.net.resolve)(host, { all: true }, (error, list = []) => done(error ? null : list.length > 0 && list.every(({ address }) => !isPublic(address))))); }
  /** A certificate that nobody has signed waits for the person. A valid one needs nothing. */
  async #certificate(one) {
    let found;
    try { found = await lookAt(new URL(one.url), { net: this.parts.net, signal: AbortSignal.timeout(LOOK_MS) }); } catch (error) { throw this.#said(error, one); }
    if (found.known ? !one.print : found.print === one.print) return;
    one.next = found.print; if (one.print) one.was = one.print;
  }
  /** Only looks. A service that Beeko does not know is not asked for anything, because on some devices opening a page already switches something. */
  async #try(one) {
    const kind = isKind(one.type) ? KINDS[one.type] : null, signal = AbortSignal.timeout(LOOK_MS);
    if (!kind) { try { await reach(new URL(one.url), one, this.parts.net, signal); } catch (error) { throw this.#said(error, one); } return; }
    let answer = await this.send(one, 'GET', addressOf(one, kind.try), undefined, signal).catch((error) => { throw this.#said(error, one); });
    if (one.type === 'uptime-kuma' && answer.status === 404) { // Its measurements are a switch of their own, and newer ones have this door too.
      answer = await this.send(one, 'GET', addressOf(one, '/api/monitors'), undefined, signal).catch((error) => { throw this.#said(error, one); });
      if (answer.status === 200 && json(answer.text)?.monitors) return;
      if (answer.status !== 401) no('Uptime Kuma lets nobody in yet. Switch on the API or the metrics in its settings, then try again.');
    }
    const host = hostOf(new URL(one.url));
    if (answer.status === 401 || answer.status === 403) no(refusedBy(kind, host));
    if (answer.status === 429) no(`${kind.name} wants a break after so many attempts. Try again in a quarter of an hour.`);
    if (answer.status >= 300 && answer.status < 400) no(`${host} sends me on to another page. Enter the address where ${kind.name} itself is.`);
    if (answer.status !== 200 || !kind.fine(json(answer.text) ?? {}, answer.text)) no(`${host} answers, but not like ${kind.name}. Check the address and the port.`);
  }
  #said(error, one) { return error instanceof Unknown ? new PlainError(CHANGED(one.name)) : error instanceof Silent && !error.message ? Object.assign(new PlainError(trouble(error, one, this.parts.name)), { sent: error.sent, code: error.code }) : error.name === 'TimeoutError' ? new PlainError(trouble({}, one, this.parts.name)) : error; }

  // ---- One request ----

  /** Sends one request with the token. It never follows a redirect, so the token never goes anywhere else.
   *  @param {Service} one @param {string} method @param {{ url: URL, path: string }} to @param {string|undefined} body @param {AbortSignal} signal */
  async send(one, method, to, body, signal, again = false) {
    const kind = kindOf(one), options = { print: one.print, near: one.near && to.url.protocol === 'http:', net: this.parts.net, signal: AbortSignal.any([signal, AbortSignal.timeout(SLOW_MS)]) };
    if (!kind.session) return ask(to.url, { ...options, method, body, headers: { ...kind.header(one.token, to.path), ...(body !== undefined && { 'content-type': 'application/json' }) } });
    const session = this.#sessions.get(one.id) ?? await this.#enter(one, options);
    const answer = await ask(to.url, { ...options, method, body, headers: { ...(session.sid && { 'x-ftl-sid': session.sid }), ...(session.csrf && { 'x-ftl-csrf': session.csrf }), ...(body !== undefined && { 'content-type': 'application/json' }) } });
    if (answer.status !== 401 || again) return answer;
    this.#sessions.delete(one.id); // It ran out. A request that was refused did nothing.
    return this.send(one, method, to, body, signal, true);
  }
  /** Pi-hole wants to be asked for a session first. */
  async #enter(one, options) {
    const url = addressOf(one, '/auth').url, answer = await ask(url, { ...options, method: 'POST', body: JSON.stringify({ password: one.token }), headers: { 'content-type': 'application/json' } }), { session, error } = json(answer.text) ?? {};
    if (answer.status === 401 || session?.valid === false) throw Object.assign(new PlainError(`${hostOf(url)} did not accept this token.`), { refused: true });
    if (answer.status === 429) no(/seats/.test(error?.key) ? 'Pi-hole has too many open sessions. End some in its settings, or wait half an hour.' : 'Pi-hole wants a short break after so many attempts. Try again in a minute.');
    if (!session?.valid) no(`${hostOf(url)} answers, but not like Pi-hole 6. Check the address. Older versions have another API.`);
    const open = { sid: session.sid ?? null, csrf: session.csrf ?? null };
    this.#sessions.set(one.id, open);
    return open;
  }
  /** Gives the session back, because Pi-hole has only a few. */
  async #leave(one) {
    const open = this.#sessions.get(one.id);
    this.#sessions.delete(one.id);
    if (!open?.sid) return;
    await ask(addressOf(one, '/auth').url, { method: 'DELETE', headers: { 'x-ftl-sid': open.sid, ...(open.csrf && { 'x-ftl-csrf': open.csrf }) }, print: one.print, near: one.near, net: this.parts.net, signal: AbortSignal.timeout(3000) }).catch(() => {});
  }
  close() { for (const one of this.all()) this.#leave(one).catch(() => {}); }

  /** For the tool: sends it, and puts right what stands on the page. looks: it is known that this only looks. @returns {Promise<{ status: number, text: string, cut: boolean }>} */
  async use(one, method, to, body, signal, looks) {
    let answer;
    try { answer = await this.send(one, method, to, body, signal); } catch (error) {
      if (error instanceof Unknown) {
        this.#trouble(one.id, { next: error.print, was: one.print ?? 'One that every device trusts.', problem: undefined }); // Only the certificate counts now.
        no(CHANGED(one.name));
      }
      const gone = `${refusedBy(kindOf(one), hostOf(to.url)).slice(0, -1)} any more.`;
      if (error.refused) this.#trouble(one.id, { problem: gone });
      if (error instanceof Silent && error.sent && !looks) no(`The line to ${one.name} broke after this was sent. It may have happened all the same. Look before you try again.`);
      throw this.#said(error, one);
    }
    if (answer.status === 401 || (answer.status === 403 && kindOf(one).login)) this.#trouble(one.id, { problem: `${refusedBy(kindOf(one), hostOf(to.url)).slice(0, -1)} any more.` });
    else if (answer.status < 400 && one.problem) this.#trouble(one.id, { problem: undefined });
    return answer;
  }
  /** What the AI reads of an answer. */
  say(one, to, { status, reason = '', headers, text, bytes, cut }, found, zone = 'UTC') {
    const type = String(headers['content-type'] ?? ''), whole = json(text), plain = one.type === 'pi-hole' ? (value) => value : (value) => plainly(value, zone);
    let shown = '';
    if (status >= 300 && status < 400) shown = `It wants to send me on to ${String(headers.location ?? 'another page').slice(0, 300)}. I did not follow.`;
    else if (found?.make && status < 300) shown = rows(found.make(text));
    else if (whole !== undefined) { const { data } = whole ?? {}, inner = one.type === 'proxmox' && data !== undefined && status < 300 ? data : whole; shown = rows(found?.keep && status < 300 ? plain(kept(inner, found.keep)) : plain(inner)); }
    else if (/html/i.test(type) || /^\s*<(!doctype|html)/i.test(text)) shown = pageToText(text, to.url.href).text;
    else if (/^(image|audio|video|font)\/|octet-stream|zip|pdf|gzip/i.test(type) || text.includes('\0')) shown = `A file of ${sized(bytes)}, not shown.`;
    else shown = text;
    return this.#clean(one, [`${one.name} answered ${status}${reason && status >= 400 ? ` (${reason})` : ''}.`, shown.trim() || 'There was nothing in the answer.', cut && 'The answer was longer than 2 MB. This is its beginning.'].filter(Boolean).join('\n'));
  }
}
const json = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
const refusedBy = (kind, host) => `${host} did not accept this ${kind.login ? 'name and password' : 'token'}.`;
/** The person pastes what the service showed them. For another one, "Name: value" is a header of its own and a name beside it means a password. */
function keyOf(secret, user, kind) {
  if (/[\r\n]|[^\x20-\x7e]/.test(secret) && !(kind?.session || kind?.login || user)) no('The token holds a sign that no token has. Copy it again.');
  if (kind?.login) return { token: `${user?.trim().replaceAll(':', '') || no(`Enter the name that you use at ${kind.name}.`)}:${secret}` }; // Without a colon in the name, because the first one ends it.
  if (kind) return { token: kind.token ? kind.token(secret) : secret };
  const [, name, value] = /^([A-Za-z][\w-]{1,60}):\s+(\S.*)$/.exec(secret) ?? [];
  if (name && /^(host|connection|content-length|content-type|transfer-encoding|upgrade|expect|te|trailer)$/i.test(name)) no('That header is not a token.');
  return { headers: name ? { [name.toLowerCase()]: value } : { authorization: user?.trim() ? `Basic ${Buffer.from(`${user.trim()}:${secret}`).toString('base64')}` : /^(Bearer|Basic|Token) \S+$/.test(secret) ? secret : `Bearer ${secret}` } };
}
/** Whether something answers there. Nothing is asked. */
async function reach(url, one, net, signal) {
  if (url.protocol === 'https:') return lookAt(url, { net, signal });
  return new Promise((resolve, reject) => {
    const socket = connect({ host: hostOf(url), port: Number(url.port || 80), lookup: guardedLookup((ip) => !isPublic(ip), net.resolve), signal });
    const end = (deed) => { socket.on('error', () => {}); socket.destroy(); deed(); };
    socket.once('connect', () => end(resolve)); socket.once('error', (error) => end(() => reject(new Silent('', { code: signal.aborted ? 'ETIMEDOUT' : error.code ?? 'EPUBLIC' }))));
  });
}

// ---- The tool ----

/** What a card shows: the exact address and content, one line for each. plain: the path without its %20 and %3B. A sign in it that nobody sees, such as a new line, could pretend to be a line of the card. */
const laidOut = (method, url, plain, body) => [`Method: ${method}`, `Address: ${url.href}`, plain && `In plain letters: ${plain.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '\uFFFD')}`, body !== undefined && `Content: ${(body.length > 160 ? JSON.stringify(JSON.parse(body), null, 2) : body).replaceAll('\n', '\n    ')}`].filter(Boolean).join('\n');
const DELETES = /(^|[^a-z])(batch-?delete|delete|remove|unlink|erase|wipe|purge|destroy|prune|reset-?config|factory)/i;
const MOST_BODY = 8000;
/** The switches of all the blocking at home. */
const HOME_WIDE = /^(pi-hole \/dns\/blocking|adguard \/protection)$/;
const NO_LONGER = (one) => `The ${kindOf(one).login ? 'password' : 'token'} of ${one.name} no longer counts.`;
/** An address that switches something must not stand in the chat as a look. */
const meant = (parts, name) => { const far = called(farServices(parts), name); return called(parts.services.all(), name) ?? { ...far, url: `https://${far.text}` }; };
const knows = (parts, name, path) => { try { const one = meant(parts, name); return Boolean(listedAt(one, addressOf(one, path))); } catch { return false; } };
/** What an order does, by its path alone: [what, which one, where to look afterwards, how it should be then, what it means that it is deleted]. */
const orderAt = (kind, method, path, value) => {
  const fits = (list = []) => list.map(([is, make]) => { const found = is.exec(path); return found && make(found, value ?? {}); }).find(Boolean) || [];
  const [gone, means] = method === 'DELETE' ? fits(kind.deletes) : [];
  return method === 'DELETE' ? ['Delete', gone ?? 'this', undefined, undefined, means] : method === 'GET' ? [] : fits(kind.does);
};
const lower = (text) => `${text[0].toLowerCase()}${text.slice(1)}`;
const wants = (parts, { service: name, method, path, body }) => { try { const one = meant(parts, name), [deed, which] = orderAt(kindOf(one), method, addressOf(one, path).path, json(body ?? '')); return deed && which !== 'this' ? ` to ${lower(deed)}${which ? ` ${which}` : ''}` : ''; } catch { return ''; } };

/** @type {import('../tools/index.js').ToolBody} */
export const service = {
  name: 'service', verb: 'reading', changes: true, seconds: 150, where: 'home', works: (parts) => parts.services?.all().length > 0 || farServices(parts).length > 0,
  looks: ({ method = 'GET' }) => method === 'GET',
  title: ({ service: name, method = 'GET', path, body }, parts) => `${method !== 'GET' ? 'Asking' : knows(parts, name, path) ? 'Looking at' : 'Opening an address at'} ${name}${method !== 'GET' ? wants(parts, { service: name, method, path, body }) : ''}`.slice(0, 160),
  async rule({ service: name, method = 'GET', path, body, why }, here) {
    const one = here.services.find(name), kind = kindOf(one), to = addressOf(one, path);
    if (one.next) return { level: 'refuse', text: one.was ? CHANGED(one.name) : `The person has not looked at the certificate of ${one.name} yet. They can do it in the app under Connections. Nothing was sent.` };
    if (kind.refuse?.test(to.path)) return { level: 'refuse', text: `Not sent. This belongs to the sign-in of ${one.name}, and that is done by itself.` };
    if (body !== undefined && method === 'GET') return { level: 'refuse', text: 'Not sent. A GET has no body.' };
    if (body?.includes('[hidden]')) return { level: 'refuse', text: 'Not sent. Leave out the key. It is added by itself.' };
    const value = body === undefined || !body.trim() ? undefined : json(body);
    if (body?.trim() && value === undefined) return { level: 'refuse', text: 'Not sent. body has to be JSON.' };
    const sends = value === undefined ? undefined : JSON.stringify(value); // The card shows what really goes out.
    if (sends?.length > MOST_BODY) return { level: 'refuse', text: 'Not sent. Too long to check on a phone.' };
    const found = { one, to, body: sends, look: method === 'GET' ? listedAt(one, to) : undefined };
    if (found.look) return { level: 'free', found };
    const { url } = to, plainPath = (() => { try { return decodeURIComponent(url.pathname.slice(1) + url.search); } catch { return ''; } })();
    const [deed, which, after, wanted, gone] = orderAt(kind, method, to.path, value);
    // Before the person is asked, Beeko looks what hangs on it. What cannot be reached now needs no card.
    let failed;
    const look = async (from) => {
      try {
        const { status, text } = await here.services.use(one, 'GET', addressOf(one, from), undefined, AbortSignal.any([here.signal, AbortSignal.timeout(DEPENDS_MS)]), true);
        if (status === 401) failed ??= new PlainError(`${NO_LONGER(one)} The person can enter a new one in the app under Connections.`);
        return status === 200 ? json(text) : undefined;
      } catch (error) { here.signal.throwIfAborted(); if (error instanceof PlainError) failed ??= error; throw error; }
    };
    const hangs = method === 'GET' ? null : await hangsOn(look, one, method, to.path, value, { me: here.services.me, lasting });
    if (failed || hangs?.none) return { level: 'refuse', text: `Nothing was sent. ${failed?.message ?? hangs.none}` };
    if (method === 'DELETE' && hangs?.own) return { level: 'refuse', text: `Nothing was sent. Beeko itself runs in there, with everything it knows. No card can allow that. The person can do it at ${one.name} itself.` };
    const heavy = method === 'GET' ? undefined : kind.heavy?.find(([is, , when]) => is.test(to.path) && (!when || when(value ?? {})))?.[1], deletes = !['GET', 'DELETE'].includes(method) && DELETES.test(`${plainPath} ${sends ?? ''}`);
    const grave = method === 'DELETE' || deletes || heavy || hangs?.grave || kind.grave?.test(to.path);
    const what = hangs?.name ? `${method === 'DELETE' ? `the ${hangs.what} ` : ''}${hangs.name}` : which;
    Object.assign(found, { after, wanted, order: deed && what && what !== 'this' && `${lower(deed)} ${what}`, name: typeof wanted === 'boolean' ? 'the blocking' : what, before: hangs?.before });
    return {
      level: grave ? 'serious' : 'ask', found, same: createHash('sha256').update(JSON.stringify([one.id, one.url, one.print, method, url.href, sends, hangs?.name, hangs?.own])).digest('hex'),
      card: {
        about: 'connection', title: deed ? `${deed}${what ? ` ${what}` : ''} at ${one.name}?` : method === 'GET' ? `Open this address at ${one.name}?` : `Send this to ${one.name}?`,
        exact: laidOut(method, url, plainPath && /%/.test(url.pathname + url.search) && `/${plainPath}`, sends), ...(why?.trim() && { said: why }), ...(hangs?.detail && { detail: hangs.detail }),
        warning: [
          ...(hangs?.warning ?? []), gone ?? (method === 'DELETE' && !hangs?.warning.length && DELETING), heavy, deletes && `This seems to delete something. ${DELETING}`, HOME_WIDE.test(`${one.type} ${to.path}`) && wanted === false && 'This counts for every device at home.',
          one.type === 'uptime-kuma' && /^\/api\/push\//.test(to.path) && 'This tells Uptime Kuma that something runs or has failed, whether it is true or not.',
          kind.hard?.test(to.path) && 'It stops at once, like pulling the plug. What was not saved is lost.', kind.grave?.test(to.path) && !hangs && 'This is about everything on it, not about one thing.',
          method === 'GET' && !(one.type === 'uptime-kuma' && /^\/api\/push\//.test(to.path)) && 'Beeko does not know this address. On some devices opening one already switches something.',
        ].filter(Boolean).join(' ') || undefined,
      },
      // One with a question mark may do something else each time, and some doors take a GET for an order.
      ...(method === 'GET' && !url.search && !/^\/api\/push\/|^\/cm$/i.test(to.path) && { always: { kind: 'home', values: ['service', one.id, 'GET', to.path], name: one.name, label: `Open ${to.path.slice(0, 200)} at ${one.name}`, button: 'Always allow this', own: one.name } }),
    };
  },
  async run({ method = 'GET' }, here) {
    const { one: { id }, to, body, look: known, after, name: about, wanted, before, order } = here.rule.found, one = here.services.one(id) ?? no('That service is gone.');
    const answer = await here.services.use(one, method, to, body, here.signal, Boolean(known)), { status } = answer, ok = status < 300;
    const base = kindOf(one).base, from = { outside: one.name, seen: one.name };
    const note = ok && !known && (after ? `This says that ${one.name} took it, not that it is done. Look at ${base}${after} before you say so.` : 'This is only the answer. Look whether it really happened before you say so.');
    const why = status === 401 ? `${NO_LONGER(one)} The person can enter a new one in the app under Connections.` : status >= 400 && method !== 'GET' ? 'It did not work.' : '';
    return { ok, ...from, text: here.services.say(one, to, answer, known, here.store.options().zone || 'UTC'), ...((note || why) && { note: note || why }), ...(after && about && status < 300 && { did: [[about, { id, after, wanted, before }]] }), done: known ? `Looked at ${one.name}` : ok && method === 'GET' ? `Opened an address at ${one.name}` : ok ? (order ? `Asked ${one.name} to ${order}`.slice(0, 200) : `Sent it to ${one.name}`) : `${one.name} answered with error ${status}` };
  },
  /** Looks once more, so that nothing is called done because the service took the order. */
  async check(about, { id, after, wanted, before }, here) {
    const one = here.services.one(id), unknown = { ok: null, text: `I could not see how ${about} is now` };
    if (!one) return unknown;
    const { status, text } = await here.services.send(one, 'GET', addressOf(one, after), undefined, here.signal), now = status === 200 ? json(text) : undefined;
    if (typeof wanted === 'boolean') { const on = now?.blocking !== undefined ? now.blocking === 'enabled' : now?.protection_enabled; return on === undefined ? unknown : { ok: on === wanted, text: `${one.name} ${on ? 'blocks again' : 'does not block now'}` }; }
    const state = String(now?.data?.qmpstatus ?? now?.data?.status ?? now?.State?.Status ?? { 1: 'running', 2: 'stopped' }[now?.Status] ?? ''), runs = state === 'running', off = ['stopped', 'exited', 'created'].includes(state);
    if (!state) return unknown;
    if (['stop', 'shutdown', 'kill'].includes(wanted)) return off ? { ok: true, text: `${about} is off` } : { ok: wanted === 'stop' ? false : null, text: `${about} is not off yet` };
    if (['pause', 'suspend'].includes(wanted)) return { ok: /paused|suspended/.test(state), text: `${about} is ${nameOf(state)}` };
    // Proxmox takes the order and begins a little later, so the old time that it has run for says that it has not restarted yet.
    const old = ['reboot', 'reset'].includes(wanted) && before?.since > 0 && now?.data?.uptime >= before.since;
    return !runs ? { ok: false, text: `${about} does not run` } : old ? { ok: null, text: `${about} has not started again yet` } : { ok: true, text: `${about} is running` };
  },
};
/** The names of all services, also of those that another machine reaches. */
export const namesOf = (parts, own = parts.services?.all() ?? []) => [...own, ...farServices(parts)].map((one) => one.name);
const ADS = ['ads', 'ad blocker', 'blocked', 'Werbung', 'Werbeblocker', 'DNS'];
/** Words of a person that mean one of these services without its name. */
const SPOKEN = { proxmox: ['virtual machine', 'virtual machines', 'VM', 'VMs', 'snapshot', 'homelab', 'virtuelle Maschine'], portainer: ['container', 'containers', 'docker', 'stack', 'homelab'], 'pi-hole': ADS, adguard: ADS, 'uptime-kuma': ['uptime', 'monitor', 'monitors', 'outage'] };
export const spokenOf = (parts) => [...new Set([...(parts.services?.all() ?? []), ...farServices(parts)].flatMap(({ type }) => (Object.hasOwn(SPOKEN, type ?? '') ? SPOKEN[type] : [])))];
const lettersOf = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** The one that the AI means, by its name or by what it is. Two that fit are none. @template T @param {T[]} all @returns {T|undefined} */
export function called(all, name) {
  const wanted = lettersOf(name), fits = all.filter((one) => lettersOf(one.name) === wanted || one.id === name), close = fits.length ? fits : all.filter((one) => one.type && lettersOf(one.type) === wanted);
  return close.length === 1 ? close[0] : undefined;
}
