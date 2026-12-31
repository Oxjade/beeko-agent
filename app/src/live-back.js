// What is asked when the person gives the browser of the server back.
import { el } from './dom.js';
import { button } from './parts.js';

/** Gives the browser back. After a new sign-in the person says first whether it lasts, because the browser closes when nobody needs it.
 *  @param {(message: { type: 'browserBack', stay?: boolean }) => boolean} send false: there is no line @returns the sheet with the question, or undefined */
export function giveBack(app, live, send) {
  const { signs } = live ?? {};
  if (!signs) return void send({ type: 'browserBack' });
  const choose = (stay) => { sheet.close('done'); if (send({ type: 'browserBack', stay })) app.toast(stay ? `${app.name} stays signed in at ${signs}.` : `${app.name} signs out at ${signs} when the browser closes.`); };
  const sheet = app.sheet({ title: `Stay signed in at ${signs}?`, children: [
    el('p.soft', {}, `Then ${app.name} can use it in later jobs without your password. You can sign out under Connections at any time.`),
    button('Stay signed in', () => choose(true)), button('Only this time', () => choose(false), 'plain'),
  ] });
  return sheet;
}
