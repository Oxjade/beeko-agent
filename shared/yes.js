// The text of a yes that a phone signs. Anybody can read it, and it can be written in one way only. Works in Node and in a browser bundle.
// It holds the whole text of the card and not a hash of it: a server that somebody has taken over could otherwise show one command and have another one signed.
const FIRST = 'beeko-yes-1', FIELDS = ['id', 'hub', 'machine', 'tool', 'nonce', 'until', 'title'];
/** This line stands in every text for a machine that belongs to another server, and such a machine takes no text without it. By it the app knows that it must believe nothing but the text, whatever the server says beside it. */
const FAR = 'for: another machine';
/** Below it stands what that machine says itself about this, such as the folder of a command, one line for each. It has a place of its own, because a command or a file can hold any words, also these. */
const FACT = 'fact: ';
/** A file that Beeko wrote and that this starts: its path, and below it every line of it. */
const FILE = 'file: ', LINE = 'line: ';
/** The longest title of a card, in characters. */
export const MAX_TITLE = 200;

/** id: of the card. hub: which server asks. machine: where it happens. nonce: a random number, so that no yes counts twice. until: when it ends, in milliseconds. exact: what will happen, letter by letter, or empty. far: it is for a machine that belongs to another server. facts and files: only with far
 *  @typedef {{ id: string, hub: string, machine: string, tool: string, nonce: string, until: number, title: string, exact: string, far?: true, facts?: string[], files?: { path: string, text: string }[] }} Yes */

const isLine = (value) => typeof value === 'string' && value !== '' && !/[\p{Cc}\u2028\u2029]/u.test(value);
const isText = (value) => typeof value === 'string' && !/[^\P{Cc}\n\t]|[\u2028\u2029]/u.test(value);
/** Everything above the exact text. */
const head = ({ far, facts = [], files = [], ...yes }) => [FIRST, ...FIELDS.map((name) => `${name}: ${name === 'until' ? new Date(yes.until).toISOString() : yes[name]}`), ...(far ? [FAR] : []), ...facts.map((one) => FACT + one), ...files.flatMap(({ path, text }) => [FILE + path, ...text.split('\n').map((one) => LINE + one)])].join('\n');

/** @param {Yes} yes @returns {string} Throws when somebody could read it in two ways. */
export function writeYes(yes) {
  const wrong = FIELDS.find((name) => (name === 'until' ? !Number.isFinite(new Date(yes.until).getTime()) : !isLine(yes[name]))) ?? (yes.title.length > MAX_TITLE ? 'title' : typeof yes.exact === 'string' ? null : 'exact');
  if (wrong) throw new Error(`This yes cannot be written: ${wrong}`);
  if (yes.facts && !(yes.far && yes.facts.length && yes.facts.every(isLine))) throw new Error('This yes cannot be written: facts');
  if (yes.files && !(yes.far && yes.files.length && yes.files.every(({ path, text }) => isLine(path) && isText(text)))) throw new Error('This yes cannot be written: files');
  return `${head(yes)}\n\n${yes.exact}`;
}
/** @param {unknown} text @returns {Yes|null} null when it is not written exactly like this */
export function readYes(text) {
  const end = typeof text === 'string' ? text.indexOf('\n\n') : -1; // No line above the exact text is empty.
  if (end < 0) return null;
  const [, ...lines] = text.slice(0, end).split('\n'), [far, ...more] = lines.splice(FIELDS.length), first = more.findIndex((one) => one.startsWith(FILE)), facts = first < 0 ? more : more.slice(0, first), files = [], yes = Object.fromEntries(FIELDS.map((name, at) => [name, lines[at]?.slice(name.length + 2)]));
  for (const one of more.slice(facts.length)) if (one.startsWith(FILE)) files.push([one.slice(FILE.length)]); else files.at(-1).push(one.slice(LINE.length));
  Object.assign(yes, { until: Date.parse(yes.until), exact: text.slice(end + 2) }, far !== undefined && { far: true }, facts.length > 0 && { facts: facts.map((one) => one.slice(FACT.length)) }, files.length > 0 && { files: files.map(([path, ...text]) => ({ path, text: text.join('\n') })) });
  try { return writeYes(yes) === text ? yes : null; } catch { return null; } // So every letter above is looked at here.
}

// ---- What another machine adds to the exact text ----

const WARNS = 'Warning: ', LASTS = 'From now on without asking: ', LOOKS = 'The last lines above only look like a warning of this machine. They belong to the text.';
/** The exact text with the warning of the machine as its last part, on one line. A text that ends like that by itself gets a true warning behind it, so the last one is always from the machine. @param {string} exact @param {string} [warning] */
export function warned(exact, warning) {
  const says = [warnedOf(exact).warning && LOOKS, warning].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return says ? [exact, WARNS + says].filter(Boolean).join('\n\n') : exact;
}
/** Takes both apart again. @param {string} text @returns {{ exact: string, warning?: string }} */
export function warnedOf(text) {
  const at = text.lastIndexOf(`\n\n${WARNS}`), start = at < 0 ? (text.startsWith(WARNS) ? 0 : -1) : at + 2, warning = start < 0 ? '' : text.slice(start + WARNS.length);
  return warning && !warning.includes('\n') ? { exact: text.slice(0, Math.max(0, at)), warning } : { exact: text };
}
/** The text for "Always allow": the same one, and behind it what is allowed from then on. */
export const lasting = (exact, what) => `${exact}\n\n${LASTS}${what}`;
/** What "Always allow" would allow, from the two texts of one card: the second one has to be the same yes in every field, and its exact text the first one with that part behind it. Otherwise ''. @param {unknown} once @param {unknown} always */
export function lastsOf(once, always) {
  const one = readYes(once), other = readYes(always), start = one && lasting(one.exact, '');
  return one && other && head(one) === head(other) && other.exact.startsWith(start) ? other.exact.slice(start.length) : '';
}
/** Whether that part stands in the text already, so that one yes to it would count for good. */
export const saysLasting = (exact) => exact.includes(`\n\n${LASTS}`);
