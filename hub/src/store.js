// Small private files in the person's home folder: phones, settings, schedules, and the texts they can edit.
import { isUtf8 } from 'node:buffer';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import brand from '../../brand.json' with { type: 'json' };
import { later } from '../../shared/later.js';
import { randomId } from '../../shared/protocol.js';

/** keys: what the phone signs a yes with. tap: the open half of its quiet key. finger: the one behind finger, face or PIN, see proof.js. Only pairing again ends them. app: it is the installed app, and no page in a browser.
 *  @typedef {{ id: string, name: string, key: string, pairedAt: number, lastSeen?: number, keys?: { tap?: string, finger?: import('./proof.js').Key, app?: true } }} Device */

/** @typedef {{ baseUrl: string, model: string, key: string,
 *   kind: 'openai'|'ollama',              // which way of talking
 *   tools: 'native'|'text'|'none', images: boolean,
 *   context: number,                      // size of the window in tokens, 0 when not known
 *   cannot: Record<string, any>,          // learned from errors, such as { stream_options: true, max_tokens: 4096 }
 *   note?: string }} ModelConfig          // shown in Settings */
/** print: the only certificate that counts, when Home Assistant made one itself. @typedef {{ url: string, token: string, print?: string }} HomeConfig */
/** @typedef {{ thinking: boolean, quiet: { from: string, to: string }|null, checkIn: string[],
 *   names: { person: string, beeko: string }, zone: string, webSearch: boolean }} Options */

const DAY_MS = 86_400_000;

/** @type {ModelConfig} */
export const DEFAULT_MODEL = {
  baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', key: '', kind: 'openai', tools: 'native', images: true, context: 0, cannot: {},
};
/** @type {() => Options} */
const defaultOptions = () => ({
  thinking: true, quiet: { from: '22:00', to: '08:00' }, checkIn: [], names: { person: '', beeko: brand.name },
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone, webSearch: false,
});

export const homeFolder = () => process.env.BEEKO_HOME || join(homedir(), `.${brand.slug}`);

/** Reads a text file, or returns null when there is none. An editor may have saved it as UTF-16, which begins with a mark, or in an old Windows encoding. */
export function readText(path) {
  let bytes;
  try { bytes = readFileSync(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const wide = { fffe: 'utf-16le', feff: 'utf-16be' }[bytes.toString('hex', 0, 2)];
  return new TextDecoder(wide ?? (isUtf8(bytes) ? 'utf-8' : 'windows-1252')).decode(bytes);
}
/** Reads a JSON file, or returns the fallback when there is none. */
export function readJson(path, fallback) {
  const text = readText(path);
  if (text === null) return fallback;
  let value;
  try { value = JSON.parse(text); } catch {}
  if (value === undefined || (Array.isArray(fallback) && !Array.isArray(value))) throw new Error(`${path} is damaged. Fix it, or move it away to start fresh.`);
  return value;
}
/** Writes a private file in one step, so a crash leaves either the old one or the new one. */
export function writePrivate(path, text) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const draft = `${path}.${process.pid}.tmp`; // The command beeko can write at the same moment.
  writeFileSync(draft, text, { mode: 0o600, flush: true });
  for (let tries = 1; ; tries++) {
    try { return renameSync(draft, path); } catch (error) {
      // On Windows a virus scanner can hold the file for a moment.
      if (tries === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

export class Store {
  constructor(folder = homeFolder()) {
    this.folder = folder;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    chmodSync(folder, 0o700);
  }

  /** The full path of something in the private folder. */
  path(...names) { return join(this.folder, ...names); }
  /** A file of an ability, such as connections.json. Written whole, readable only by this user. */
  read(name, fallback) { return this.#read(name, fallback); }
  write(name, value) { this.#write(name, value); }
  #read(name, fallback) { return readJson(this.path(name), fallback); }
  #write(name, value) { writePrivate(this.path(name), JSON.stringify(value, null, 2)); }

  /** The Markdown files, such as 'memory.md' or 'notes/2026-12-24.md'. Null when there is none. */
  text(name) { return readText(this.path(name)); }
  setText(name, text) {
    const path = this.path(name);
    const old = existsSync(path) ? readFileSync(path) : null;
    // Written back as UTF-8. The encoding was a guess, so the old file is kept.
    if (old && !isUtf8(old)) writePrivate(this.path('replaced', `${Date.now()}-${basename(path)}`), old);
    writePrivate(path, text);
  }

  /** The number of this server, made once. A yes that a phone signs names it, so that it counts nowhere else. */
  id() {
    const { id } = this.#read('server.json', {});
    if (id) return id;
    this.#write('server.json', { id: randomId(9) });
    return this.id();
  }

  // Read from disk each time, so removing a device takes effect while the hub runs.
  /** @returns {Device[]} */
  devices() {
    const seen = this.#read('seen.json', {}), names = this.#read('names.json', {}), keys = this.#read('keys.json', {});
    return this.#read('devices.json', []).map((device) => ({ ...device, name: names[device.id] ?? device.name, lastSeen: seen[device.id] ?? device.lastSeen, ...(keys[device.id] && { keys: keys[device.id] }) }));
  }
  device(id) { return this.devices().find((device) => device.id === id); }
  /** @param {Device} device */
  addDevice(device) { this.#setDevices([...this.devices(), device]); }
  #setDevices(devices) { this.#write('devices.json', devices.map(({ keys, ...device }) => device)); }
  /** In a file of its own, so that it can never bring back a phone that the command beeko removes at the same moment. */
  sawDevice(id, at) { this.#write('seen.json', Object.fromEntries(this.devices().map((device) => [device.id, device.id === id ? at : device.lastSeen]))); }
  /** The name the person gave it, also in a file of its own. */
  renameDevice(id, name) { const names = this.#read('names.json', {}); this.#write('names.json', Object.fromEntries(this.devices().filter((device) => device.id === id || names[device.id]).map((device) => [device.id, device.id === id ? name : names[device.id]]))); }
  /** Its keys, in a file of their own for the same reason. @param {string} id @param {Device['keys']} change */
  setKeys(id, change) { const keys = this.#read('keys.json', {}); this.#write('keys.json', Object.fromEntries(this.devices().filter((device) => device.id === id || keys[device.id]).map((device) => [device.id, { ...keys[device.id], ...(device.id === id && change) }]))); }
  removeDevice(id, at = Date.now()) {
    const devices = this.devices();
    const device = devices.find((item) => item.id === id);
    if (!device) return false;
    this.#write('removed.json', [...this.#read('removed.json', []).slice(-49), { id, key: device.key, at, name: device.name, ...(device.keys && { keys: device.keys }) }]);
    this.#setDevices(devices.filter((item) => item !== device));
    return true;
  }
  /** A phone that was removed. Its key opens nothing any more. It only proves to that phone who tells it so. name and keys: for those who have to forget it too, such as another machine. @returns {{ id: string, key: string, at: number, name?: string, keys?: Device['keys'] }|undefined} */
  removed(id) { return this.#read('removed.json', []).find((device) => device.id === id); }

  /** @returns {ModelConfig} */
  model() { return { ...DEFAULT_MODEL, ...this.#read('model.json', {}) }; }
  setModel(config) { this.#write('model.json', config); }
  changeModel(changes) { this.setModel({ ...this.model(), ...changes }); }

  /** @returns {HomeConfig|null} */
  home() { return later.smartHome ? this.savedHome() : null; }
  /** The same, also while the smart home is switched off: its key stays a secret. @returns {HomeConfig|null} */
  savedHome() { return this.#read('home.json', null); }
  setHome(config) { this.#write('home.json', config); }

  /** Who speaks, and the key of a voice service. See voice.js. */
  voice() { return this.#read('voice.json', null); }
  setVoice(config) { this.#write('voice.json', config); }
  /** How quickly this server speaks: seconds of work for one second of speech, as it was measured last. Undefined when it was never tried. @returns {number|undefined} */
  voicePace() { const pace = this.#read('voice-pace.json', null)?.pace; return Number.isFinite(pace) ? pace : undefined; }
  /** @param {number} [pace] without it the measurement is forgotten */
  keepVoicePace(pace) { if (pace === undefined) rmSync(this.path('voice-pace.json'), { force: true }); else this.#write('voice-pace.json', { pace }); }
  /** Everything that must never leave this server or reach the AI. With the key of a phone any program could speak for it. */
  secrets() { return [this.model().key, this.savedHome()?.token, this.voice()?.service?.key, ...[...this.devices(), ...this.#read('removed.json', [])].map(({ key }) => key)].filter(Boolean); }

  /** @returns {Options} */
  options() {
    const options = { ...defaultOptions(), ...this.#read('settings.json', {}) };
    const { person = '', beeko = '' } = options.names;
    return { ...options, names: { person, beeko: beeko.trim() || brand.name } };
  }
  /** What the person calls the agent. The sentences that code writes for them use this name too. */
  agentName() { return this.options().names.beeko; }
  changeOptions(changes) { this.#write('settings.json', { ...this.#read('settings.json', {}), ...changes }); }

  /** The entries of schedules.json as section 8.1 describes them. */
  schedules() { return this.#read('schedules.json', []); }
  setSchedules(jobs) { this.#write('schedules.json', jobs); }

  /** The entries of allowed.json as section 7.7 describes them. */
  allowed() { return this.#read('allowed.json', []); }
  setAllowed(entries) { this.#write('allowed.json', entries); }

  /** Throws when one of the files is damaged. */
  check() { for (const name of ['id', 'devices', 'model', 'savedHome', 'voice', 'voicePace', 'options', 'schedules', 'allowed']) this[name](); }

  /** Removes long results after 7 days, copies of changed files after 30, and the keys of removed phones after 90. */
  prune(now) {
    const removed = this.#read('removed.json', []), kept = removed.filter(({ at }) => now - at < 90 * DAY_MS);
    if (kept.length < removed.length) this.#write('removed.json', kept);
    for (const [name, days] of [['outputs', 7], ['replaced', 30]]) {
      let files = [];
      try { files = readdirSync(this.path(name)); } catch {} // Not made yet.
      for (const file of files) {
        const path = this.path(name, file);
        if (now - statSync(path).mtimeMs > days * DAY_MS) rmSync(path, { recursive: true, force: true });
      }
    }
  }
}
