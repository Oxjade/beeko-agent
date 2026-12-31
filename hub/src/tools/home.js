// Lights, plugs, heating and doors, through Home Assistant (6.4). Talks only to the one address in home.json.
import { later } from '../../../shared/later.js';
import { PlainError } from '../checks.js';
import { ask, lookAt, Silent, Unknown } from '../machines/pin.js';
import { trouble } from '../machines/service.js';
import { checkBaseUrl } from '../model.js';

/** @typedef {import('./index.js').ToolBody} ToolBody */
/** @typedef {import('./index.js').Here} Here */
/** @typedef {{ id: string, kind: string, name: string, room: string, state: string, more: any }} Device   more: its attributes */

const no = (text) => { throw new PlainError(text); };

/** The states of a large home are a few megabytes. */
const MOST_BYTES = 30_000_000;
const reason = (error, url) => trouble(error, { url, name: 'Home Assistant', near: url.startsWith('http:') });

/** One request. sent tells whether it may have reached Home Assistant, for a request that changes something. */
async function call({ url, token, print }, path, { signal, data } = {}) {
  let answer;
  try {
    // A redirect is an answer like any other, so the token never goes anywhere else.
    answer = await ask(new URL(`${url}/api/${path}`), {
      method: data ? 'POST' : 'GET', body: data && JSON.stringify(data), print, near: url.startsWith('http:'), most: MOST_BYTES,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]),
    });
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Unknown) no('The certificate of Home Assistant changed. Nothing was sent. The person can look at it in the app under Lights and home.');
    throw error instanceof Silent ? Object.assign(new PlainError(reason(error, url)), { sent: error.sent }) : error;
  }
  const { status, text } = answer;
  if (status === 401) no('Home Assistant did not accept the access token.');
  if (status === 403) no('Home Assistant keeps this server out after too many wrong tokens. Take its address out of ip_bans.yaml there, and start Home Assistant again.');
  if (status >= 300) throw Object.assign(new PlainError(status < 400 ? 'That address leads to another page. Enter the one where Home Assistant itself is.' : `Home Assistant answered with error ${status}.`), { sent: status >= 500 });
  return { text: () => text, json: () => { try { return JSON.parse(text); } catch { return no('That is not how Home Assistant answers. Check the address and the port.'); } } };
}

/** Checks the address and token with Home Assistant, for setHome. A saved token only goes to the address it was saved for.
 *  A certificate that nobody signed counts after the person has compared it: the error then has it as print, and they send it back with their yes.
 *  @param {{ url: string, token?: string, print?: string }} wanted @param {import('../store.js').HomeConfig|null} current
 *  @returns {Promise<import('../store.js').HomeConfig>} Throws a PlainError. checkBaseUrl in model.js checks the address and completes it. */
export async function connectHome(wanted, current) {
  const url = checkBaseUrl(wanted.url, 'Home Assistant');
  const typed = (wanted.token ?? '').trim();
  if (/[^\x21-\x7e]/.test(typed)) no('That token has spaces or unusual characters in it. Copy it again.');
  const token = typed || (url === current?.url ? current.token : '') || no('Enter an access token from Home Assistant.');
  const print = url.startsWith('https:') ? await certificate(url, wanted.print ?? (url === current?.url ? current.print : undefined)) : undefined, config = { url, token, ...(print && { print }) };
  if (typeof (await call(config, '')).json()?.message !== 'string') no('That is not how Home Assistant answers. Check the address and the port.');
  return config;
}
/** The one that has to be kept, or nothing when everybody can trust it. @param {string} [agreed] */
async function certificate(url, agreed) {
  const { known, print } = await lookAt(new URL(url), { signal: AbortSignal.timeout(8000) }).catch((error) => { throw new PlainError(reason(error, url)); });
  if (known || print === agreed) return known ? undefined : print;
  throw Object.assign(new PlainError(agreed ? 'The certificate of Home Assistant changed. Did you renew it? If not, something may stand between Beeko and Home Assistant.' : 'Home Assistant made its certificate itself, so nobody else can say if it is the right one. Compare it once.'), { print });
}

// ---- The devices ----

const KINDS = ['light', 'switch', 'fan', 'cover', 'lock', 'climate', 'media_player', 'scene', 'vacuum', 'alarm_control_panel', 'sensor', 'binary_sensor', 'weather'];
const ROOMS = "{% for s in states %}{{ s.entity_id }}|{{ area_name(s.entity_id) or '' }}\n{% endfor %}";
const tidy = (text, max = 60) => String(text ?? '').replace(/[\s\p{C}|]+/gu, ' ').trim().slice(0, max);
/** Names by id, for the words on the phone. */
const names = new Map();
const nameOf = (id) => names.get(id) ?? tidy(String(id ?? '').replace(/^\w+\.(?=\w)/, '').replaceAll('_', ' ')); // light.garden_path is the garden path for a person.
const toDevice = ({ entity_id: id, state, attributes: more = {} }, room = '') => ({ id, kind: id.split('.')[0], name: tidy(more.friendly_name ?? id), room: tidy(room), state: String(state), more });

/** @returns {Promise<Device[]>} */
async function devices({ store, signal }) {
  const [states, rooms] = await Promise.all([
    call(store.home(), 'states', { signal }).then((response) => response.json()),
    call(store.home(), 'template', { signal, data: { template: ROOMS } }).then((response) => response.text()).catch(() => { signal.throwIfAborted(); return ''; }), // Works without rooms too.
  ]);
  const roomOf = new Map(rooms.split('\n').map((line) => line.trim().split('|')));
  const all = states.filter(({ entity_id: id }) => KINDS.includes(id.split('.')[0])).map((item) => toDevice(item, roomOf.get(item.entity_id)));
  for (const { id, name } of all) names.set(id, name);
  return all;
}

const percent = (value, of = 100) => `${Math.round((value / of) * 100)} percent`;
/** Some devices carry words from elsewhere, such as the subject of a mail. Only numbers with a unit and single words are shown. */
function describe({ kind, state, more }) {
  if (kind === 'scene') return 'can be started';
  const unit = tidy(more.unit_of_measurement, 12);
  const main = /^-?\d+([.,]\d+)?$/.test(state) && unit ? `${state} ${unit}` : /^[\p{L}\d_-]{1,20}$/u.test(state) ? state.replaceAll('_', ' ') : '(text, not shown)';
  const has = (name) => Number.isFinite(more[name]);
  return [
    main,
    kind === 'light' && has('brightness') && `brightness ${percent(more.brightness, 255)}`, kind === 'fan' && has('percentage') && percent(more.percentage),
    kind === 'cover' && has('current_position') && `${percent(more.current_position)} open`, kind === 'media_player' && has('volume_level') && `volume ${percent(more.volume_level, 1)}`,
    kind === 'climate' && has('current_temperature') && `now ${more.current_temperature} degrees`, kind === 'climate' && has('temperature') && `set to ${more.temperature} degrees`,
    kind === 'weather' && has('temperature') && `${more.temperature} degrees`,
  ].filter(Boolean).join(', ');
}
const lineOf = (device) => [device.id, device.name, device.room, describe(device)].join(' | ');
const RESTING = /^(off|closed|locked|unavailable|unknown|idle|standby|docked|paused|disarmed|)$/;
const isActive = ({ kind, state }) => !['sensor', 'weather', 'scene'].includes(kind) && !RESTING.test(state);
const fold = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const MOST = 60;

const works = (parts) => later.smartHome && Boolean(parts.store.home()?.token);
const wrapped = { outside: 'the devices in the home', quiet: true }; // A fence, but no mark (6.4).

/** Always free. @type {ToolBody} */
export const homeList = {
  name: 'home_list', verb: 'checking', changes: false, seconds: 10, where: 'home', works,
  title: ({ words }) => (words ? `Looking at "${words.slice(0, 60)}" in the home` : 'Looking at the home'),
  rule: () => ({ level: 'free' }),
  async run({ words = '' }, here) {
    const all = await devices(here);
    const wanted = fold(words).split(/\s+/).filter(Boolean);
    const found = all.filter((device) => (wanted.length ? wanted.every((word) => fold(`${device.name} ${device.id} ${device.room}`).includes(word)) : isActive(device)));
    const perRoom = Object.entries(Object.groupBy(all, ({ room }) => room || 'no room')).map(([room, list]) => `${room} ${list.length}`).join(', ');
    const lines = found.slice(0, MOST).map(lineOf);
    if (found.length > MOST) lines.push(`${found.length - MOST} more. Use a room or device name.`);
    const text = wanted.length ? [found.length ? `Found ${found.length}.` : `Nothing fits "${words}". Rooms: ${perRoom}.`, ...lines]
      : [`${all.length} devices. ${perRoom}.`, found.length ? 'On, open or unlocked now:' : 'Nothing is on, open or unlocked.', ...lines, 'For the others, use a room or device name.'];
    return { ok: true, text: text.join('\n'), done: 'Looked at the home', ...wrapped };
  },
};

// ---- Changing one ----

const near = (name, size = 1, by = 3) => (value) => ({ more }) => Math.abs(more[name] / size - value) <= by;
const state = (...names) => () => (device) => names.includes(device.state);
const running = () => (device) => device.state !== 'off';
const inRange = (low, high, unit) => (value) => (value >= low && value <= high ? value : no(`Not changed. It must be from ${low} to ${high} ${unit}.`));
const share = inRange(0, 100, 'percent');
/** Each action: the service, then how the device looks when it worked. For set: the field, the limits, and the value as Home Assistant wants it. */
const ACTIONS = {
  light: { on: ['turn_on', state('on')], off: ['turn_off', state('off')], set: ['turn_on', near('brightness', 2.55), 'brightness_pct', inRange(1, 100, 'percent')] },
  switch: { on: ['turn_on', state('on')], off: ['turn_off', state('off')] },
  fan: { on: ['turn_on', state('on')], off: ['turn_off', state('off')], set: ['set_percentage', near('percentage', 1, 17), 'percentage', share] }, // Many fans have only 3 speeds.
  climate: { on: ['turn_on', running], off: ['turn_off', state('off')], set: ['set_temperature', near('temperature', 1, 0.5), 'temperature'] },
  cover: {
    open: ['open_cover', state('open', 'opening')], close: ['close_cover', state('closed', 'closing')], stop: ['stop_cover', state('open', 'closed')],
    set: ['set_cover_position', (value) => (device) => near('current_position')(value)(device) || ['opening', 'closing'].includes(device.state), 'position', share],
  },
  lock: { lock: ['lock', state('locked', 'locking')], unlock: ['unlock', state('unlocked', 'unlocking', 'open')] },
  media_player: {
    on: ['turn_on', running], off: ['turn_off', state('off', 'standby')], play: ['media_play', state('playing', 'buffering')], pause: ['media_pause', state('paused', 'idle')],
    stop: ['media_stop', state('idle', 'off', 'standby', 'paused', 'on')], set: ['volume_set', near('volume_level', 0.01), 'volume_level', share, (value) => value / 100],
  },
  scene: { on: ['turn_on', null] }, // Nothing to read back.
  vacuum: { start: ['start', state('cleaning')], stop: ['return_to_base', state('returning', 'docked')] },
};
const INDOORS = ['blind', 'curtain', 'shade', 'shutter', 'awning'];

/** The value of "set" as a plain number, "40 %" gives "40", or a colour as Home Assistant writes it. Undefined when it is neither.
 *  A standing order holds it like this, so that it is compared with what really happens. @param {string} [value] @returns {{ text: string, unit?: string }|undefined} */
export function plainValue(value = '') {
  const [, digits, unit] = /^\s*(-?\d+(?:[.,]\d+)?)\s*(%|percent|°?\s*[cf]|degrees)?\s*$/i.exec(value) ?? [];
  if (digits !== undefined) return { text: String(Number(digits.replace(',', '.'))), unit };
  return /^[a-z ]{3,25}$/i.test(value) ? { text: value.toLowerCase().replaceAll(' ', '') } : undefined;
}
/** What to send, or a PlainError that says what this device can do. */
async function plan(device, action, value, here) {
  const actions = ACTIONS[device.kind] ?? no(`Not changed. Beeko can read ${device.id}, but not change it.`);
  const [service, looksRight, field, limits = (number) => number, convert = (number) => number] = actions[action] ?? no(`Not changed. ${device.id} can only do: ${Object.keys(actions).join(', ')}.`);
  if (action !== 'set') return { service, data: {}, right: looksRight?.() };
  const { text, unit } = plainValue(value) ?? {}, wanted = Number(text);
  if (text === undefined || Number.isNaN(wanted)) {
    if (device.kind === 'light' && text) return { service, data: { color_name: text }, right: state('on')() };
    no(`Not changed. set needs a value: ${device.kind === 'light' ? 'a percentage or a colour name' : device.kind === 'climate' ? 'a temperature' : 'a percentage'}.`);
  }
  if (device.kind === 'climate') {
    const home = (await (await call(here.store.home(), 'config', { signal: here.signal })).json()).unit_system?.temperature?.endsWith('F') ? 'F' : 'C';
    if (/[cf]$/i.test(unit ?? '') && unit.at(-1).toUpperCase() !== home) no(`Not changed. This home uses degrees ${home}.`);
    (home === 'F' ? inRange(45, 82, 'degrees F') : inRange(7, 28, 'degrees C'))(wanted);
  }
  return { service, data: { [field]: convert(limits(wanted)) }, right: looksRight(wanted) };
}

const VERBS = { on: 'Turn on', off: 'Turn off', set: 'Change', open: 'Open', close: 'Close', stop: 'Stop', lock: 'Lock', unlock: 'Unlock', play: 'Play', pause: 'Pause', start: 'Start' };
const DOING = { on: 'Turning on', off: 'Turning off', open: 'Opening', close: 'Closing', stop: 'Stopping', lock: 'Locking', unlock: 'Unlocking', play: 'Playing', pause: 'Pausing', start: 'Starting' };
/** The rows about the home in 7.2. */
function levelOf({ kind, more }, action) {
  if (['light', 'fan', 'media_player', 'climate', 'vacuum'].includes(kind)) return 'free';
  // A cover of an unknown kind may be the garage, and its name may be in any language. So it counts as a door.
  if (kind === 'cover') return INDOORS.includes(more.device_class) ? 'free' : ['close', 'stop'].includes(action) ? 'ask' : 'serious';
  return action === 'unlock' ? 'serious' : 'ask';
}
/** What usually hangs on a plug with such a name. A guess, so it only ever makes Beeko ask more. */
const HANGS = [
  [/router|modem|gateway|fritz|firewall|access.?point|repeater|mesh|wi-?fi|wlan|network|internet|starlink/, 'By its name the network at home needs it. While it is off, nobody can switch it on again from here.'],
  [/server|\bnas\b|proxmox|raspberry|home.?assistant|\bhub\b|zigbee/, 'By its name a machine hangs on it that your home needs. It loses power at once, and what was not saved is lost.'],
  [/freezer|fridge|refrigerat|aquarium|medic|oxygen|\bcpap\b|alarm|pump|smoke/, 'By its name something hangs on it that should not be without power.'],
];
const hangsOn = ({ kind, id, name }, action) => (kind === 'switch' && action === 'off' ? HANGS.find(([is]) => is.test(`${id.replaceAll('_', ' ')} ${name}`.toLowerCase()))?.[1] : undefined);
const stateOf = async (id, { store, signal }) => toDevice(await (await call(store.home(), `states/${id}`, { signal })).json());
const wait = ({ clock, signal }, ms) => new Promise((resolve, reject) => {
  signal.throwIfAborted();
  const timer = clock.later(resolve, ms);
  signal.addEventListener('abort', () => { clock.cancel(timer); reject(signal.reason); }, { once: true });
});

/** found is { device, service, data, right }, the device as Home Assistant describes it. @type {ToolBody} */
export const homeSet = {
  name: 'home_set', verb: 'running', changes: true, seconds: 15, where: 'home', works,
  title: ({ device, action }) => `${DOING[action] ?? 'Changing'} ${nameOf(device)}`,
  async rule({ device: id, action, value }, here) {
    if (!/^[a-z_]+\.[a-z0-9_]+$/.test(id)) no('That is not a device id. Get the exact id from home_list.');
    const device = (await devices(here)).find((item) => item.id === id) ?? no(`There is no device ${id}. Get the exact id from home_list.`);
    const { service, data, right } = await plan(device, action, value, here);
    const found = { device, service, data, right };
    const warning = hangsOn(device, action), level = warning ? 'serious' : levelOf(device, action);
    const act = { kind: 'home', device: id, action, ...(action === 'set' && { value: plainValue(value).text }) };
    const card = { about: 'home', title: `${device.kind === 'scene' ? 'Start the scene' : VERBS[action]} ${device.name}?`, exact: [id, ...Object.values(data)].join(' '), detail: device.kind === 'scene' ? undefined : `It is ${describe(device)} now.${device.kind === 'switch' && action === 'off' && !warning ? ' What hangs on it loses power.' : ''}`, ...(warning && { warning }) };
    if (level === 'free') return { level, found, act, card }; // The card is for the runs of a standing order, see allow.js.
    return {
      level, found, act, same: JSON.stringify([id, service, data]), card,
      ...(level === 'ask' && device.kind !== 'cover' && { always: { kind: 'home', values: [id, action], name: device.name, label: `${VERBS[action]} ${device.name}`, button: 'Always allow this' } }),
    };
  },
  async run(args, here) {
    const { device: { id, kind, name }, service, data, right } = here.rule.found;
    const { store, signal, emit } = here;
    const did = (seen) => [[id, { seen }]];
    const unsure = { ok: false, did: did(), text: `Sent the request for ${id}, but could not confirm that it worked. It may have worked.`, done: `Could not check ${name}` };
    try { await call(store.home(), `services/${kind}/${service}`, { signal, data: { entity_id: id, ...data } }); } catch (error) {
      if (error.sent) return unsure;
      throw error;
    }
    if (!right) return { ok: true, did: did('started'), text: `Started ${id}. A scene has no state to read back.`, done: `Started ${name}` };
    emit({ type: 'status', verb: 'checking', text: `Checking ${name}` });
    let device;
    for (const ms of [1000, 2000]) {
      await wait(here, ms);
      try { device = await stateOf(id, here); } catch { signal.throwIfAborted(); continue; }
      if (right(device)) return { ok: true, did: did(describe(device)), text: `${id} is ${describe(device)} (read back from the device).`, done: `${name} is ${describe(device)}` };
    }
    if (!device) return unsure;
    return { ok: false, did: did(), text: `Sent the request, but ${id} still says ${describe(device)}.`, done: `${name} did not change` };
  },
  /** What run() read back is not asked for again. A device that was too slow then may be right by now. */
  async check(id, { seen }, here) {
    const { device: { name }, right } = here.rule.found;
    if (seen) return { ok: true, text: `${name} ${right ? 'is' : 'was'} ${seen}` };
    const device = await stateOf(id, here).catch(() => null);
    if (!device) return { ok: null, text: `${name} did not answer when I asked again` };
    return { ok: right(device), text: `${name} is ${right(device) ? '' : 'still '}${describe(device)}` };
  },
};
