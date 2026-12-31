// Mail, calendar, files, and services with tools of their own.
import { flag, isId, oneOf, whole, words } from '../checks.js';

export const messages = {
  getConnections: {},
  getThing: { 'mail?': words(500), 'event?': words(60), 'file?': whole },
  answerEvent: { event: words(60), mark: words(40), says: oneOf('yes', 'maybe', 'no') },   // mark: from the thing that the person saw
  findServers: { kind: oneOf('mail', 'calendar'), address: words(320) },
  setConnection: {
    // machine: the one that reaches a service in the home for this server
    'id?': isId, 'kind?': oneOf('mail', 'calendar', 'files', 'tools', 'home'), 'tested?': isId, 'address?': words(2000), 'user?': words(200), 'password?': words(2000), 'imap?': words(200), 'smtp?': words(200), 'app?': words(200),
    'may?': oneOf('read', 'draft', 'send'), 'accept?': flag, 'machine?': isId, 'tool?': words(200), 'on?': flag, 'remove?': flag,
    'look?': flag, 'back?': words(4000), // look: ask a service again that did not answer. back: the address of the page where a sign-in ended, brought back by hand
  },
};
