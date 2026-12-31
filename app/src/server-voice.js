// The voice of the server on this phone: asks for the sentences piece by piece, so that the sound never runs dry, and plays what comes.
// It knows nothing of answers, cards or captions. speaking.js decides who speaks, and says with the phone what fails here.
import { unpack } from '../../shared/adpcm.js';
import { KINDS, SoundLine } from '../../shared/sound-line.js';
import { BREATH, PAUSE, wide } from '../../shared/voices.js';
import { cut, Pace } from './pieces.js';
import { player } from './player.js';

const AHEAD = 8;                             // Seconds of sound that are asked for ahead at most.
const LATE = { loading: 8, first: 4, next: 2.5 }; // So many seconds a sound may be missing when it is due: while the voice is loaded, at the first piece, later.
const HOLE = 0.15, HOLES = 3, STUTTER = 1.5, BACK = 10; // A silence that nobody wanted, in seconds. So many of them inside the pieces, or two with so many seconds together, within ten seconds, and the phone goes on.
const CHARS = 15;                            // Characters a paid voice says in a second. It does not say before how long a sentence takes, so this is where the guess begins.

const lines = new WeakMap(); // By connection.
/** Every part has to be opened, also one nobody wants any more, because they are counted. So all voices on this phone share one count for each connection. */
function listen(link, take) {
  let it = lines.get(link);
  if (!it) {
    lines.set(link, it = { key: null, line: null, takes: new Set() });
    link.onSound = (bytes) => {
      if (!link.soundKey) return;
      if (link.soundKey !== it.key) { it.key = link.soundKey; it.line = new SoundLine(it.key, 'phone'); } // A new one after each reconnect.
      const part = it.line.open(bytes); if (!part) return false;
      for (const one of it.takes) one(part);
    };
  }
  it.takes.add(take);
}

/**
 * connection()   the Connection of now, or null
 * kind           'own' | 'service'
 * on.start(key)  this sentence begins to sound.  on.piece(key, { from, to, seconds })  the part from..to of it (0 to 1) takes so long
 * on.end(key)    it was heard to its end.  on.fail({ key, from, start }, why, error)  from here on the phone has to speak: this sentence from this part, and all after it. start: where the
 *                piece begins that was heard only half. why: what the server said, or 'lost', 'late', and 'line' when the connection is too slow for this sound
 * on.closed()    the sound card plays nothing, somebody has to tap
 */
export function serverVoice({ connection, kind = 'own', on = {}, clock = () => performance.now() / 1000 }) {
  const pace = new Pace(), { rate } = KINDS[kind]; let out = null, count = Math.floor(Math.random() * 2 ** 30), timer = 0, chars = CHARS;
  let todo = [], now = null, sounded = null, spot = null, loud = false, awake = false, since = 0, dry = 0, broken = null, holes = []; // todo: sentences. now: the piece in work. sounded: the sentence that was told last. spot: where the ear is.
  const pieces = new Map(); // By number, in order: what was asked for and not yet heard to its end. whole: all of its sound is here.
  const number = () => (count = (count + 1) % 2 ** 32);
  const long = (piece) => piece.seconds ?? Math.max(piece.got, piece.text.length / chars);
  const owed = () => [...pieces.values()].reduce((sum, piece) => sum + (piece.whole ? 0 : Math.max(0, (piece.seconds ?? 0) - piece.got)), 0);
  const missing = () => [...pieces.values()].find((piece) => !piece.whole);
  const arm = () => { clearTimeout(timer); timer = setTimeout(watch, 250); };

  function next() {
    arm(); if (!out || broken) return;
    for (let one; !now && (one = todo.find((sentence) => sentence.rest));) {
      const ahead = out.ahead + owed(); if (ahead > AHEAD || (one.sound && missing())) return; // watch() or the part that is missing comes back here.
      if (one.sound) { clip(one); continue; }
      const how = kind === 'service' ? { quick: false } : loud ? pace.next(ahead, one) : pace.first(one), [text, rest] = kind === 'service' ? [one.rest, ''] : cut(one.rest, how.most, wide(one.lang)), from = one.done;
      one.done = rest ? 1 - rest.length / one.text.length : 1; one.rest = rest; loud = true;
      return ask({ one, text, from, to: one.done, quick: how.quick, last: !rest });
    }
  }
  function ask(piece) {
    const link = connection(), id = number(), { voice, lang, speed } = piece.one; now = { ...piece, id, at: clock(), got: 0, whole: false }; pieces.set(id, now);
    if (link) listen(link, take);
    if (!link?.send(voice ? { type: 'trySay', id, voice } : { type: 'say', id, text: piece.text, ...(lang && { lang }), ...(speed && { speed }), ...(piece.quick && { first: true }) })) fail('lost');
  }
  /** A sentence whose sound came with the app. */
  function clip(one) {
    const id = number(), seconds = one.sound.length / rate, piece = { one, id, text: one.text, from: 0, to: 1, last: true, at: clock(), got: seconds, seconds, whole: true };
    one.rest = ''; one.done = 1; loud = true; pieces.set(id, piece); on.piece?.(one.key, { from: 0, to: 1, seconds }); place(piece, one.sound, true);
  }
  function take(part) {
    const piece = pieces.get(part.id); if (!piece || part.kind !== kind || piece.whole) return;
    const sound = part.data.length ? Float32Array.from(unpack(part.data), (v) => v / 32768) : new Float32Array(0);
    if (stutters(piece, sound.length)) return tooSlow(piece);
    piece.got += sound.length / rate; piece.whole = part.last; dry = 0; place(piece, sound, part.last);
    if (!part.last) return;
    if (kind === 'service') { piece.seconds = piece.got; if (piece.got > 1) chars = (chars + piece.text.length / piece.got) / 2; on.piece?.(piece.one.key, { from: 0, to: 1, seconds: piece.got }); }
    came(piece);
  }
  /** This sound comes too late, and there was a silence. Is it one too many? A sentence that was not there yet, because it is still being written, makes no such silence. */
  function stutters(piece, some) {
    const { hole } = out, at = clock(); if (!some || !sounded || hole < HOLE || (!piece.got && piece.at > at - hole)) return false;
    holes = [...recent(at), { at, long: hole, inside: piece.got > 0 }];
    return holes.length > 1 && (inside() >= HOLES || silent() > STUTTER);
  }
  const recent = (at) => holes.filter((one) => at - one.at < BACK), silent = () => holes.reduce((sum, { long: more }) => sum + more, 0);
  /** Silences inside a piece are made by the connection: the server had all of it before it sent the first part. */
  const inside = () => holes.filter((one) => one.inside).length;
  const tooSlow = (piece) => { connection()?.send({ type: 'hush' }); fail(inside() > 1 ? 'line' : 'late', undefined, piece); };
  function place(piece, sound, last) {
    const { one, id } = piece, at = out.add(id, sound, last, last ? (piece.last ? one.pause ?? PAUSE : BREATH) : 0);
    if (sounded === one) return;
    sounded = one; setTimeout(() => { if (pieces.get(id) === piece) on.start?.(one.key); }, out.due(at) * 1000); // When it is heard, not when it comes: the sentence before may still sound.
  }
  function came(piece) { if (now === piece && (piece.seconds !== undefined || piece.whole)) now = null; if (!now) next(); }
  function heard(id, stopped) {
    const piece = pieces.get(id); pieces.delete(id);
    if (piece?.last && !piece.cut && !stopped) { todo = todo.filter((one) => one !== piece.one); spot = null; on.end?.(piece.one.key); }
    hand();
  }
  /** What is here already is heard to its end, and then the phone is asked to go on: from this piece, or from where its sound ends. */
  function fail(why, error, piece = now) {
    const { one, from, to, got, id } = piece, at = todo.indexOf(one), all = [...pieces.values()];
    for (const { id: later } of all.slice(all.indexOf(piece) + 1)) pieces.delete(later);
    now = null; todo = todo.slice(0, Math.max(0, at));
    broken = { at: { key: one.key, from: from + (to - from) * Math.min(1, got && got / long(piece)), start: from }, why: broken?.why ?? why, error: broken?.error ?? error };
    if (got) { piece.cut = piece.whole = true; out.add(id, new Float32Array(0), true); } else pieces.delete(id);
    arm(); hand();
  }
  function hand() { if (!broken || pieces.size) return; const { at, why, error } = broken; reset(); on.fail?.(at, why, error); }
  function reset() { clearTimeout(timer); todo = []; now = sounded = spot = broken = null; loud = false; dry = 0; holes = []; pieces.clear(); }
  /** Is a sound due and missing? It counts from the moment when nothing sounds any more, not from the asking. */
  function watch() {
    const piece = missing();
    if (piece && !out.ahead) {
      dry ||= Math.max(piece.at, clock() - 0.25); const most = !awake && since ? Math.max(LATE.loading - (dry - since), LATE.first) : pieces.size > 1 || sounded ? LATE.next : LATE.first;
      holes = recent(clock()); if (clock() - dry > (sounded && holes.length ? Math.min(most, Math.max(HOLE, STUTTER - silent())) : most)) return tooSlow(piece);
    } else dry = 0;
    if (todo.length) next(); else if (pieces.size) arm();
  }

  return {
    /** In the tap itself, or an iPhone stays quiet. */
    open() { out ??= player(rate, { over: heard, closed: () => on.closed?.() }); return out.wake(); },
    /** Somebody is about to listen. The answer comes as "awake". */
    wake() { since = clock(); awake = false; return connection()?.send({ type: 'wakeVoice' }) ?? false; },
    /** A new answer begins. The one before was heard to its end, so the next sentence is a first one again: it is cut for that, and it may take longer. */
    answer() { if (!todo.length && !pieces.size) reset(); },
    /** sentence: { key, text, lang?, speed?, pause?, sound?, voice? }. text is spoken text, see forEar(). sound: a clip of the app at the rate of this voice.
     *  voice: one of the service that is only being tried, and the server knows the words. */
    add(sentence) { if (broken) return; if (!out) this.open(); todo.push({ ...sentence, rest: sentence.text, done: 0 }); next(); },
    /** Only these sentences are still wanted, by their keys. One that was asked for ahead and is not among them is never heard. */
    keep(keys) {
      const at = todo.findIndex((one) => !keys.includes(one.key)); if (at < 0) return;
      const gone = todo.splice(at);
      for (const piece of [...pieces.values()]) if (gone.includes(piece.one)) { pieces.delete(piece.id); out.drop(piece.id); if (now === piece) now = null; }
      if (gone.includes(sounded)) sounded = todo.at(-1) ?? null;
      for (const one of gone) if (keys.includes(one.key)) todo.push({ ...one, rest: one.text, done: 0 });
      next();
    },
    /** The messages "awake", "saying" and "unsaid". */
    hear(message) {
      if (message.type === 'awake') { awake = message.ready; if (awake) dry = 0; return; } // It is loaded only now, so the time for the first piece begins here.
      if (message.type === 'saying') { const piece = pieces.get(message.id); if (!piece) return; piece.seconds = message.seconds; pace.learn(message.seconds, piece.quick, clock() - piece.at); awake = true; on.piece?.(piece.one.key, { from: piece.from, to: piece.to, seconds: message.seconds }); return came(piece); }
      if (message.type !== 'unsaid' || !now || !message.ids.includes(now.id)) return;
      if (message.why === 'failed' && !now.again && !now.got) { const { one, text, from, to, quick, last, id } = now; pieces.delete(id); return ask({ one, text, from, to, quick, last, again: true }); } // Once more, so that one answer keeps one voice.
      fail(message.why, message.error);
    },
    /** The connection broke. A piece that is not all here will never be. */
    lost() { const piece = missing(); if (piece) fail('lost', undefined, piece); },
    /** Quiet now. Returns { key, part }: what was being heard, and how far, from 0 to 1. */
    stop() {
      if (!todo.length && !pieces.size && !broken) return null;
      const at = this.at(); reset(); out?.stop(); connection()?.send({ type: 'hush' }); return at;
    },
    /** Between two pieces and in the pause after them: where the ear was last. */
    at() {
      const it = out?.now(), piece = it && pieces.get(it.id);
      if (piece) spot = { key: piece.one.key, part: piece.from + (piece.to - piece.from) * Math.min(1, it.at / long(piece)) };
      return spot;
    },
    get level() { return out?.now().level ?? 0; }, get out() { return out; }, get pace() { return pace.factor; },
    duck: (yes) => out?.duck(yes), rest: () => out?.rest(),
    close() { reset(); lines.get(connection())?.takes.delete(take); void out?.close(); out = null; },
  };
}
