// One call from ringing to the result: the service, the door, the ear, the mouth and the talk together. There is no way in here to record anything.
import { Line } from './line.js';
import { aloud, SAY } from './said.js';
import { Talk } from './talk.js';

const HOOK_MS = 12_000;    // So long after somebody answered, the line of sound may take. Then the address does not lead here.
const JOIN_MS = 60_000;    // So long the person's own phone may ring and be answered. Then Beeko goes back to the other side.
const JOINED_S = 3600;     // The two people may talk this long. The limit for Beeko itself does not hold for them.
const ENDS = { busy: ['busy', 'The line was busy.'], 'no-answer': ['no answer', 'Nobody answered.'], failed: ['failed', 'The call could not be put through.'], canceled: ['stopped', 'You ended the call.'] };

/** @param {{ service: any, door: any, talker: () => { ear: any, voice: any, end: () => void, times?: (list: any[]) => void }, think: Function, order: any, on?: any, own?: string }} parts own: the person's own phone, for taking over
 *  order: { to, name, owner, agent, aim, first, tell, agree, callback, voicemail, seconds, hold, today, detect, ready } known: ids of earlier calls, now: the clock, both for the case that the answer of the service gets lost. detect: the service listens too whether a machine answers. ready: answers to usual questions are made while it rings
 *  @returns {{ result: Promise<any>, over: Promise<void>, stop: () => void, note: (text: string) => void, take: () => boolean }} result never rejects. over: when nobody is on the line any more, which is later than the result when the person took over */
export function placeCall({ service, door, talker, think, order, on = {}, own, known = [], now = Date.now }) {
  let tell; const told = new Promise((resolve) => { tell = resolve; });  // The hooks of the service know the id of the call too.
  let talk = null, line = null, id = null, stopped = false, last = '', finish, gone; const say = (word, more) => { if (word !== last || more) { last = word; on.state?.(word, more); } };
  const early = new Promise((resolve) => { finish = resolve; }), over = new Promise((resolve) => { gone = resolve; });
  const none = (outcome, text) => ({ outcome, text, said: [], unsure: [], money: [], read: null, times: [], seconds: 0 });
  const hang = () => { line?.close(); if (id) return service.end(id).catch(() => {}); return undefined; };

  async function run() {
    let hands, wanted, timer, join = null, onDone = null; const quit = new AbortController();
    try {
      say('preparing');
      hands = talker(); await Promise.race([Promise.all([hands.ear.ready, hands.voice.ready]), early]);
      if (stopped) return none('stopped', 'You ended the call.');
      const answered = new Promise((resolve) => {
        const late = () => { timer = setTimeout(() => resolve({ bad: true }), HOOK_MS); };
        wanted = door.expect({
          onLine: (socket) => { clearTimeout(timer); resolve({ socket }); },
          onState: ({ id: call, state }) => { tell({ id: call }); if (state === 'ringing') say('ringing'); else if (state === 'in-progress' && !line) late(); else if (state in ENDS) resolve({ state }); else if (state === 'completed') { onDone?.(); if (!line) resolve({ state: 'failed' }); } },
          onDetect: (who) => { if (who) talk?.second(who); },
          onPress: (fields) => join?.press(fields) ?? service.hang(), onDial: (fields) => join?.dial(fields) ?? service.hang(),
        });
      });
      // The first sentences are made before it rings, so that nobody hears silence.
      const likely = order.ready ? Talk.likely({ think, voice: hands.voice, order, signal: AbortSignal.any([quit.signal, AbortSignal.timeout(15_000)]) }) : null;
      await Promise.race([Talk.prepare(hands.voice, order), early]);
      if (stopped) return none('stopped', 'You ended the call.');
      const from = now(); ({ id } = await service.call({ to: order.to, line: wanted.line, state: wanted.state, detect: order.detect && wanted.detect, seconds: order.seconds + 30 }).catch((error) => lookUp(error, from)));
      say('calling'); if (stopped) { void hang(); return none('stopped', 'You ended the call.'); }
      // Hooks can get lost. The service is asked as well, slowly.
      let asks = 0; const look = setInterval(async () => { if (line || ++asks > 40) { clearInterval(look); return; } const { state } = await service.state(id).catch(() => ({})); if (state === 'in-progress') { if (++late > 2) finishBad?.(); } else if (state === 'completed') finishBad?.(); else if (state in ENDS) finishState?.(state); }, 2500);
      let late = 0, finishBad, finishState; const asked = new Promise((resolve) => { finishBad = () => resolve({ bad: true }); finishState = (state) => resolve({ state }); });
      const first = await Promise.race([answered, asked, early]); clearInterval(look); clearTimeout(timer);
      if (stopped) { void hang(); return none('stopped', 'You ended the call.'); }
      if (first.bad) { void hang(); return none('no way in', `${service.name} could not reach your server at ${door.address}. Check the address under Connections.`); }
      if (first.state) return none(...ENDS[first.state]);
      line = new Line(first.socket, service.line, {});
      talk = new Talk({ line, ear: hands.ear, voice: hands.voice, think, order, on: { ...on, state: say } });
      void likely?.then((found) => { talk.likely = found; });
      await line.ready;
      const result = await talk.run(); hands.times?.(result.times);
      if (result.outcome !== 'taken') { await hang(); return result; }
      say('taken'); // Their own phone is about to ring, and the screen has to say so before it does.
      try { join = joining(hands, wanted, (stop) => { onDone = stop; }); await service.connect(id, { to: own, press: wanted.press, dial: wanted.dial, seconds: JOINED_S }); } catch (error) { void hang(); return { ...result, outcome: 'failed', text: `I could not connect you. ${error.message}` }; }
      if (!await join.done) { void hang(); return stopped ? { ...result, outcome: 'stopped', text: 'You ended the call.' } : { ...result, outcome: 'failed', text: 'You did not take the call on your own phone. I told them that I will call again.' }; }
      const { end } = wanted; wanted = null; say('taken', { joined: true }); void join.over.then(() => { end(); say('over'); gone(); });   // The buttons stay until the two have finished.
      return result;
    } catch (error) { void hang(); return { ...none('failed', error.message ?? 'The call broke off.'), said: talk?.said ?? [] }; } finally { clearTimeout(timer); quit.abort(); wanted?.end(); hands?.end(); }
  }
  /** The answer of the service got lost. It rings all the same, or it does not: the list of calls says it. */
  async function lookUp(error, from) {
    if (!['late', 'gone'].includes(error.code)) throw error;
    for (const ms of [1000, 2500, 4000]) { const heard = await Promise.race([told, new Promise((resolve) => { setTimeout(resolve, ms); })]); if (heard) return heard; const list = await service.placed(order.to, from - 120_000).catch(() => null), found = list?.find((one) => !known.includes(one.id)); if (found) return found; if (list && ms > 2000) throw new Error(`${service.name} did not answer, and there is no call in its list. Nobody was called.`); }
    throw new Error(`${service.name} did not answer. It may have rung there for a moment.`);
  }
  /** The person's own phone rings. Only a pressed 1 joins them: their voicemail would pick up as well. Without it Beeko comes back on a new line and says so. done: true when they are joined. */
  function joining(hands, wanted, listen) {
    let pressed = false, settle, end; const done = new Promise((resolve) => { settle = resolve; }), ended = new Promise((resolve) => { end = resolve; });
    const late = setTimeout(() => settle(false), JOIN_MS); void early.then(() => settle(false));
    listen(() => { settle(pressed); end(); });
    void done.then((yes) => { clearTimeout(late); if (!yes) return; const look = setInterval(async () => { const { state } = await service.state(id).catch(() => ({})); if (state === 'completed' || state in ENDS) { clearInterval(look); end(); } }, 15_000); void ended.then(() => clearInterval(look)); }); // Hooks can get lost.
    return { done, over: ended,
      press(fields) { const key = service.readKey(fields); if (key === '1') { pressed = true; settle(true); return service.join(); } return key ? service.hang() : service.askKey(SAY.press(order.agent ?? 'Beeko', order.name), wanted.press); },
      dial() {
        if (pressed || stopped) return service.hang();
        const words = SAY.notThere(order.owner), back = door.expect({ onLine: async (socket) => { back.end(); const second = new Line(socket, service.line, {}); await second.ready; await second.play(await hands.voice.say(aloud(words))); second.close(); settle(false); } });
        return service.answer(back.line);
      } };
  }
  const result = run().then(async (found) => { if (found.outcome !== 'taken') { say('over', found.outcome); gone(); } return { ...found, id }; });
  return {
    result, over,
    /** At once: the line closes, the service is told, and whoever is on the phone hears nothing more. It also works while the person talks to them. */
    stop() { if (stopped) return; stopped = true; talk?.stop(); void hang(); finish({}); },
    note: (text) => talk?.note(text),
    take: () => (own && talk ? (talk.takeOver(), true) : false),
  };
}
