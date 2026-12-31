// The sentences Beeko says that no AI wrote. Each one is also a clip in the app, in each of its voices: app/src/voices/<voice>-<name>.mp3. So they sound at once,
// also when the server is too weak, is busy, or cannot be reached. Whoever changes a sentence makes its clips again: node scripts/voice-clips.mjs
export const LINES = {
  thinking: 'Let me think.', searching: "I'm looking.", reading: "I'm reading.", writing: "I'm writing.", checking: "I'm checking.", sending: "I'm sending it.", running: "I'm on it.",
  still: "I'm still on it.", done: 'Done.',
  confirm: 'Please confirm this on the screen.', 'confirm-again': 'One more to confirm.',
  gone: 'I lost the connection to your server. I will go on when it is back.', back: "I'm back.",
  link: 'The link is in the chat.', code: 'The code is in the chat.', command: 'The exact command is in the chat.', table: 'The table is in the chat.', rest: 'The details are in the chat.',
};
/** What a voice says when somebody tries it on the page "Voice". */
export const SAMPLE = 'I checked your server. The backup ran, and there is plenty of room. Shall I look at anything else?';
/** Only in Beeko's own voice: the first question, the moment the voice is ready, and the conversation in the demo. An answer is said sentence by sentence, so each sentence of the demo has a clip of its own. */
export const BEEKO = {
  hello: 'Hello, I am Beeko. This is my voice, and it can be made on your own server.',
  ready: 'My voice is ready.',
  'demo-well': 'Atlas is running well.', 'demo-attention': 'Atlas needs attention.', 'demo-backup': 'The backup failed last night.', 'demo-container': 'One container keeps restarting.', 'demo-certificate': 'One certificate expires in nine days.', 'demo-ask': 'Shall I start the backup again?',
  'demo-changes': 'This can change how atlas works.',
  'demo-started': 'The backup is running again, and all other services are up.',
  'demo-no-1': 'All right.', 'demo-no-2': 'I left it as it was.',
  'demo-report': 'The backup report is on your phone now.',
  'demo-remind': 'I will remind you at six.',
  'demo-thanks': 'You are welcome.',
};
/** An answer of the demo as a whole: spoken('no') */
export const spoken = (name) => Object.entries(BEEKO).filter(([key]) => key === `demo-${name}` || key.startsWith(`demo-${name}-`)).map(([, text]) => text).join(' ');
const names = new Map([...Object.entries(LINES), ...Object.entries(BEEKO)].map(([name, text]) => [text, name]));
/** The clip of this sentence in this voice, or null when it has none. */
export function clipOf(text, voice) { const name = names.get(text); return name && (LINES[name] || voice === 'beeko') ? `voices/${voice}-${name}.mp3` : null; }
/** Every clip there has to be, as [voice, name of the file without its end, sentence]. */
export const clips = (voices) => voices.flatMap(({ id }) => Object.entries({ '': SAMPLE, ...LINES, ...(id === 'beeko' && BEEKO) }).map(([name, text]) => [id, `${id}${name && `-${name}`}`, text]));
