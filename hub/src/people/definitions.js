// What the model sees of texts, calls and the phone.
import { text, tool, yes } from '../tools/define.js';

export const definitions = [
  tool('ask_phone', 'Borrow one thing from the person\'s phone: its place, a photo they take now, one contact they choose, or some days of its calendar. The phone asks them first.', {
    what: text('What you need.', { enum: ['place', 'photo', 'contact', 'calendar'] }),
    why: text('What it is for, in one short sentence to the person.'),
    exact: yes('Place: to the metre, only when 100 m is too rough.'),
    name: text('Contact: whom you mean, such as Mia.'),
    from: text('Calendar: the first day, such as 2026-12-24. Without it the next 7 days.'),
    to: text('Calendar: the last day.'),
  }, ['what', 'why']),
  tool('make_call', 'Phone a business or a person and talk to them for the person, for example to book a table or ask a price. A computer voice speaks, says so first, and you get back what was said. Where that is not possible, the person\'s phone opens with the number. The person must allow it.', {
    to: text('The number exactly as the person wrote it or as you read it. Never guess. Leave out when you only know the name: then it is looked up, or the person is asked.'),
    name: text('Such as Trattoria Sole.'),
    aim: text('What to reach, complete: what, day, time, how many people, what else is fine.'),
    first: text('Your one sentence after the introduction, such as: I would like to book a table for Friday.'),
    may_say: text('What they may be told, such as the name for the booking.'),
    may_agree: text('What you may agree to, such as: any time from 7 to 8:30 pm. Everything else and all money is asked during the call.'),
  }, ['name', 'aim', 'first']),
  tool('send_message', 'Text another person or a business: as SMS from your own number, else in the person\'s app where they tap Send. The person must allow it. Answers to an SMS appear in the chat by themselves.', {
    to: text('As in make_call.'),
    name: text('Such as Dan Miller.'),
    text: text('The exact text. In an SMS, say who it is from.'),
    app: text('Only when the person names WhatsApp.', { enum: ['sms', 'whatsapp'] }),
  }, ['name', 'text']),
];
