// Checks each message from a phone and calls the right part.
import brand from '../../brand.json' with { type: 'json' };
import { checkFromPhone } from '../../shared/from-phone.js';
import { HOME_LATER, later } from '../../shared/later.js';
import { serviceOf } from '../../shared/voices.js';
import { abilities } from './abilities.js';
import { PlainError } from './checks.js';
import { CLOSED } from './lock.js';
import { connectModel } from './model.js';
import { called } from './name.js';
import { filePart } from './tools/files.js';
import { connectHome } from './tools/home.js';
import { chooseVoice, HELLO, listVoices, savedVoice, voiceView } from './voice.js';

/** @typedef {import('./server.js').Parts} Parts */
/** @typedef {import('./server.js').ConnectedPhone} ConnectedPhone */

// How a problem is reported: as "refused" with the id, or as "settingsError".
const REFUSED = { send: 'send', answer: 'answer', editFact: 'fact', addFact: 'fact', undo: 'undo', setJob: 'job', removePhone: 'phone', renamePhone: 'phone' };
const SETTINGS = { setModel: 'model', setHome: 'home', setOptions: 'options', setVoice: 'voice', setEar: 'voice', voiceFile: 'voice', phoneKey: 'key' };

/** What each message does. It returns nothing, or the reason why it could not be done, written for the person. */
const ACTIONS = {
  send(parts, phone, message) {
    useZone(parts, phone);
    return parts.runs.accept(message, phone.deviceId);
  },
  stop: ({ runs }, phone, message) => runs.stop(message),
  clear: ({ runs }) => runs.clear(),
  unpair: (parts, phone) => { parts.removePhone(phone.deviceId); },
  getPhones: (parts, phone) => sendPhones(parts, phone),
  removePhone(parts, phone, { id }) {
    const name = parts.store.device(id)?.name;
    if (!parts.removePhone(id)) return 'That phone is already gone.';
    if (id !== phone.deviceId) parts.told(`removed ${name}`, phone);
    for (const other of parts.connected()) sendPhones(parts, other);
  },
  renamePhone(parts, phone, { id, name }) {
    const wanted = cleanName(name), devices = parts.store.devices();
    if (!devices.some((device) => device.id === id)) return 'That phone is already gone.';
    if (!wanted) return 'Write a name with letters or numbers.';
    if (devices.some((device) => device.id !== id && device.name === wanted)) return 'Another phone already has that name.';
    parts.store.renameDevice(id, wanted);
    for (const other of parts.connected()) sendPhones(parts, other);
  },
  ping: ({ send }, phone) => send(phone, { type: 'pong' }),
  phoneInfo(parts, phone, { zone, app, can = [], lang = '' }) {
    Object.assign(phone, { zone, app, can, lang: /^[a-z]{2,3}(-[a-z\d]{2,8}){0,3}$/i.test(lang) ? lang : undefined }); // The language goes to other servers, so only what is one.
    if (parts.store.devices().length === 1 || parts.log.state('clock') === phone.deviceId) useZone(parts, phone);
    // Whether it is the app that somebody installed or a page in a browser. The window for computers shows its own page too. This is for the words on the phones and for the line of beeko pair --machine. What counts on another machine stands in its own list, see machines/joined.js.
    const isApp = app !== 'web' || phone.page === `${brand.slug}://app`;
    if (isApp === Boolean(parts.store.device(phone.deviceId)?.keys?.app)) return;
    parts.store.setKeys(phone.deviceId, { app: isApp || undefined });
    parts.machines?.changed(phone);
  },
  answer: ({ allow }, phone, message) => allow.answer(phone, message),
  older: ({ send, log }, phone, { before }) => send(phone, { type: 'history', ...log.chat({ before, limit: 50 }) }),
  async getFile(parts, phone, { id, from }) {
    const part = await filePart(parts, id, from).catch((error) => { console.error('Could not send a file:', error); return { error: 'This file could not be read. Ask me to send it again.' }; });
    parts.send(phone, { type: 'filePart', id, from, ...part });
  },
  getMemory: ({ send, memory }, phone) => send(phone, { type: 'memory', facts: memory.facts() }),
  editFact: ({ memory }, phone, { id, text, when }) => problem(text.trim() ? memory.save({ id, text, when, by: 'person' }) : memory.forget(id)),
  addFact: ({ memory }, phone, { file, text, when }) => problem(memory.save({ file, text, when, by: 'person' })),
  undo: async ({ memory, schedule, connections }, phone, { id }) => (memory.undo(id) || schedule.undo(id) || await connections?.undo(id) ? undefined : 'That can no longer be undone.'),
  getAllowed: ({ send, allow }, phone) => send(phone, { type: 'allowed', entries: allow.list() }),
  removeAllowed: ({ sendAll, allow }, phone, { id }) => { allow.remove(id); sendAll({ type: 'allowed', entries: allow.list() }); },
  setJob: ({ schedule }, phone, message) => problem(schedule.change(message)),
  getSkills: ({ send, skills }, phone) => send(phone, { type: 'skills', skills: skills.list() }),
  async setModel(parts, phone, wanted) {
    const old = parts.store.model();
    const config = await connectModel(wanted, old);
    if (!parts.store.device(phone.deviceId)) return; // Removed while it waited.
    parts.store.setModel(config);
    parts.sendAll({ type: 'settings', settings: parts.settings() });
    if (config.baseUrl !== old.baseUrl) parts.announce(`${parts.store.agentName()} now uses the AI service at ${new URL(config.baseUrl).host}.`);
  },
  async setHome(parts, phone, { url, token, print, remove }) {
    if (!later.smartHome) throw new PlainError(HOME_LATER);
    const old = parts.store.home();
    const config = remove ? null : await connectHome({ url, token, print }, old);
    if (!parts.store.device(phone.deviceId)) return;
    parts.store.setHome(config);
    parts.sendAll({ type: 'settings', settings: parts.settings() });
    if (config && config.url !== old?.url) parts.announce(`${parts.store.agentName()} is now connected to the home at ${new URL(config.url).host}.`);
  },
  async setVoice(parts, phone, wanted) {
    const config = await chooseVoice(wanted, savedVoice(parts.store), { lang: phone.lang, base: parts.voiceBase });
    if (!parts.store.device(phone.deviceId)) return;
    const old = savedVoice(parts.store).service?.id;
    parts.store.setVoice(config);
    parts.sendAll({ type: 'settings', settings: parts.settings() });
    if (config.service && config.service.id !== old) parts.announce(`${parts.store.agentName()} now has a key for ${serviceOf(config.service.id).name}. What it says out loud goes there.`);
  },
  voiceFile({ voiceFile, earFile }, phone, { do: what, of = 'voice' }) { // They tell all phones how far they are, see tellVoice().
    const file = of === 'ear' ? earFile : voiceFile;
    if (!file) return of === 'ear' ? 'This server cannot listen by itself yet.' : 'This server cannot load my voice yet.';
    file.do(what);
  },
  setEar({ earFile }) { if (!earFile) return 'This server cannot listen by itself yet.'; },
  ear({ ear, send }, phone, { do: what, id, lang }) { if (ear) ear.do(phone, { what, id, lang }); else if (what === 'open') send(phone, { type: 'hears', id, is: 'busy' }); },

  async getVoices(parts, phone) { parts.send(phone, { type: 'voices', ...await listVoices(savedVoice(parts.store), { lang: phone.lang, base: parts.voiceBase }) }); },
  trySay: ({ voice: speaker }, phone, { id, voice }) => speaker.try(phone, { id, voice, text: HELLO }),
  wakeVoice: ({ voice, voiceFile }, phone) => { voiceFile?.wake?.(); return voice.wake(phone); },
  say: ({ voice }, phone, sentence) => voice.say(phone, sentence),
  hush: ({ voice }, phone) => voice.hush(phone),
  setOptions(parts, phone, { type, webSearch, ...changes }) { // webSearch: the switch of an older app. It can only turn a search off, because which one it is has to be chosen with setSearch.
    const { store, schedule, sendAll, settings } = parts;
    if (webSearch === false && settings().webSearch) doing.setSearch?.(parts, phone, { type: 'setSearch', use: '' });
    store.changeOptions(changes);
    sendAll({ type: 'settings', settings: settings() });
    schedule.optionsChanged();
  },
  shown: ({ schedule }, phone, { jobs }) => schedule.shown(jobs),
  getChallenge: ({ send, lock }, phone) => send(phone, { type: 'challenge', challenge: lock.challenge(phone) }),
  phoneKey(parts, phone, message) {
    const why = parts.lock.setKey(phone, message);
    if (why) return why;
    for (const other of parts.connected()) sendPhones(parts, other);
  },
  opened: ({ lock }, phone, { proof }) => lock.open(phone, proof),
};

/** The messages of the abilities. errors: how a problem is reported, 'settingsError connection' or 'refused sign'. */
const doing = { ...ACTIONS, ...Object.assign({}, ...abilities.map((one) => one.actions)) }, errors = Object.assign({}, ...abilities.map((one) => one.errors));

/** The name of a phone. It is shown in the terminal and in the chat, so only plain signs stay. */
export const cleanName = (name) => String(name ?? '').replace(/[^\p{L}\p{N} .,'()-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
/** Two phones of the same kind get the same name from the app, so the second one is numbered. */
export function ownName(name, devices) {
  const taken = new Set(devices.map((device) => device.name));
  for (let n = 2, next = name; ; n++) { if (!taken.has(next)) return next; next = `${name.slice(0, 36)} ${n}`; }
}

/** For VoiceFile: how far Beeko's own voice is, to all phones. */
export const tellVoice = (parts) => parts.sendAll({ type: 'voice', voice: voiceView(parts.store, parts.voiceFile.view()) });

const problem = (result) => (result.ok ? undefined : result.text);

/** An hour that was set on a phone is an hour on the clock of that phone. */
const setsHour = ({ type, brief, quiet, checkIn }) => (type === 'setItself' ? Boolean(brief) : type === 'setOptions' && Boolean(quiet || checkIn?.length));

/** The time zone follows the phone the person writes from. That phone then takes it along on a journey, and a computer at home does not take it back. */
function useZone({ store, schedule, sendAll, settings, log }, { zone, deviceId }) {
  const old = store.options().zone;
  if (!zone) return;
  if (log.state('clock') !== deviceId) log.setState('clock', deviceId);
  if (zone === old) return;
  store.changeOptions({ zone });
  sendAll({ type: 'settings', settings: settings() });
  schedule.zoneChanged(old);
}

function sendPhones({ store, connected, send, lock }, phone) {
  const here = new Set(connected().map((item) => item.deviceId));
  const phones = store.devices().map(({ id, name, pairedAt, lastSeen = pairedAt, keys = {} }) => ({ id, name, pairedAt, lastSeen, here: here.has(id), thisOne: id === phone.deviceId, keys: ['tap', 'finger'].filter((by) => keys[by]) }));
  send(phone, { type: 'phones', phones, told: lock.list() });
}

export class Phones {
  /** @param {Parts} parts */
  constructor(parts) { this.parts = parts; }

  /** @param {ConnectedPhone} phone @param {unknown} raw what the phone sent */
  async handle(phone, raw) {
    const checked = checkFromPhone(raw);
    if (!checked) return; // From a newer app.
    let { error } = checked, more;
    const { message } = checked, { lock } = this.parts;
    if (!error) {
      try {
        if (message.type === 'looking') lock.looks(phone, message.on);
        if (lock.isLocked(phone, message)) return void this.parts.send(phone, { type: 'settingsError', about: 'locked', of: message.type, error: CLOSED });
        error = await lock.watch(phone, message, () => { if (setsHour(message)) useZone(this.parts, phone); return doing[message.type]?.(this.parts, phone, message); });
      } catch (failure) {
        if (!(failure instanceof PlainError)) console.error(`Could not do "${raw.type}":`, failure);
        if (failure.print) more = { print: failure.print }; // A certificate that the person has to compare.
        error = failure instanceof PlainError ? failure.message : isFull(failure) ? `The disk of ${called(this.parts.name)} is full, so nothing new can be kept there. Free some space on it, then try again.` : `That did not work on ${called(this.parts.name)}. Try again.`;
      }
    }
    if (!error) return;
    const [how, about] = errors[raw.type]?.split(' ') ?? [];
    if (raw.type === 'opened') this.parts.send(phone, { type: 'settingsError', about: 'locked', of: raw.type, error });
    else if (how === 'settingsError') this.parts.send(phone, { type: how, about, error });
    else if (how && checkedId(checked)) this.parts.send(phone, { type: how, about, id: checkedId(checked), error });
    else if (SETTINGS[raw.type]) this.parts.send(phone, { type: 'settingsError', about: SETTINGS[raw.type], error, ...more });
    else if (REFUSED[raw.type] && checkedId(checked)) this.parts.send(phone, { type: 'refused', about: REFUSED[raw.type], id: checkedId(checked), error });
  }
}
const isFull = ({ code, errcode }) => code === 'ENOSPC' || code === 'EDQUOT' || errcode === 13; // 13 is what the database says.
const checkedId = (checked) => checked.message?.id ?? checked.id;
