// One mail or one appointment to read, over the chat: what a line of the morning brief and the words of Beeko are about. The AI has no part in it until the person asks.
import { el } from './dom.js';
import { loader } from '../../look/signs.js';
import { button, inClock, pending, when } from './parts.js';
import { sourceName } from './pages/itself.js';

const WORDS = { mail: { name: 'Mail', about: 'About this mail:' }, event: { name: 'Appointment', about: 'About this appointment:' } };
/** Times that the server wrote. The words of a mail stay as they are. */
export const said = ({ label, text }) => (label === 'Date' && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(text) ? when(new Date(text.replace(' ', 'T'))) : ['Date', 'When'].includes(label) ? inClock(text) : text);

/** The answers to an invitation. The one that counts now is filled. */
const SAYS = [['yes', 'Accept'], ['maybe', 'Maybe'], ['no', 'Decline']];

/** Says it to Beeko. The words of a mail never go into it: what the person writes counts as their own. */
export const answerIt = (chat, mail) => chat.say('Answer this mail.', { mail });

/** A file that hangs on the mail. It comes to the phone with a tap, and the server gets it from the mailbox only then. */
function hung(chat, mail, { name, size, type }, at) {
  const file = { name, size, type };
  const { app } = chat, card = chat.fileCard(app, file, {
    async first() {
      if (file.id) return;
      const result = await app.hub.want({ type: 'getThing', id: undefined, mail, file: at }, ['thing', 'settingsError'], (found) => (found.type === 'settingsError' ? found.about === 'thing' && { ok: false, error: found.error } : found.mail === mail && found.file === at && { ok: true, file: found.files[0] }));
      if (!result.ok) throw new Error(result.error);
      Object.assign(file, result.file, { name });
    },
    ask() { const next = hung(chat, mail, { name, size, type }, at); card.replaceWith(next); next.querySelector('button').click(); },
  });
  return card;
}

/** @param {{ open?: { mail?: string, event?: string }, from?: string, text?: string }} line   without a mail or an event it is only the line itself, with question for Beeko */
export function openThing(chat, line, question) {
  const { app } = chat, { mail, event } = line.open ?? {}, kind = mail ? 'mail' : event ? 'event' : null, box = el('div.scroll.sheet-stack.thing', { tabindex: '0', role: 'group', 'aria-label': 'What it says' });
  const answer = button('Answer', () => { sheet.close('answer'); answerIt(chat, mail); }), ask = button(`Ask ${app.name}`, () => { sheet.close('ask'); }, 'small'), says = el('div.thing-says', { role: 'group', 'aria-label': 'Your answer', hidden: true }), acts = el('div.stack.fields', {}, says, answer, ask);
  const sheet = app.sheet({ kind: 'leaf', title: kind ? WORDS[kind].name : sourceName(line.from), children: [box, acts, button('Close', () => sheet.close(), 'plain')] });
  answer.hidden = true;
  // In the field and not on its way at once, so that the person says what they want to know.
  sheet.closed.then((why) => { if (why !== 'ask') return; if (kind) app.about = { words: WORDS[kind].about, thing: { [kind]: line.open[kind] } }; chat.fill(kind ? `${WORDS[kind].about} ` : question); });
  if (!kind) { box.append(el('p', { dir: 'auto' }, line.text)); return sheet; }

  const wait = pending(3), wrong = el('p.warning', { role: 'alert', hidden: true }); box.append(wait); ask.hidden = true;
  const want = (message) => app.hub.want({ ...message, ...line.open }, ['thing', 'settingsError'], (found) => (found.type === 'settingsError' ? found.about === 'thing' && { ok: false, error: found.error } : found.mail === mail && found.event === event && found.file === undefined && { ok: true, thing: found }));
  /** The answer goes to the calendar at once, without the AI. What comes back is what stands there then. */
  const give = (own, mark) => async (event) => {
    if (says.classList.contains('busy')) return;
    const pressed = event.currentTarget; says.classList.add('busy'); pressed.wait(loader('run', { label: 'Sending your answer', size: 34 })); wrong.hidden = true;
    const result = await want({ type: 'answerEvent', id: undefined, says: own, mark });
    if (!sheet.open) return;
    says.classList.remove('busy'); pressed.wait(null);
    if (!result.ok) { wrong.textContent = result.error; wrong.hidden = false; says.before(wrong); return; }
    show(result.thing); says.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); if (result.thing.warn) box.scrollTo({ top: 0 });
  };
  function show({ title, rows, text, more, warn, answer: can, mark, says: now, note, files = [] }) {
    sheet.el.querySelector('h2').textContent = title; sheet.el.setAttribute('aria-label', title);
    says.hidden = !mark; if (mark) says.replaceChildren(...SAYS.map(([own, words]) => button(words, give(own, mark), own === now ? 'small white' : 'small', { 'aria-pressed': String(own === now) })));
    box.replaceChildren(...[warn && el('p.warning', {}, warn), el('div.rows', {}, el('dl.facts', {}, rows.map((row) => el('div', {}, el('dt', {}, row.label), el('dd', { dir: 'auto' }, said(row)))))), text && el('p.thing-text', { dir: 'auto' }, text), more > 0 && el('p.soft', {}, `It goes on for ${more.toLocaleString('en')} more letters.`), ...files.map((file, at) => hung(chat, mail, file, at)), note && el('p.soft', {}, note)].filter(Boolean));
    answer.hidden = !can; ask.hidden = false;
  }
  want({ type: 'getThing', id: undefined }).then((result) => {
    if (!sheet.open) return;
    if (!result.ok) return void wait.replaceWith(el('p.soft', { role: 'alert' }, result.error));
    show(result.thing);
  });
  return sheet;
}
