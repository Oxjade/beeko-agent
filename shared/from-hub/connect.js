// Mail, calendar, files, and services with tools of their own.
export const messages = ({ like, list, text, number, yes, id }) => ({
  connections: {
    // through: the machine that reaches it for the server
    // state of a tool: ok · new and changed wait until the person agrees · taken: it has the name of one of Beeko's own tools, so it is never used and cannot be agreed to. was: what it said before it changed
    // does: reads, changes or deletes. odd: its words give orders, so it is left out until the person switches it on. always: the id of its "Always allow". away: the service did not answer the last time, and why. asks: what the person could say
    connections: list(like({ id, kind: text, name: text, text, may: text, 'through?': text, 'problem?': text, 'away?': text, 'asks?': list(text), 'tools?': list(like({ name: text, title: text, text, 'was?': text, state: text, reads: yes, 'does?': text, on: yes, 'odd?': yes, 'always?': text })) })),
    tested: list(like({ id, name: text, text })), 'known?': list(like({ id, name: text, text, way: text, 'page?': text })),   // known: services of others that nobody tried with a real account. way: signin, or key, which the person makes at page
    'back?': text,   // back: the address where a sign-in may return to
  },
  // For getThing and answerEvent: one mail or one event, read without the AI. more: letters that are not shown. warn: what is odd about it. answer: the mail can be answered from here. files: what hangs on a mail. One of them comes with getThing and its place in this list, and then it has an id for getFile. mark: the invitation can be answered, with answerEvent. says: yes, maybe or no, what the person said already. note: a small line about that
  thing: { 'mail?': text, 'event?': text, title: text, rows: list(like({ label: text, text })), 'text?': text, 'more?': number, 'warn?': text, 'answer?': yes, 'files?': list(like({ name: text, size: number, type: text, 'id?': id })), 'file?': number, 'mark?': text, 'says?': text, 'note?': text },
  moved: { 'text?': text, 'undo?': id },   // Mails went to another folder. With undo they can go back, without it they have just gone back
  // For findServers. way: found · closed, it cannot be connected and says tells why · none, or imap and smtp are only a proposal. page: an address inside says. app: it wants an app password. server: of a calendar
  servers: { kind: text, address: text, way: text, 'name?': text, 'says?': text, 'page?': text, 'app?': yes, 'imap?': text, 'smtp?': text, 'user?': text, 'server?': text },
  signIn: { url: text, 'code?': text, 'paste?': yes },   // code: the person types it on that page. paste: that page ends at an address that does not open, and the person brings it back
});
