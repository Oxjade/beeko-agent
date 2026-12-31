// Beeko's own voices and the services that may speak instead. Used by the hub and by the app, so there is only one list.

/** place, speed, gain: where the voice is in the voice file, how fast is normal for it, and what brings all of them to the same loudness.
 *  The first one is Beeko's voice. The owner chose it by ear on 24 December 2026: nobody changes its place, speed or sound without letting them listen again. */
export const VOICES = [
  { id: 'beeko', name: 'Beeko', text: 'Woman, clear', place: 3, speed: 0.93, gain: 2.57 },
  { id: 'calm', name: 'Calm', text: 'Woman, lower and calm', place: 0, speed: 0.85, gain: 2.9 },
  { id: 'deep', name: 'Deep', text: 'Man, deep', place: 6, speed: 0.84, gain: 2.79 },
];
/** What the voices speak. Anything else is said by the phone: Chinese, Norwegian, Hebrew and Thai, for example, are not in the file. */
export const LANGUAGES = 'ar bg cs da de el en es et fi fr hi hr hu id it ja ko lt lv nl pl pt ro ru sk sl sv tr uk vi'.split(' ');
/** Seconds of silence the phone puts in: after a sentence, after a piece that was cut in the middle, before a new paragraph. */
export const PAUSE = 0.42, BREATH = 0.12, PARAGRAPH = 0.7;
/** Seconds of work for so many seconds of sound, on the server everything was measured on: in 5 rounds when it is quick, otherwise in 8. How much slower or quicker this server is, is learned. */
export const work = (seconds, quick = false) => (0.45 + 0.38 * seconds) * (quick ? 1 : 1.55);
const LETTER = 0.055, WIDE = { ja: 2.2, ko: 2.1, ar: 1.35 }; // Seconds of sound in a letter, and how much more it is where one letter is a whole syllable, or the short vowels are not written.
export const wide = (lang = 'en') => WIDE[lang.slice(0, 2)] ?? 1;
/** About how long a text sounds, as long as nobody has heard it. */
export const soundOf = (letters, { lang, speed = 1 } = {}) => letters * LETTER * wide(lang) / speed;
/** How many letters can be made in so many seconds of work. */
export const lettersIn = (seconds, quick, how) => Math.round((seconds / (quick ? 1 : 1.55) - 0.45) / 0.38 / soundOf(1, how));
/** The server listens by itself only when this is true. It stays false until the licence was read at its source and two real phones were tried. */
export const EAR = false;
export const voiceOf = (id) => VOICES.find((voice) => voice.id === id) ?? null;

/** Why the server does not speak itself, for the person. The hub sends the finished sentence, see pack.js and mouth.js for the reasons. mb: what is free. took: seconds of work for a second of speech. */
export const whyNot = {
  system: () => 'The speaking program does not exist for this kind of system.',
  cores: () => 'It has one processor core. The voice needs two, so that everything else on it stays quick.',
  memory: ({ mb }) => `The voice needs 700 MB of free memory, and your server has ${mb} MB now.`,
  disk: ({ mb }) => `The voice needs 500 MB of free space, and your server has ${mb} MB.`,
  slow: ({ took }) => `It needs ${took.toFixed(1)} seconds for every second of speech, and that would leave gaps.`,
  failed: () => 'The speaking program stopped several times.',
  damaged: () => 'A file of the voice is missing or damaged on your server.',
};
/** Why the file did not arrive. */
export const lost = {
  away: () => 'Your server could not reach GitHub or npm.',
  wrong: () => 'What came was not exactly the right file, so it was deleted.',
  full: () => 'There is not enough space on your server.',
  restart: () => 'Your server was restarted while the file was on its way.',
  held: () => 'Another program holds the file, so it could not be deleted. Try again in a minute.',
  stays: () => 'Your server could not delete the file. Its log says why.',
};

/** What a person has to know before a key is saved. hour: about what one hour of listening costs in US dollars, see the numbers of 24 December 2026.
 *  tried: somebody has listened to it through Beeko with a real key. Until then the app does not show it and the hub takes no key for it. */
export const SERVICES = [
  { id: 'elevenlabs', name: 'ElevenLabs', host: 'api.elevenlabs.io', hour: 2, tried: false, keys: 'https://elevenlabs.io/app/settings/api-keys', needs: 'The key needs two permissions: Text to Speech, and Voices with read access.' },
  { id: 'cartesia', name: 'Cartesia', host: 'api.cartesia.ai', hour: 2.5, tried: false, keys: 'https://play.cartesia.ai/keys' },
  { id: 'deepgram', name: 'Deepgram', host: 'api.deepgram.com', hour: 2.25, tried: false, keys: 'https://console.deepgram.com' },
];
export const serviceOf = (id) => SERVICES.find((service) => service.id === id) ?? null;
/** The services a person can choose. Asked for each time, because a test may try one with a stand-in. */
export const offered = () => SERVICES.filter(({ tried }) => tried);
