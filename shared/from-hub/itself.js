// What Beeko does by itself. asks: the AI judges what comes from there. trouble: why it cannot right now, as a sentence.
export const messages = ({ like, list, text, number, yes, or, none, id }) => ({
  itself: { every: number, brief: or(text, none), sources: list(like({ name: text, on: yes, 'asks?': yes, 'problem?': text })), 'quietNews?': yes, 'wake?': yes, 'trouble?': text, muted: list(like({ id, text })), 'spent?': number },
});
/** why: for "Why this?", one sentence by code. mute: "Nothing more about this" sends this id back with mute. rest: the lines behind "2 more". found: what the rounds found, when it is more than one thing. note: what is known or done about it. warn: it is wrong now. past: it came while nothing could be said. opens: the mails and events that the message is about, for getThing. who: whose they are. allow: the connection that may not do yet what the person asked for. problem: something is wrong, and there is an AI that can look into it. mail, event: what the person had open when they wrote this. */
export const chat = ({ like, list, text, yes, id }) => {
  const line = like({ text, 'from?': text, 'warn?': yes, 'open?': like({ 'card?': id, 'job?': id, 'mail?': text, 'event?': text }) });
  const found = like({ text, 'note?': text, 'from?': text, 'warn?': yes, 'past?': yes });
  return { 'brief?': like({ day: text, lines: list(line), 'rest?': list(line), 'spoken?': text }), 'found?': like({ lines: list(found), 'rest?': list(found) }), 'why?': text, 'mute?': id, 'problem?': yes, 'opens?': list(like({ 'mail?': text, 'event?': text, 'who?': text, 'allow?': id })), 'mail?': text, 'event?': text };
};
/** A standing order is a schedule with the lines of its card, all by code. missing: the line that allows it on the server. since: when the person agreed. over: its last day is behind it. bad: something did not work. setJob pauses and removes it, setOrders pauses all of them. */
export const job = ({ like, list, text, number, yes }) => ({ 'order?': like({ when: text, does: text, may: list(text), asks: text, tells: text, 'missing?': text, 'ends?': text, 'since?': number, 'over?': yes, runs: list(like({ at: number, text, 'why?': text, 'bad?': yes })) }) });
