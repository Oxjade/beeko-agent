// Texts and calls to other people, and what a phone lends.
import { definitions } from './definitions.js';
import { PlainError } from '../checks.js';
import { Lend } from './lend.js';
import { phoneNumber } from './numbers.js';
import { People } from './people.js';
import { makeCall, sendMessage } from './tools.js';
import { askPhone } from './tools-phone.js';

const bodies = [askPhone, makeCall, sendMessage];

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'people', ready: () => true, parts: { people: People, lend: Lend },
  definitions, bodies,
  drawers: [
    { name: 'people', says: 'text or call somebody', tools: ['make_call', 'send_message'], when: ['call', 'text', 'phone', 'sms', 'whatsapp', 'let know', 'anrufen', 'ruf an', 'ruf', 'anruf', 'telefon', 'nachricht', 'llamar', 'llama', 'mensaje', 'appeler', 'appelle', 'téléphone', 'chiama'] },
    { name: 'phone', says: 'where the person is, a photo from their phone, a contact or the calendar of their phone', tools: ['ask_phone'], // Once a calendar is connected, the one of the phone is not needed for "What is on tomorrow?".
      when: ({ connections }) => ['near', 'nearby', 'nearest', 'close by', 'how far', 'from here', 'around here', 'where am i', 'photo', 'picture', 'camera', 'contact', 'phone', 'in der nähe', 'foto', 'wo bin ich', 'cerca de', 'près de',
        ...(connections?.all('calendar').length ? [] : ['calendar', 'appointment', 'meeting', 'am i free', 'i free', 'what do i have', 'my day', 'my week', 'kalender', 'termin', 'agenda', 'rendez-vous'])] },
  ],
  cannot: ({ has }) => (has('send_message') ? null : { missing: ['send a text message or call somebody'] }),
  secrets: ({ people }) => people.secrets(),
  now: ({ people, lend }, phone) => [...(people.call ? [{ type: 'call', call: people.callNow() }] : []), ...lend.waitsFor(phone)],
  sent: ({ lend, people }, message) => { if (message.type === 'cleared') people.cleared(); if (message.type === 'message' && message.message.state === 'waiting') lend.wrote(); },
  left: ({ people, lend }, phone, removed) => { lend.left(phone, removed); if (removed) people.gone(phone.deviceId); },
  errors: { setLine: 'settingsError line', addNever: 'settingsError line', callDo: 'refused call', callVoice: 'settingsError line', lent: 'refused lend' },
  actions: {
    getLine: ({ send, people }, phone) => send(phone, { type: 'line', line: people.view() }),
    async setLine({ people, told }, phone, { type, ...line }) {
      const did = await people.setLine(line);
      people.sendView();
      told(did, phone);
    },
    addNever({ people, told }, phone, { number }) {
      const to = phoneNumber(number, people.country);
      if (!to.number) throw new PlainError(to.why);
      if (people.stopped(to.number)) return;
      people.addNever(to.number, 'Added by hand.', people.nameOf(to.number));
      told(`stopped calls and texts to ${to.shown}`, phone);
    },
    removeNever({ people, told }, phone, { number }) {
      if (!people.stopped(number)) return;
      people.removeNever(number);
      told(`allowed calls and texts to ${phoneNumber(number).shown ?? number} again`, phone);
    },
    callDo: ({ people }, phone, message) => people.do(message),
    callVoice({ people, told }, phone, { do: what }) {
      if (!people.callVoice) return 'This server cannot load a voice for calls yet.';
      const why = people.callVoice.do(what);
      if (!why) people.sendView();
      if (!why && what !== 'stop') told(what === 'load' ? 'started to load the voice for calls' : 'removed the voice for calls', phone);
      return why;
    },
    lent: ({ lend }, phone, { type, ...lent }) => lend.lent(phone, lent),
  },
};
