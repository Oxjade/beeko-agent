// The first screen. now: how everything is. All of it is found by plain code, so it is there without an AI.
/** problems: the worst first. bad: it needs somebody. fix: Beeko can do it after a yes. how: the line that somebody types on the server when Beeko may not. looks: it can show what takes the room.
 *  sites up: null while nobody knows yet. since: how long it has been so. ends: when its certificate ends. */
export const messages = ({ like, list, text, number, yes, or, none, id }) => ({
  now: {
    at: number, facts: list(text),
    problems: list(like({ id: text, bad: yes, title: text, 'note?': text, 'fix?': text, 'how?': text, 'looks?': yes, 'site?': id })),
    sites: list(like({ id, name: text, address: text, up: or(yes, none), 'since?': number, 'ms?': number, 'why?': text, 'ends?': number })),
  },
  fixed: { id: text, ok: yes, text },
  big: { id: text, 'error?': text, list: list(like({ path: text, size: number })) },
});
