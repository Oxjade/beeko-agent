// A call that comes in. The hook is answered only when ear and mouth are ready. Until then the caller hears it ring. Twilio waits 15 seconds for the answer.
import { Line } from './line.js';
import { Talk } from './talk.js';
const READY_MS = 11_000;

export async function answerCall({ service, door, talker, order, on = {} }) {
  let hands, wanted, over = false; const end = (text) => { if (over) return; over = true; clearTimeout(late); wanted?.end(); hands?.end(); on.over?.(text); };
  const late = setTimeout(() => end(''), 30_000);
  try {
    hands = talker();
    await Promise.race([Promise.all([hands.ear.ready, hands.voice.ready]).then(() => Talk.prepareAnswer(hands.voice, order)), new Promise((resolve, reject) => { setTimeout(() => reject(new Error('late')), READY_MS); })]);
    wanted = door.expect({ onLine: async (socket) => {
      clearTimeout(late); const line = new Line(socket, service.line, {}), talk = new Talk({ line, ear: hands.ear, voice: hands.voice, think: null, order, on });
      on.handle?.({ stop: () => talk.stop(), note() {}, take: () => false, result: null }); await line.ready;
      try { const text = await talk.takeMessage(); line.close(); end(text); } catch (error) { console.error('A call that came in broke off:', error); line.close(); end(''); }
    } });
    return service.answer(wanted.line);
  } catch { end(''); return service.answer(null, 'Nobody can answer now. Please try again later.'); }
}
