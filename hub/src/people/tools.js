// Writing to and calling other people. Both always ask, for one receiver and one text or aim, and there is never an "Always allow".
// With a number of its own Beeko does it (hold, then finger or PIN). Without one, or where it may not, everything is prepared and the person's phone does the last step (a tap).
import { dateWords } from '../../../shared/dates.js';
import { listed } from '../checks.js';
import { borrowed, repeated } from '../connect/rules.js';
import { AMERICA, decentHour, phoneNumber } from './numbers.js';
import { lineOf } from './people.js';
import { claims, SAY } from './said.js';
import { plainSigns, textParts } from './texts.js';
import { ServiceError } from './twilio.js';

const COUNTRY = new Intl.DisplayNames(['en'], { type: 'region' }), UNITED = ['US', 'PR', 'VI', 'GU', 'AS', 'MP'], CONTACT = 'Choose a contact, or write the number.', UNKNOWN = 'The price is not known.';
/** The voice and the ear of a call know only English so far. */
const ENGLISH = [
  'US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'SG', 'ZA', 'IN', 'PH', 'MT', 'GI', 'IM', 'JE', 'GG', 'NG', 'GH', 'KE', 'UG', 'ZM', 'ZW', 'BW', 'NA', 'GM', 'SL', 'LR', 'FJ',
  'JM', 'BS', 'BB', 'TT', 'GY', 'BZ', 'BM', 'KY', 'AG', 'AI', 'DM', 'GD', 'KN', 'LC', 'MS', 'TC', 'VC', 'VG', 'PR', 'VI', 'GU', 'AS', 'MP',
];
const clean = (text, most) => String(text ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, most);
/** The name of somebody, without any number in it: the real one stands behind it on the card, and a second one could be taken for it. */
const nameIn = (text) => clean(text, 60).replace(/\+?\(?\d[\d\s().\-/]{4,}\d/g, (found) => (found.replace(/\D/g, '').length > 5 ? '' : found)).replace(/^[\s,:;()]+|[\s,:;(]+$/g, '').replace(/[\s,]*,\s*/g, ', ');
const refuse = (text) => ({ level: 'refuse', text }), figure = (amount) => (amount < 0.1 ? amount.toFixed(3).replace(/0$/, '') : amount.toFixed(2));
const minutes = (seconds) => (seconds < 60 ? `${seconds} seconds` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} minutes`);
const joined = (...parts) => parts.flat().filter(Boolean).join(' ') || undefined;
/** The rows of a card, one fact in each. The phone shows them with the label above. All that a yes covers stands in here and not beside it, because this is what the phone signs. */
const rows = (...pairs) => pairs.filter(([, words]) => words).map(([label, words]) => `${label}: ${words}`).join('\n');
/** "The gate code is 4711", "Passwort: Sommer". Not a zip code. */
const hasCode = (text) => (/\b(?:pin|otp|tan|clave|senha)\b|(?<!zip |post|area |country )code\b|passw|kennwort|contrase|c[oó]digo|codice|mot de passe/i.test(text) && /\d{4,8}/.test(text)) || /(?:password|passwort|kennwort|contraseña|mot de passe)\s*(?:is|ist|es|est|:|=)/i.test(text);
/** Whoever asks on the phone for a number to call back hears the person's own one, so the card has to say it. */
const mayTell = (tell, own) => `${tell ? tell.replace(/[\s.,;]+$/, '') : 'Only the goal'}${own ? `, and your number ${phoneNumber(own).shown} if they ask` : ''}`;

/** What the person chose when they were asked, by the one use of the tool. The rule runs again after a yes, and with other words after "Edit". @type {WeakMap<object, string>} */
const chosen = new WeakMap();
/** Asks the person for the number, with the contacts of their phone. So the AI has nothing to guess and nothing to pass on. */
async function askFor(name, found, here) {
  if (chosen.has(here)) return { number: chosen.get(here) };
  const { people, ask } = here;
  const question = found.length ? { question: `Which number of ${name}?`, options: found.slice(0, 4).map(({ number }) => phoneNumber(number).shown) } : { question: `Who is ${name}? ${CONTACT}` };
  const { answered, text } = await ask({ ...question, pick: 'contact' });
  if (!answered) return { no: `There is no number for ${name}, and the person did not choose one. ${text}` };
  const [number] = people.given(text, name);
  if (!number) return { no: `There is no number for ${name}. The person was asked for it and answered: "${clean(text, 300)}"` };
  chosen.set(here, number);
  return { number };
}

/** Who is meant: the number, where it comes from, and everything about it that the person has to see. free: the person's phone may choose the receiver itself. */
async function receiver(args, here, { free = false } = {}) {
  const { people, run, store } = here, name = nameIn(args.name), home = people.country, me = store.agentName(), warnings = [];
  let given = args.to;
  if (!given) {
    if (!name) return { no: refuse('Say who that is, with name.') };
    const found = await people.look(name);
    if (free && !found.length) return { to: null, name, place: '', from: null, warnings };
    const { number, no } = found.length === 1 ? found[0] : await askFor(name, found, here);
    if (no) return { no: refuse(no) };
    given = number;
  }
  const to = phoneNumber(given, home);
  if (!to.ok) return { no: refuse(to.why) };
  const { from: where, wrote, added, line, at, near, outside } = await people.origin(to.number, run), code = to.shown.split(' ')[0];
  if (!where) {
    return { no: refuse(near ? `The person wrote ${near}, and you gave ${to.shown}. That is a different number. Use exactly what they wrote.`
      : 'That number occurs nowhere: not in what the person wrote, not in memory and not in anything you read. Look it up, or leave "to" out and the person is asked.') };
  }
  if (near) warnings.push(`You wrote ${near}. This is a different number.`);
  if (where === 'plan' && outside) warnings.push(`The schedule "${clean(line, 60)}" was made after ${me} read something from outside. The number may come from there. Compare it before you allow this.`);
  if (where === 'read') warnings.push(`${me} read this number somewhere. It did not come from you. Compare it before you allow this.`);
  if (where === 'wrote') warnings.push(`This number wrote to you first, on ${dateWords(at, { zone: store.options().zone, weekday: false })}. You have not confirmed who it is.`);
  if (name) warnings.push(await people.mixUp(name, to.number));
  const toll = to.kind === 'free' && to.number.startsWith('+1'), country = toll ? 'toll-free number, North America' : COUNTRY.of(to.country) ?? to.country;
  if (home && to.country !== home && !(toll && AMERICA.has(home))) warnings.push(toll ? 'This is a toll-free number of North America. From abroad it can cost money.' : `This number is abroad, in ${country}.`);
  warnings.push(to.warn);
  const from = {
    you: added ? `You gave ${me} this number. ${me} added the country code ${code}.` : wrote ? `You gave ${me} this number.` : 'You chose this number.', memory: `From ${me}'s memory: "${clean(line, 120)}".`,
    contacts: `From your contacts: ${clean(line, 60)}.`, plan: `It stands in your schedule "${clean(line, 60)}".`, known: 'You have allowed this number before.',
  }[where] ?? null;
  return { to, name: name || to.shown, place: `${to.shown}, ${country}`, from, warnings };
}
function hourWarning({ clock, store }, to) {
  const there = decentHour(to, clock.now(), { near: store.options().zone });
  return !there.ok && `It is ${there.time} there now.`;
}
/** What goes out and comes from something else that was read: a mail can ask for the code from the next one. What this person wrote or said themselves may go back to them. */
function comesFrom(text, { to, name }, here) {
  const known = to && here.people.nameOf(to.number), about = to ? [to.shown, `${known}, ${to.shown}`].map((who) => `a message from ${who}`).concat([name, known].map((who) => `the call with ${who}`)) : [], from = repeated(text, about, here);
  return [borrowed(text, here, { about }), from.length > 0 && `It repeats words from ${listed(from)}.`];
}
/** The person's own apps with everything filled in. Without a number they choose the receiver there. */
const links = {
  sms: (to, text) => ({ label: 'Open in Messages', url: `sms:${to?.number ?? ''}?body=${encodeURIComponent(text)}` }),
  whatsapp: (to, text) => ({ label: 'Open in WhatsApp', url: `https://wa.me/${to?.number.slice(1) ?? ''}?text=${encodeURIComponent(text)}` }),
  tel: (to) => ({ label: 'Open in Phone', url: `tel:${to.number}` }),
};
const OPENED = {
  sent: (what, name) => ({ ok: true, text: `The person sent the text to ${name} from their own phone.`, done: `You sent the text to ${name}` }),
  opened: (what, name) => (what === 'text'
    ? { ok: true, text: `The person's own app opened with the text to ${name}. Whether they sent it cannot be seen from here. Do not say that it was sent. Say: "It is ready in your messages app."`, done: `Opened the text to ${name}` }
    : { ok: true, text: `The phone app of the person opened with the number of ${name}. They call by themselves. You do not know what came of it.`, done: `Opened the call to ${name}` }),
  cancelled: (what, name) => ({ ok: false, text: `The person closed the ${what} to ${name} without ${what === 'text' ? 'sending it' : 'calling'}. Do not offer it again unless they ask.` }),
};
/** What came of the last step on the phone. Nothing opened: the button stays under the answer, and nobody says that it is done. */
function byPhone(what, name, open, { did, run }) {
  if (OPENED[did]) return OPENED[did](what, name);
  run.message.open = { title: what === 'text' ? `Text to ${name}` : `Call to ${name}`, links: open };
  return { ok: true, text: `Allowed, but the phone has not opened it yet. A button for it stays under your answer. Tell the person to tap it. Do not say that it was ${what === 'text' ? 'sent' : 'called'}.`, done: `Ready on your phone: the ${what} to ${name}` };
}

/** @type {import('../tools/index.js').ToolBody} */
export const sendMessage = {
  name: 'send_message', verb: 'sending', changes: true, seconds: 60, where: 'web',
  title: ({ name, to }) => `Writing to ${clean(name, 60) || to || 'somebody'}`,
  async rule(args, here) {
    const { people, store } = here, app = args.app === 'whatsapp' ? 'whatsapp' : 'sms', mine = !people.service || app === 'whatsapp', me = store.agentName();
    const text = plainSigns(args.text).trim();
    if (!text || text.length > 1000) return refuse(text ? 'That text is too long. Keep it under 1000 characters.' : 'The text is empty.');
    const { no, to, name, place, from, warnings } = await receiver(args, here, { free: mine });
    if (no) return no;
    const code = hasCode(text) && 'This text holds a code or a password. Codes are often asked for by thieves.', night = to && hourWarning(here, to), read = comesFrom(text, { to, name }, here);
    const who = to ? (name === to.shown ? place : `${name}, ${place}`) : `${name}, whom you choose there`;
    const why = !mine && people.problem('texts', to), parts = textParts(text), cost = mine || why ? {} : await people.cost(to, 'texts', parts);
    if (why) return refuse(why);
    if (mine || cost.no) {
      const open = app === 'whatsapp' ? [links.whatsapp(to, text), links.sms(to, text)] : [links.sms(to, text), links.whatsapp(to, text)], stop = to && people.stopped(to.number);
      return {
        level: 'ask', edit: 'text', found: { to, name, text, mine: true, open }, same: JSON.stringify([to?.number, text, cost.no ?? mine, app]),
        card: {
          about: 'message', title: `Text ${name} yourself`, exact: `${rows(['To', who])}\n\n${text}`, detail: joined(cost.no, 'Your own app opens with this text. You send it there.', from),
          warning: joined(warnings, read, night, code, stop && `This number is on your list "Never call or write to". ${stop.why}`), hand: { open, copy: [] },
        },
      };
    }
    const { number } = people.line(), price = cost.amount ? `About ${figure(cost.amount)} ${cost.unit}${UNITED.includes(to.country) || to.country === 'CA' ? ' plus carrier fees' : ''}` : UNKNOWN;
    return {
      level: 'serious', edit: 'text', found: { to, name, text, mine }, same: JSON.stringify([to.number, text, mine, number]),
      card: {
        about: 'message', title: `Send a text to ${name}`, exact: `${rows(['To', who], ['From', `${phoneNumber(number).shown}, ${me}'s number`], ['Costs', parts > 1 ? `${price}${cost.amount ? ',' : ''} ${parts} parts` : price])}\n\n${text}`,
        detail: from ?? undefined, warning: joined(await people.twice('text', to.number, text), warnings, read, night, code),
      },
    };
  },
  async run(args, here) {
    const { rule: { found: { to, name, text, mine, open }, edited }, people, signal } = here, theirs = edited && `The person changed the words on the card. These count: "${text}"`;
    if (mine) { const result = byPhone('text', name, open, here); return { ...result, text: joined(result.text, theirs) }; }
    let sent;
    try { sent = await people.text({ to, name, body: text, signal }); } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
      if (error.code === 21610) people.addNever(to.number, 'They answered STOP and do not want any more texts.', name);
      return { ok: false, text: error.message };
    }
    const { id, state, why } = sent, did = [[`text ${id}`, { id, name }]];
    if (['failed', 'undelivered'].includes(state)) return { ok: false, text: joined(`The text to ${name} did not arrive.`, why) };
    return { ok: true, text: `${state === 'delivered' ? 'Delivered' : 'Sent, not yet reported as delivered'}: the text to ${name}, ${to.shown}. An answer appears in the chat by itself.${theirs ? ` ${theirs}` : ''}`, done: `Texted ${name}`, did };
  },
  async check(about, { id, name }, { people }) {
    const { state, why } = await people.service.textState(id);
    if (/undelivered|failed/.test(state)) return { ok: false, text: joined(`The text to ${name} did not arrive.`, why), failed: true };
    return state === 'delivered' ? { ok: true, text: `${name} received the text` } : { ok: null, text: `The text to ${name} is on its way` };
  },
};

/** @type {import('../tools/index.js').ToolBody} */
export const makeCall = {
  name: 'make_call', verb: 'sending', changes: true, seconds: 660, where: 'web',
  title: ({ name, to }) => `Calling ${clean(name, 60) || to || 'somebody'}`,
  async rule(args, here) {
    const { people, store } = here, me = store.agentName(), line = people.line(), [aim, first, tell, agree] = [clean(args.aim, 400), clean(args.first, 200), clean(args.may_say, 300), clean(args.may_agree, 300)];
    if (!aim || !first) return refuse('Give aim and first.');
    if (claims(first, line?.owner)) return refuse('The first sentence says that a person is speaking. You are a computer program that calls for them. Write it again.');
    const { no, to, name, place, from, warnings } = await receiver(args, here);
    if (no) return no;
    const none = !people.service ? `${me} has no number of its own for calls yet.` : !line.address ? `${me}'s number has no address for calls yet.` : !people.talker ? `${me} has no voice for calls yet.` : null;
    let mine = none ?? await people.noVoice(to) ?? await people.callVoice?.noRoom(here.run) ?? null;
    const why = !mine && people.problem('calls', to), cost = mine || why ? {} : await people.cost(to, 'calls'), number = [['Number', place], ['Number', from]];
    if (why) return refuse(why);
    mine ??= cost.no;
    if (mine) {
      const open = [links.tel(to)], stop = people.stopped(to.number);
      return {
        level: 'ask', found: { to, name, mine: true, open }, same: JSON.stringify([to.number, aim, mine]),
        card: {
          about: 'call', title: `Call ${name} yourself`, exact: rows(...number, ['Goal', aim]), detail: `${mine} Your phone app opens with this number, and you call.`,
          warning: joined(warnings, hourWarning(here, to), stop && `This number is on your list "Never call or write to". ${stop.why}`), hand: { open, copy: [] },
        },
      };
    }
    const own = line.sender === 'own', shown = phoneNumber(own ? line.own : line.number).shown, leaves = Boolean(line.voicemail && line.own);
    return {
      level: 'serious', found: { to, name, aim, first, tell, agree }, same: JSON.stringify([to.number, aim, first, tell, agree, line.owner, line.own, shown, leaves, Boolean(line.detect)]),
      card: {
        about: 'call', title: `Call ${name}`,
        // Whom it calls stands first, because a wrong number is the worst mistake here.
        exact: rows(
          ...number, [/^\p{Lu}[\p{L}\p{N} ]{0,24}$/u.test(me) ? `${me} says first` : 'First words', `"${SAY.opening(line.owner)} ${first}"`], ['Goal', aim], ['May tell', mayTell(tell, line.own)], ['May agree to', agree || 'Nothing without asking you'],
          ['If a machine answers', leaves ? 'Leaves your name and your number' : 'Hangs up'], ['They see', `${shown}, ${own ? 'your own number' : `${me}'s number`}`], ['Costs at most', cost.amount ? `${figure(cost.amount)} ${cost.unit}, for 5 minutes` : `${UNKNOWN} At most 5 minutes`],
        ),
        detail: `You can read along, help, take over and hang up.${line.own ? ' Taking over is a second call, to your phone, and costs extra.' : ''}`,
        warning: joined(await people.twice('call', to.number, aim), warnings, comesFrom([aim, first, tell, agree].join('\n'), { to, name }, here), hasCode(`${aim} ${first} ${tell} ${agree}`) && 'In this call a code or a password may be said. Codes are often asked for by thieves.', !ENGLISH.includes(to.country) && `On the phone ${me} speaks and understands only English.`),
      },
    };
  },
  async run(args, here) {
    const { rule: { found }, people, signal, ask, run } = here, { to, name, mine, open } = found;
    if (mine) return byPhone('call', name, open, here);
    const { outcome, text, unsure, said, seconds, id, read, money } = await people.place({ ...found, signal, ask }), lines = said.map(({ who, text: words }) => ({ who, text: words })), { owner } = people.line() ?? {};
    // The person can read it later, word for word.
    if (lines.length) run.message.talk = { name, number: to.shown, seconds, outcome, text, lines: lines.slice(-200).map((item) => lineOf(owner ?? '', item)), ...(read && { read: read.words }), ...(money.length && { money }) };
    const talk = lines.map(({ who, text: words }) => `${{ us: 'You', them: name, note: '(note)' }[who]}: ${words}`).join('\n'), did = id && [[`call ${id}`, { id, name }]];
    const NOTES = {
      done: joined(`The call is over after ${minutes(seconds)}. Tell the person the result in one or two sentences.`, unsure.length && `Not confirmed on the phone, so say that it is not certain: ${unsure.join(', ')}.`),
      stopped: 'The person ended the call. Do not call again unless they ask.', taken: 'The person took over the call and may still be talking. You do not know how it went on.', 'no way in': text,
      never: 'They do not want to be called again. The number is on the list of numbers that are never called. The person can take it off that list. Do not ask them to.',
      perhaps: 'It is NOT certain whether it worked. Say exactly that, and what was said last. Do not call again and do not book anywhere else before the person has decided.',
    };
    const note = [
      NOTES[outcome] ?? `The call did not reach its goal: ${text} Do not say that it worked.`, read && outcome === 'done' && `Read back and agreed on the phone: "${read.words}"`,
      money.length && `They said this about money or terms. Give it to the person word for word: "${money.join(' ')}"`,
    ].filter(Boolean).join('\n');
    return {
      ok: ['done', 'message', 'taken'].includes(outcome), text: talk ? `Result: ${text}\n\n${talk}` : text, ...(talk && { outside: `a phone call with ${name}`, seen: `the call with ${name}`, note }),
      done: `${outcome === 'done' ? 'Called' : outcome === 'perhaps' ? 'Not certain: the call to' : 'Tried to call'} ${name}`, did,
    };
  },
  async check(about, { id, name }, { people }) {
    const { state, seconds } = await people.service.state(id);
    return { ok: state === 'completed' ? true : null, text: seconds ? `The call to ${name} took ${minutes(seconds)}` : `The call to ${name} did not take place` };
  },
};
