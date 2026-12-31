// What this phone remembers about itself. Everything about Beeko is kept by the computer.
const first = {
  all: false,        // show everything Beeko can do, and not only what is watched
  aloud: false,      // read answers aloud
  captions: true,    // show the words of a spoken conversation
  voice: '', speed: 1, // voice: which voice of the phone, when the phone speaks
  sounds: true,      // the four small sounds of a conversation
  met: false,        // the person has heard Beeko's voice and answered
  taught: 0,         // in how many conversations it said how to interrupt. TAUGHT in talk.js when the person has done it
  awaited: false,    // the voice was promised, and has not been called ready yet
  lock: true,        // ask for the fingerprint, face or code after five minutes away and before serious things
  finger: false,     // a browser: it has a passkey, so it can ask. The keys themselves are in sign.js
  offered: false,    // the person was asked whether this phone should have one, since it was paired
  left: 0,           // when the app went to the back
  mic: false,        // the person agreed that the browser may send the sound to its maker
  watch: true,       // show the window of a program while Beeko uses it
  last: 0,           // when the last message was written, by the clock of this phone, to know whether to open the chat or home
};

export async function loadPrefs(saved) {
  let now = { ...first, ...(await saved.get('prefs')) };
  const ears = new Set();
  return {
    get: (name) => now[name],
    get all() { return now; },
    set(name, value) {
      if (now[name] === value) return;
      now = { ...now, [name]: value };
      saved.set('prefs', now);
      for (const ear of [...ears]) if (ear.name === name) ear.fn(value);
    },
    /** fn(value) now and after each change. Returns a function that ends it. */
    follow(name, fn) { const ear = { name, fn }; ears.add(ear); fn(now[name]); return () => ears.delete(ear); },
  };
}
