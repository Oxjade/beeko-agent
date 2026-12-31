// Paid voices with the person's own key. The hub calls them, never the phone, so the key stays on the server.
// All of them give the same thing back: 16 bit samples, mono, 24 kHz, in pieces as they arrive. That is also what Beeko's own voice gives.
// Addresses and fields are from the makers' own packages (elevenlabs-js 2.86.0, cartesia-js 6.3.1, @deepgram/sdk 5.24.0) and pages, read on 24 December 2026.

export const RATE = 24_000;
const json = (body, headers) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const between = (value, low, high) => Math.min(high, Math.max(low, value));
const short = (lang) => lang.slice(0, 2).toLowerCase();

/**
 * name, host   who gets the text. Shown to the person before the key is saved
 * voices       the request for the list, and how its answer is read: [{ id, name, about, languages, sample }]
 * say          the request for one sentence. before is the sentence that was said last, so that the tone goes on
 */
export const services = {
  elevenlabs: {
    name: 'ElevenLabs', host: 'api.elevenlabs.io',
    voices: (key) => ['/v2/voices?page_size=100', { headers: { 'xi-api-key': key } }],
    read: ({ voices }) => voices.map((one) => ({ id: one.voice_id, name: one.name, about: one.description ?? '', languages: [...new Set((one.verified_languages ?? []).map((item) => item.language))], sample: one.preview_url })),
    models: ['eleven_v4_turbo', 'eleven_flash_v2_5'], // The second one only when an account does not have the first.
    say: ({ key, voice, text, before, lang, speed, model }) => [`/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=pcm_24000`, json({ text, model_id: model, language_code: short(lang), ...(before && { previous_text: before }), voice_settings: { speed: between(speed, 0.7, 1.2) } }, { 'xi-api-key': key })],
  },
  cartesia: {
    name: 'Cartesia', host: 'api.cartesia.ai',
    voices: (key) => ['/voices?limit=100', { headers: { authorization: `Bearer ${key}`, 'cartesia-version': '2026-08-14' } }],
    read: ({ data }) => data.map((one) => ({ id: one.id, name: one.name, about: one.tagline || one.description || '', languages: [...new Set([one.language, ...(one.locales ?? []).map((item) => short(item.locale))].filter(Boolean))] })),
    models: ['sonic-3.6'],
    say: ({ key, voice, text, lang, speed, model }) => ['/tts/bytes', json({ model_id: model, transcript: text, voice, language: short(lang), generation_config: { speed: between(speed, 0.6, 1.5) }, output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: RATE } }, { authorization: `Bearer ${key}`, 'cartesia-version': '2026-08-14' })],
  },
  deepgram: {
    name: 'Deepgram', host: 'api.deepgram.com',
    voices: (key) => ['/v1/models', { headers: { authorization: `Token ${key}` } }],
    read: ({ tts }) => tts.filter((one) => /^flux-/.test(one.canonical_name)).map((one) => ({ id: one.canonical_name, name: one.name[0].toUpperCase() + one.name.slice(1), about: one.metadata?.accent ?? '', languages: [...new Set((one.languages ?? []).map(short))], sample: one.metadata?.sample })),
    models: [''],
    // mip_opt_out: Deepgram keeps the text only as long as it needs it to make the sound.
    say: ({ key, voice, text, speed }) => [`/v2/speak?${new URLSearchParams({ model: voice, encoding: 'linear16', container: 'none', sample_rate: RATE, mip_opt_out: 'true', ...(speed !== 1 && { speed: (Math.round(between(speed, 0.5, 1.5) * 20) / 20).toFixed(2) }) })}`, json({ text }, { authorization: `Token ${key}` })],
  },
};

/** What the person reads when it does not work. kind says what the app does: 'key' opens the key field, 'credit' and 'busy' go on with Beeko's own voice. */
export class VoiceError extends Error { constructor(kind, text) { super(text); this.kind = kind; } }
function problem({ name }, status, body) {
  const why = body.slice(0, 2000).toLowerCase();
  if (/missing_permission|insufficient_permission|not have (the )?permission/.test(why)) return new VoiceError('key', `This key is not allowed to do that. Give it access to voices and text to speech at ${name}.`);
  if (status === 402 || /quota|insufficient[_ ]credit|out of credit|credits? (are |is )?(used up|exhausted)|payment/.test(why)) return new VoiceError('credit', `Your credit at ${name} is used up.`);
  if (status === 401 || status === 403) return new VoiceError('key', `${name} does not accept this key.`);
  if (status === 404) return new VoiceError('voice', `${name} no longer has this voice. Choose another one.`);
  if (status === 429) return new VoiceError('busy', `${name} is busy. Another voice speaks for now.`);
  return new VoiceError('away', `${name} does not answer properly. Another voice speaks for now.`);
}
async function call(service, [path, request], { signal, base = `https://${service.host}`, wait }) {
  const late = new AbortController(), timer = setTimeout(() => late.abort(), wait); // Only until the answer begins. Sound that is on its way may take longer.
  let answer;
  try { answer = await fetch(base + path, { ...request, redirect: 'error', signal: signal ? AbortSignal.any([signal, late.signal]) : late.signal }); } catch (error) {
    if (signal?.aborted) throw error;
    throw new VoiceError('away', `${service.name} cannot be reached. Another voice speaks for now.`); // The cause may hold the address, never the key.
  } finally { clearTimeout(timer); }
  if (!answer.ok) throw problem(service, answer.status, await answer.text().catch(() => ''));
  return answer;
}

/** The voices of this account. Also the check whether a key works. Those for the person's language come first. */
export async function voicesOf(id, { key, lang = 'en', ...more }) {
  const service = services[id], answer = await call(service, service.voices(key), { wait: 10_000, ...more });
  let all;
  try { all = service.read(await answer.json()); } catch { throw problem(service, 500, ''); }
  const fits = (one) => !one.languages.length || one.languages.includes(short(lang));
  return all.sort((a, b) => fits(b) - fits(a));
}

const works = new Map(); // The model an account has, so that a wrong one is tried only once.
/** One sentence as sound. Stops at once with signal, and then the service makes no more of it. @returns {AsyncGenerator<Buffer>} whole samples only */
export async function* sayWith(id, { key, voice, text, before = '', lang = 'en', speed = 1, signal, base, wait = 6000 }) {
  const service = services[id], known = works.get(id), models = known ? [known] : service.models;
  let answer;
  for (const [i, model] of models.entries()) {
    try { answer = await call(service, service.say({ key, voice, text, before, lang, speed, model }), { signal, base, wait }); works.set(id, model); break; } catch (error) {
      if (i === models.length - 1 || !(error instanceof VoiceError) || !['away', 'voice'].includes(error.kind) || signal?.aborted) throw error;
    }
  }
  let half = null;
  for await (const piece of answer.body) {
    let all = Buffer.from(piece);
    if (half) all = Buffer.concat([half, all]);
    half = all.length % 2 ? all.subarray(-1) : null; // A sample can be cut in two on its way.
    if (all.length > 1) yield half ? all.subarray(0, -1) : all;
  }
}
/** Only for tests. */
export const forget = () => works.clear();
