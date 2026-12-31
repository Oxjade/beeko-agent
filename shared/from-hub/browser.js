// The browser on the server: taking it over, and how Beeko searches.
export const messages = ({ list, like, text, number, yes, of }) => ({
  browser: { state: of('none', 'loading', 'ready', 'old'), 'have?': number, 'of?': number, 'error?': text, 'line?': text, search: text, sites: list(text), 'room?': number, 'newer?': yes, 'small?': yes },   // have and of in MB. small: it is not installed, and right now there would not be enough memory for it. newer: Beeko knows a newer browser than the one that is loaded. old: the server is too small, or a library is missing. line: what has to be typed on the server then
  // by: another phone has it. address: the whole one, as the browser has it. field: what has the focus on the page, for the keyboard.
  // works: Beeko uses it, and why is what it does there. at: where it touched the page last, in the points of the picture. hidden: no picture of this page, because the person typed something on it. wanted: a phone has asked for it.
  // signs: the person has just signed in at this site for the first time, so the phone asks whether that shall last.
  // asks: what no picture shows, the list of a choice and the questions of a page. browserDo { do: 'pick' } answers it.
  browserLive: { state: of('asks', 'open', 'works', 'closed'), 'at?': like({ x: number, y: number }), 'hidden?': yes, 'wanted?': yes, 'why?': text, 'site?': text, 'by?': text, 'address?': text, 'field?': of('none', 'text', 'number', 'email', 'phone', 'password', 'code', 'lettercode'), 'signs?': text,
    'asks?': like({ kind: of('choose', 'yes', 'words', 'tell'), title: text, 'options?': list(text), 'value?': text }) },
  browserPicture: { n: number, width: number, height: number, data: text },   // a JPEG as base64
});
/** The pages behind an answer, written down by the server and not by the AI. read: opened for this answer. before: opened earlier in this chat. found: only its lines in the results of a search
 *  were read. none: the answer names it, and nobody opened it. also: read, but the answer does not name it. doubts: prices beside it in the answer that do not stand on it. */
export const chat = ({ list, like, text, of }) => ({ 'sources?': list(like({ url: text, 'title?': text, how: of('read', 'before', 'found', 'none', 'also'), 'doubts?': list(text) })) });
