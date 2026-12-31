// The first suggestions of the home screen, for what is connected. They load when something is.
import { writeBrief } from './pages/itself.js';

export const sentences = { 'My day': 'What is in my calendar today?' };
/** What is connected comes first, because that is what a person asks for every day. The brief needs no AI for most of it, so it is written and not asked for. */
export function ownChips({ abilities, last: { connections: all } }) {
  const has = (kind) => all?.connections?.some((one) => one.kind === kind && !one.problem);
  return [has('mail') && ['mail', 'What matters in my mail?'], has('calendar') && ['calendar', 'My day'], (has('mail') || has('calendar')) && abilities.includes('itself') && ['chat', 'Morning brief']].filter(Boolean);
}
/** One of them was tapped. chat() goes there. */
export async function pickOwn(app, text, chat) {
  const { hub } = app;
  if (text !== 'Morning brief') { if (hub.say(sentences[text] ?? text).ok) chat(); return; }
  chat();
  const result = await writeBrief(hub);
  if (!result.ok) app.toast(result.error, { bad: true });
}
