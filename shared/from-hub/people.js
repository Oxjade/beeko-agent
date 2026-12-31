// Texts and calls to other people, and what a phone lends.
import { links } from './base.js';

/** ask: Beeko asked the person during the call. you: what the person wrote into it. */
const lines = ({ like, list, text, of }) => list(like({ who: of('us', 'them', 'ask', 'you'), text }));
export const messages = (kit) => {
  const { like, list, text, number, yes, of, id } = kit;
  return {
    lend: { id, what: of('place', 'photo', 'contact', 'calendar'), why: text, until: number, 'exact?': yes, 'name?': text, 'from?': text, 'to?': text, 'warning?': text, 'job?': text },   // until: 0 when it is over. exact: the place to the metre. name: whom to choose. from, to: days like 2026-12-24. warning: Beeko read what others wrote, so no "Always allow" counts. job: the schedule that asks
    call: { call: like({ id, name: text, number: text, state: text, since: number, own: yes, lines: lines(kit), 'question?': like({ question: text, options: list(text) }), 'seconds?': number, 'part?': like({ who: of('us', 'them'), text }), 'joined?': yes }) },   // seconds: how long somebody has been on the line when this left, because the clocks of phone and server differ. part: what is being said right now, not certain yet. joined: the person has taken the call on their own phone, and until then that one rings. state: preparing calling ringing greeting talking menu hold asking machine taken answering over
    line: {
      line: like({
        ready: yes, calls: yes, cost: number, today: like({ calls: number, texts: number, mostCalls: number, mostTexts: number }), never: list(like({ number: text, why: text, at: number })),   // cost: the most one text or call may cost. never: numbers that do not want to hear from Beeko again
        'trouble?': text,   // why no texts come in now
        'service?': text, 'account?': text, 'number?': text, 'numbers?': list(like({ number: text, calls: yes, texts: yes })), 'address?': text, 'way?': of('here', 'unknown'), 'own?': text, 'owner?': text, 'sender?': of('own', 'number'), 'voicemail?': yes, 'incoming?': of('off', 'forward', 'message'), 'detect?': yes, 'trial?': yes, 'voice?': of('none', 'slow', 'ready'),   // voice: for calls. slow: an answer takes longer than somebody on the phone likes to wait
        'callVoice?': like({ state: of('none', 'loading', 'trying', 'ready'), size: number, 'got?': number, 'error?': text, 'weak?': text }),   // the file it needs on the server. size, got: bytes. weak: why it cannot be on this server. Missing on a server that cannot load it
      }),
      'changed?': like({ number: text, text }),                // a number that is new on the list, for "Undo" with removeNever
    },
  };
};
/** open: the button that stays when nothing opened. talk: a call from its first word to its last. */
export const chat = (kit) => {
  const { like, list, text, number } = kit;
  return { 'open?': like({ title: text, links: links(kit) }), 'talk?': like({ name: text, number: text, seconds: number, outcome: text, text, lines: lines(kit), 'read?': text, 'money?': list(text) }) };
};
