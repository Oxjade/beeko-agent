// The card that lets in a phone on other machines, or takes one off. It is written letter by letter the same on the server and on each machine, and the app shows it only when it is written exactly like that.
import { givenName, isLabel } from './machine-name.js';

/** So many machines stand on one card at most. */
export const MOST_THERE = 20;
/** Whether these are machines as a yes names them. Anything else could bring lines or words of its own onto the card. @param {unknown} machines */
export const areLabels = (machines) => Array.isArray(machines) && machines.length > 0 && machines.length <= MOST_THERE && machines.every(isLabel);
/** The way to the page with the code of a phone, for whoever is sent there. Only that page counts, because nothing from the server stands on it. In the list of Settings there are words of the server. */
export const CODE_WAY = 'open Settings and tap "This phone\'s code" at the top. The code stands on the page behind it. A code anywhere else, also in the list of Settings, does not count.';

/** @param {'trust'|'forget'} what @param {{ name: string, code: string, app?: boolean, machines: string[] }} about machines: as labelOf gives them. code: of the keys of that phone, see code.js. app: it uses the installed app */
export function phoneText(what, { name, code, app, machines }) {
  const all = machines.length > 1 ? `${machines.slice(0, -1).join(', ')} and ${machines.at(-1)}` : machines[0], whose = givenName(name) ? `"${name}"` : 'a phone';
  const title = (where) => (what === 'trust' ? `Let ${whose} approve things on ${where}?` : `Take ${whose} off ${where}?`);
  return {
    title: title(all).length <= 170 ? title(all) : title(`${machines.length} machines`), machine: all.length <= 170 ? all : `${machines.length} machines`,
    exact: [`Phone: ${whose}`, `Its code: ${code}`, `On: ${machines.join(', ')}`,
      ...(what === 'trust' ? [`It uses: ${app ? 'the app' : 'a browser'}`, `Compare: On that phone, ${CODE_WAY} If it is another code, or if that phone uses ${app ? 'a browser or a page on its home screen' : 'the app'}, say no.`]
        : ['After that: Nothing it signs counts there any more.'])].join('\n'),
  };
}
/** Whether a yes is that card, line for line. @param {{ tool: string, title: string, machine: string, exact: string, facts?: string[], files?: any[] }} yes */
export function isPhoneCard({ tool, title, machine, exact, facts, files }) {
  const [, name, code, on, uses] = /^Phone: (?:"(.+)"|a phone)\nIts code: ((?:[0-9A-Z]{4} ){3}[0-9A-Z]{4})\nOn: (.+)\n(?:It uses: (the app|a browser)\n)?/.exec(exact) ?? [], machines = on?.split(', ');
  if (!['trust', 'forget'].includes(tool) || !areLabels(machines) || facts || files) return false; // The server writes this text, so nothing more may stand in it.
  const card = phoneText(tool, { name, code, app: uses === 'the app', machines });
  return card.title === title && card.machine === machine && card.exact === exact;
}
