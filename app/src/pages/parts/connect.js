// On the page Connections: mail, calendar, files and services.
import { signs } from '../../abilities.js';
import { group, pending, row } from '../../parts.js';
import { under, unreachable } from '../leaf.js';
import { list, living } from '../living.js';

/** The sentences are written with the usual name. The person may call their agent something else. */
export const named = (app, text) => text.replace(/\bBeeko\b/g, () => app.name);
/** What Beeko may do with a connection: [value, name, sentence, the words in the list]. The server keeps to it in code, whatever the AI wants. */
export const RIGHTS = {
  mail: [
    ['read', 'Read', 'Beeko reads and searches your mail. It changes nothing.', 'reads'],
    ['draft', 'Draft', 'Beeko writes drafts. You send them.', 'reads and drafts'],
    ['send', 'Send', 'Beeko also sends. You see each mail first and say yes to it.', 'reads, drafts and sends'],
  ],
  calendar: [
    ['read', 'Read', 'Beeko reads your appointments and contacts. It changes nothing.', 'reads'],
    ['draft', 'Change', 'Beeko changes appointments, saves contacts and answers invitations. It invites nobody.', 'reads and changes'],
    ['send', 'Invite', 'Beeko also invites people. You see each invitation first and say yes to it.', 'reads, changes and invites'],
  ],
  files: [
    ['read', 'Read', 'Beeko reads what is in this folder. It changes nothing.', 'reads'],
    ['draft', 'Change', 'Beeko also saves files there, each time after your yes.', 'reads and changes'],
  ],
};
/** The same for a service with tools. Which tools only look things up is not only its own word: the server looks at their names too. */
export const LOOK = [
  ['read', 'Look', 'Beeko only looks things up there. It changes nothing.'],
  ['send', 'Look and change', 'Beeko also changes things there, each time after your yes.'],
];
/** The kinds that are there once, in the order of the page: [kind, title, what fits, sign]. */
export const KINDS = [
  ['mail', 'Mail', 'Gmail, iCloud, Fastmail or your own server. Not yet Outlook.', signs.mail],
  ['calendar', 'Calendar and contacts', 'iCloud, Nextcloud, Fastmail and others. Not yet Google or Outlook.', signs.calendar],
  ['files', 'Files', 'A folder in Nextcloud or another WebDAV server', 'folder'],
  ['tools', 'Another online service', 'Notion, GitHub and others with MCP. Not yet tried with a real account.', signs.connection],
];
const ANOTHER = { mail: 'Another mailbox', calendar: 'Another calendar', files: 'Another folder' };
export const kindOf = (kind) => KINDS.find(([own]) => own === kind) ?? KINDS.at(-1);

/** The tools that wait for the person: new ones, and ones that are not what they were. One that is switched off waits for nothing. Another state may come from a newer server, or is one that nobody can agree to. */
export const waits = ({ tools = [] }) => tools.filter(({ state, on }) => on && (state === 'new' || state === 'changed'));
/** What a tool does: reads, changes or deletes. odd: its words give orders, and the person has not switched it on. */
export const sortOf = ({ does, reads, odd, state, on }) => (odd && !(on && state === 'ok') ? 'odd' : ['reads', 'changes', 'deletes'].includes(does) ? does : reads ? 'reads' : 'changes');
/** A service is either at an address or a program on the server, and then the words say so: "A program on atlas". */
export const isProgram = ({ kind, text }) => !RIGHTS[kind] && /\s/.test(text);
/** What stands below the name of a connection that works. */
export const stateOf = (one) => (isProgram(one) ? `Connected, ${one.text[0].toLowerCase()}${one.text.slice(1)}` : !RIGHTS[one.kind] && one.text !== one.name ? `Connected, at ${one.text}` : 'Connected');
/** The small line of a connection: whose it is, and what Beeko does there. */
export function lineOf(one) {
  if (one.kind !== 'tools') { const words = RIGHTS[one.kind]?.find(([may]) => may === one.may)?.[3]; return words ? `${one.text}, ${words}` : one.text; }
  const on = (one.tools ?? []).filter((tool) => tool.on && tool.state === 'ok' && (one.may !== 'read' || sortOf(tool) === 'reads')).length;
  return `${one.text}${on ? `, ${on === 1 ? '1 tool' : `${on} tools`}` : ''}`;
}
/** What the person has to look at, or ''. */
export function needs(one) {
  const waiting = waits(one).length;
  return one.problem || (one.away ? 'It does not answer right now.' : '') || (waiting ? `${waiting === 1 ? '1 tool waits' : `${waiting} tools wait`} for your yes.` : '');
}
/** The rows of the group: what is connected, and what can be. Pure. */
export function linesOf(connections) {
  const single = KINDS.slice(0, 3).flatMap(([kind, title, text, icon]) => {
    const mine = connections.filter((one) => one.kind === kind);
    if (!mine.length) return [{ id: kind, icon, title, text, needs: '', open: { kind } }];
    return [...mine.map((one, i) => ({ id: i ? one.id : kind, icon, title, text: lineOf(one), needs: needs(one), open: { id: one.id } })), { id: `more-${kind}`, icon: 'plus', title: ANOTHER[kind], text: '', needs: '', open: { kind } }];
  });
  const [, title, text, icon] = KINDS.at(-1), services = connections.filter(({ kind }) => !RIGHTS[kind] && kind !== 'home'); // Services at home have a group of their own, see machines.js.
  return [...single, ...services.map((one) => ({ id: one.id, icon, title: one.name, text: lineOf(one), needs: needs(one), open: { id: one.id } })), { id: 'tools', icon: services.length ? 'plus' : icon, title, text, needs: '', open: { kind: 'tools' } }]; // Next to services that are connected it has the sign of what is added.
}

/** Opens the page of one connection: { id } for one that is there, { kind } for a new one. */
export async function open(app, what) {
  const { connection } = await import('../connection.js');
  if (app.places.has('connection')) return; // A second tap, while the page was on its way.
  app.open('connection', connection(app, what), { kind: 'push' });
}

/** @returns {Node[]} the groups with their rows. An empty list hides it. place.keep(off) ends what watches. */
export function rows(app, place) {
  const { hub } = app, whole = group({ title: 'Mail, calendar and files', note: `Passwords stay on ${app.called()}, in a private file. The AI service never gets them.` }), box = whole.querySelector('.rows'), wait = pending(4);
  const lines = list({ box, make(first) {
    let now = first;
    const line = row({ icon: now.icon, title: now.title, text: ' ', onclick: () => open(app, now.open), more: true }), [title, small] = line.querySelectorAll('b, small'), problem = under(line), mine = living(line);
    problem.classList.add('needs');
    mine.update = (next) => { now = next; title.textContent = now.title; small.textContent = now.text; small.hidden = !now.text; problem.textContent = now.needs; problem.hidden = !now.needs; };
    mine.update(first);
    return mine;
  }, key: ({ id, icon }) => `${id} ${icon}` });
  // Never loaded and the server is away: then a row that only waits would wait for ever.
  const gone = unreachable(app, 'your connections'); let shown = box;
  const put = (next) => { if (shown !== next) { shown.replaceWith(next); shown = next; } };
  function show({ link, last }) {
    const all = last.connections?.connections;
    if (all) lines.show(linesOf(all));
    put(all ? box : link === 'offline' ? gone : wait);
  }
  place.keep(
    hub.follow(({ link }) => link, (link) => { if (link === 'online') hub.tell({ type: 'getConnections' }); show(hub.state); }),
    hub.follow(({ last }) => last.connections, () => show(hub.state)), lines.end,
  );
  return [whole];
}
