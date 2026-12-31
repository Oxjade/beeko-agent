// How the server speaks, as the person chose it. The key of a voice service is kept like the key of the AI: in a private file of its own,
// never sent to a phone, never in a log, and hidden from the AI wherever it could turn up.
import { serviceOf, VOICES, voiceOf } from '../../shared/voices.js';
import { PlainError } from './checks.js';
import { VoiceError, voicesOf } from './voice-services.js';

/** @typedef {{ by: 'phone'|'own'|'service', voice: string, service: null|{ id: string, key: string, voice: string, name: string, error?: string } }} Saved */
const FIRST = { by: 'phone', voice: VOICES[0].id, service: null }, NO_FILE = { state: 'none', size: 0 };
/** What a voice says when somebody tries it. */
export const HELLO = 'I checked your server. The backup ran, and there is plenty of room.';

/** @returns {Saved} */
export const savedVoice = (store) => ({ ...FIRST, ...store.voice() });
/** What the phones may know: everything but the key. file: how far Beeko's own voice is, see pack.js. */
export function voiceView(store, file = NO_FILE) {
  const { by, voice, service } = savedVoice(store);
  return { by, voice, file, service: service && { id: service.id, ready: true, voice: service.voice, name: service.name, ...(service.error && { error: service.error }) } };
}
/** An error of a service becomes one sentence for the person. */
const plainly = (error) => (error instanceof VoiceError ? new PlainError(error.message) : error);

/** What setVoice saves. A new key is checked first, by asking for the voices of the account. @returns {Promise<Saved>} */
export async function chooseVoice(wanted, old, { lang = 'en', base } = {}) {
  const { by, voice, service: id, remove } = wanted, key = wanted.key?.trim();
  if (by === 'phone') return { ...old, by };
  if (by === 'own') { if (voice && !voiceOf(voice)) throw new PlainError('I do not have that voice.'); return { ...old, by, voice: voice || old.voice }; }
  if (remove) return { ...old, by: old.by === 'service' ? 'phone' : old.by, service: null };
  if (!serviceOf(id)?.tried) throw new PlainError('Not available yet.'); // Nobody has tried it with a real key so far.
  const known = old.service?.id === id ? old.service : null;
  if (!key && !known) throw new PlainError('Paste the key of the service first.');
  if (!key && !voice) return { ...old, by };
  const all = await voicesOf(id, { key: key || known.key, lang, base }).catch((error) => { throw plainly(error); });
  if (!all.length) throw new PlainError(`${serviceOf(id).name} has no voices for this key.`);
  const one = all.find((item) => item.id === (voice || known?.voice)) ?? (voice ? null : all[0]);
  if (!one) throw new PlainError(`${serviceOf(id).name} no longer has this voice. Choose another one.`);
  return { ...old, by, service: { id, key: key || known.key, voice: one.id, name: one.name } };
}

/** The voices of the service, shortened for the phone. The addresses of their samples stay here: a phone never calls the service itself. */
export async function listVoices({ service }, { lang, base } = {}) {
  if (!service) return { voices: [], error: 'There is no key for a voice service.' };
  try { return { voices: (await voicesOf(service.id, { key: service.key, lang, base })).slice(0, 60).map(({ id, name, about }) => ({ id, name: name.slice(0, 60), ...(about && { about: about.slice(0, 60) }) })) }; } catch (error) {
    if (!(error instanceof VoiceError)) throw error;
    return { voices: [], error: error.message };
  }
}
