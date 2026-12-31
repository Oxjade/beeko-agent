// What a simple command moves, deletes, copies or makes, so that run_command can look for each file afterwards. A command that does more than that is not guessed at.
import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

const KINDS = {
  delete: /^(rm|rmdir|rd|del|erase|unlink|remove-item)$/i, move: /^(mv|move|move-item)$/i, copy: /^(cp|copy|copy-item)$/i,
  make: /^(mkdir|md)$/i, go: /^(cd|set-location)$/i, nothing: /^(echo|ls|dir|pwd)$/i,
};
/** Options that do not change which files are meant. */
const FLAG = /^-(-|[rfvpin]+|-(recursive|force|verbose|parents|no-clobber)|recurse|force|path|literalpath|destination)$/i;
const MOST = 500;

/** The words of each command in a line: [[{ text, wild }]]. Null when the shell would do more with it than split it. */
function split(line, windows) {
  const piece = windows ? /(&&|;|\r?\n)|([ \t]+)|"([^"$`]*)"|'([^']*)'|((?!))|([^\s"'`$;|&<>(){}[\]#,@%!]+)/y
    : /(&&|;|\n)|([ \t]+)|"([^"$`\\]*)"|'([^']*)'|\\([^\n])|([^\s"'`$\\;|&<>(){}[\]#!]+)/y;
  const commands = [[]];
  let word = null;
  while (piece.lastIndex < line.length) {
    const found = piece.exec(line);
    if (!found) return null;
    const [, next, space, double, single, escaped, bare] = found;
    if (next || space) { word = null; if (next) commands.push([]); continue; }
    if (!word) {
      if (/^~(?!$|[\\/])/.test(bare ?? '') || (double ?? single ?? escaped)?.startsWith('~')) return null; // Somebody else's home, or a name with this sign.
      commands.at(-1).push(word = { text: '', wild: false });
    }
    word.text += double ?? single ?? escaped ?? bare;
    if (/[*?]/.test(bare ?? '')) word.wild = true;
    else if (/[*?]/.test(double ?? single ?? escaped ?? '')) return null; // A star that is part of a name.
  }
  return commands.filter((words) => words.length);
}

const there = (path) => lstat(path).catch(() => null);
/** The same place always under the same name. */
const real = async (path) => join(await realpath(dirname(path)).catch(() => dirname(path)), basename(path));

const UNIT = /^systemctl( --no-block)? (restart|start|stop|reload)( --no-block)? ([\w@][\w@:.-]*)( --no-block)?$/;
/** The service that a command starts or stops, when it does only that. waits: false when the command ends before the service is ready.
 *  @param {string} command @returns {{ unit: string, wanted: 'active'|'inactive', waits: boolean }|null} */
export function unitOf(command) {
  const [, before, word, between, name, after] = UNIT.exec(command.trim()) ?? [];
  return name ? { unit: name.includes('.') ? name : `${name}.service`, wanted: word === 'stop' ? 'inactive' : 'active', waits: !(before || between || after) } : null;
}
/** Looks at it afterwards: a command can end without an error while the service has already failed again.
 *  @param {{ unit: string, wanted: string, waits: boolean }} about @param {{ platform: import('./platform.js').Platform }} here @returns {Promise<import('./index.js').Look>} */
export async function checkUnit({ unit, wanted, waits }, { platform }) {
  const now = await platform.service(unit);
  if (!now) return { ok: null, text: `I could not look at ${unit}` };
  const { state, sub, once, twins } = now;
  if (wanted === 'inactive') return state === 'active' ? { ok: false, text: `${unit} is still running` } : { ok: true, text: `${unit} is stopped` };
  if (state === 'failed' || sub === 'auto-restart') return { ok: false, text: `${unit} ${state === 'failed' ? 'has failed' : 'keeps failing'}` };
  if (twins.length) return { ok: false, text: `${twins[0]} has failed` };
  if (state === 'active') return { ok: true, text: `${unit} is running` };
  if (state === 'inactive') return once ? { ok: true, text: `${unit} has done its work` } : { ok: false, text: `${unit} is not running` };
  return { ok: waits ? null : true, text: waits ? `${unit} is not ready yet` : `${unit} was started, and is still at work` };
}

/** What should be true after this command, as pairs for a tool's `did`. Look before it runs. Null when that cannot be said.
 *  @param {string} command @param {{ folder: string, home: string, windows: boolean }} where
 *  @returns {Promise<[string, { gone: boolean, isFile: boolean, missing?: boolean }][]|null>}   missing: it was not there in the first place */
export async function effectsOf(command, { folder, home, windows }) {
  const VARIABLE = /\$HOME\b|\$\{HOME\}|\$env:USERPROFILE\b/gi;
  if (/'[^']*\$/.test(command) || (/\s/.test(home) && command.includes('$'))) return null; // Between ' it stays as it is written, and a home with a space in it would be split.
  const after = new Map();
  const isFolder = async (path) => (after.has(path) ? !after.get(path).gone && !after.get(path).isFile : Boolean((await stat(path).catch(() => null))?.isDirectory()));
  let from = folder;
  for (const [name, ...rest] of split(command.replace(VARIABLE, () => home), windows) ?? [[{ text: '' }]]) {
    const [kind] = Object.entries(KINDS).find(([, names]) => names.test(name.text)) ?? [];
    const words = rest.filter(({ text }) => !text.startsWith('-') || !FLAG.test(text));
    if (!kind || words.some(({ text }) => text.startsWith('-') || /^[\\/]{2}/.test(text))) return null;
    if (kind === 'nothing') continue;
    const paths = [];
    for (const [index, { text, wild }] of words.entries()) {
      if (kind === 'copy' && index < words.length - 1 && /[\\/]$/.test(text)) return null; // "Folder/" means its contents on a Mac.
      const path = await real(resolve(from, text.replace(/^~(?=$|[\\/])/, () => home)));
      if (!wild) { paths.push(path); continue; }
      if (/[*?]/.test(dirname(path)) || path.split('*').length > 3) return null; // Many stars take very long to compare.
      const fits = new RegExp(`^${basename(path).replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, windows ? 'i' : '');
      const names = (await readdir(dirname(path)).catch(() => [])).filter((item) => fits.test(item) && !item.startsWith('.'));
      if (!names.length) return null;
      paths.push(...names.map((item) => join(dirname(path), item)));
    }
    if (kind === 'go') {
      if (paths.length !== 1 || !await isFolder(paths[0])) return null;
      [from] = paths;
      continue;
    }
    const target = kind === 'move' || kind === 'copy' ? paths.pop() : null;
    if (!paths.length || after.size + paths.length > MOST) return null;
    const into = target && (paths.length > 1 || await isFolder(target));
    for (const path of paths) {
      const info = after.get(path) ?? await there(path);
      const was = info && !info.gone;
      const isFile = kind !== 'make' && Boolean(typeof info?.isFile === 'function' ? info.isFile() : info?.isFile ?? true);
      const to = !target ? path : into ? join(target, basename(path)) : target;
      if (target && to.toLowerCase() === path.toLowerCase()) continue; // Only the case of its letters changes, which some disks do not tell apart.
      if (kind === 'delete' || kind === 'move') after.set(path, { gone: true, isFile, ...(!was && { missing: true }) });
      if (kind !== 'delete') after.set(to, { gone: false, isFile });
    }
  }
  return [...after];
}
