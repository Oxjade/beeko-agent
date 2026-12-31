// Where a program would save or open a file. In a window for files the place counts, and not the word on the button: "Save" into the folder of the programs that start by themselves is worth more than "Save" into Documents.
import { stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { closedPlace, isOwn, placesOf, realPath, startsByItself } from '../allow.js';
import { PlainError, quoted } from '../checks.js';
import { shortPath } from '../tools/files.js';
import { BACK, flat, inside, onlyEdits, whole } from './rules.js';

/** @typedef {import('./linux.js').Part} Part */
/** @typedef {import('../tools/index.js').Here} Here */

/** The field for the name of a file, as the systems and the kits call it. */
const FILE_NAME = inside(`file name, filename, save as, dateiname, speichern unter, sichern unter, nombre de archivo, nombre del archivo, nom du fichier, nom de fichier, enregistrer sous, nome file, nome del file, nome do arquivo, nome do ficheiro, bestandsnaam, nazwa pliku, nazev souboru, filnamn, filnavn, tiedostonimi, tiedoston nimi, fajlnev, nume fisier, numele fisierului, dosya adi, ονομα αρχειου,
  имя файла, 文件名, 檔案名稱, 檔名, ファイル名`);
/** Where only the window tells that it is about files. */
const NAME = whole('name, location, path, address, ort, pfad, nombre, ubicacion, nom, emplacement, nome, posizione, local, naam, locatie, nazwa, polozenie, nazev, umisteni, namn, plats, navn, placering, plassering, nimi, sijainti, nev, hely, nume, locatie, ad, konum, ονομα, τοποθεσια, имя, расположение, 名称, 名稱, 位置, 名前, 場所');
const TITLE = inside('save, save as, save file, open, open file, export, speichern, speichern unter, offnen, exportieren, guardar, abrir, exportar, enregistrer, ouvrir, exporter, salva, apri, esporta, salvar, opslaan, openen, zapisz, otworz, ulozit, otevrit, spara, oppna, gem, abn, lagre, apne, tallenna, avaa, mentes, megnyitas, salvare, deschidere, kaydet, αποθηκευση, ανοιγμα, сохранить, сохранение, открыть, открытие, 保存, 儲存, 打开, 開啟, 開く');
const SEARCH = inside('search, suche, suchen, buscar, rechercher, recherche, cerca, pesquisar, zoeken, szukaj, hledat, sok, sog, haku, kereses, cautare, ara, αναζητηση, поиск, 搜索, 搜尋, 検索');
const OPENS = whole('open, offnen, abrir, ouvrir, apri, openen, otworz, otevrit, oppna, abn, apne, avaa, megnyitas, deschide, deschidere, ac, ανοιγμα, открыть, 打开, 開啟, 開く');
const SAVES = whole(`save, save as, save a copy, save all, export, speichern, speichern unter, sichern, alles speichern, exportieren, guardar, guardar como, exportar, enregistrer, enregistrer sous, sauvegarder, exporter, salva, salva con nome, esporta, salvar, salvar como, opslaan, opslaan als, exporteren, zapisz, zapisz jako, eksportuj, ulozit, ulozit jako, exportovat, spara, spara som, exportera, gem, gem som, eksporter, lagre, lagre som,
  tallenna, tallenna nimella, vie, mentes, mentes maskent, exportalas, salvare, salvare ca, kaydet, farkli kaydet, disa aktar, αποθηκευση, αποθηκευση ως, εξαγωγη, сохранить, сохранить как, экспорт, 保存, 儲存, 另存为, 另存新檔, 导出, 匯出, 保存する, 名前を付けて保存, 書き出す`);
/** Leaves the window for files as it was, or only shows another folder in it. */
const SHOWS_MORE = whole('up path, down path, forward, parent directory, up, new folder, create folder, list view, detail view, details, refresh, help'), STAYS_OPEN = (words) => BACK(words) || SHOWS_MORE(words);

/** Programs that show folders. Opening a file there starts it, when it is a program. */
const FOLDERS = /^(?:(?:org\.gnome\.)?nautilus|(?:org\.)?nemo|caja|(?:org\.xfce\.)?thunar|(?:org\.kde\.)?dolphin|pcmanfm(?:-qt)?|spacefm|krusader|doublecmd|mc|io\.elementary\.files|xarchiver|file-roller|org\.gnome\.fileroller|ark|org\.kde\.ark|engrampa)$/i;
const RUNS = /\.(?:desktop|sh|bash|zsh|run|bin|appimage|py|pl|rb|js|jar|exe|msi|bat|cmd|ps1|deb|rpm|flatpakref|command|app)$/i;

const isTextLine = ({ kind, lines, secret }) => kind === 'field' && !lines && !secret;
/** Whether this window is one in which a file is chosen, and the field with its name. */
function filesIn(window, parts) {
  const own = parts.filter((part) => part.window === window && part.kind), fields = own.filter((part) => isTextLine(part) && !SEARCH(flat(part.name))), named = fields.find(({ name }) => FILE_NAME(flat(name))), plain = fields.find(({ name }) => NAME(flat(name)));
  const isOne = window.role === 'file chooser' || (window.role !== 'frame' && Boolean(named ?? (plain && TITLE(flat(window.name ?? '')))));
  return isOne ? { own, field: named ?? plain ?? fields[0] } : null;
}

/** The names that the title of a window gives to its file: "~/.bashrc - Mousepad", ".bashrc (~/) - gedit". */
const titled = (title) => title.split(/ (?:-|–|—|\|) |[*●•]/).map((part) => { const [, name, folder] = /^(.+?) \(([~\\/].*)\)$/.exec(part.trim()) ?? []; return name ? join(folder, name) : part.trim(); }).filter(Boolean);
/** The file that a program holds open and would write now, when its name says that it is a private one. */
async function heldBy(app, window, parts, here) {
  const names = [...new Set([window.name, ...parts.filter((part) => part.window === window && part.kind === 'tab' && part.selected).map(({ name }) => name)].flatMap(titled))];
  for (const name of names) {
    const given = /^(?:~?[\\/]|[a-z]:[\\/])/i.test(name) ? name : app.args?.find((one) => isAbsolute(one) && basename(one) === name), path = given && await realPath(given, here.home).catch(() => null);
    if (path ? isClosed(path, here, false) || isOwn(path, here.store.folder) : /^\.[a-z]/i.test(name) || startsByItself(name)) return { path, name };
  }
  return null;
}
/** What may finish something in a window that is not made for files. A tab, a row or a menu only shows something. */
const PRESSED = new Set(['button', 'menu item', 'link', 'icon', 'switch', 'checkbox', 'choice', 'checkbox in a menu', 'choice in a menu']), KEYS = /^(?:Enter|Space|ctrl\+(?:shift\+)?(?:Enter|[segopd])|F\d+)$/;
const isPath = (text) => /^(?:~[\\/]|[\\/]|[a-z]:[\\/])/i.test(text);
const MOST_JOINED = 12; // Folders, and names, that are put together.
/** The same path as people and programs write it in other ways: "~/x", $HOME/x, file:///home/ada/x. */
function asPath(text) {
  const bare = text.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  if (/^file:\/\//i.test(bare)) try { return decodeURIComponent(new URL(bare).pathname); } catch { return bare; }
  return bare === '~' ? '~/' : bare.replace(/^(?:\$HOME|\$\{HOME\}|%USERPROFILE%)(?=[\\/])/i, '~');
}
/** A field for many lines that holds one path and nothing else. */
const isOnePath = ({ kind, lines, secret, value }) => kind === 'field' && lines && !secret && !/\n/.test((value ?? '').trim()) && isPath(asPath(value ?? ''));
/** Where a program would write, by what stands in its fields: a private place, one that starts by itself, or, after something from outside, any place that the person did not name. A folder and a name may stand in two fields,
 *  and in two windows, so everything that the program shows counts, also what is scrolled away. Not every program calls its field by a name that is known here.
 *  @returns {Promise<null|{ path?: string, name?: string, isPrivate: boolean }>} */
async function typedIn(app, windows, parts, here, saves) {
  const fields = [...parts, ...windows.flatMap(({ away = [] }) => away)].filter((part) => isTextLine(part) || isOnePath(part) || (part.kind === 'list' && !part.secret));
  const values = [...new Set((await Promise.all(fields.map(async (part) => (/\.\.\.$/.test(part.value ?? '') ? await here.screen.eyes?.textOf(part).catch(() => null) : null) ?? part.value ?? ''))).map(asPath).filter(Boolean))];
  const real = (path) => realPath(path, here.home).catch(() => null), isFolder = async (path) => Boolean((await stat(path).catch(() => null))?.isDirectory());
  const folders = values.filter(isPath), names = values.filter((value) => !isPath(value) && !/:\/\//.test(value) && value.length < 256), found = [];
  const isOff = (path) => startsByItself(path) || isClosed(path, here, false);
  for (const value of folders) {
    const path = await real(value);
    if (!path) { if (startsByItself(value)) return { name: value, isPrivate: true }; continue; }
    const inside = await isFolder(path) || !/\.\w{1,9}$/.test(basename(path)) ? (await Promise.all(names.slice(0, MOST_JOINED).map((name) => real(join(value, name))))).filter(Boolean) : [];
    found.push(...(isOff(path) && inside.length !== 1 ? [path] : inside.length ? inside : [path])); // With two names nobody knows which one is meant, so the card says the folder.
  }
  for (const name of names) if (/[\\/]/.test(name)) { const path = await real(`~/${name}`); if (path && startsByItself(path)) found.push(path); }
  const closed = found.find((path) => isOwn(path, here.store.folder) && isClosed(path, here, false)) ?? found.find(startsByItself) ?? found.find((path) => isClosed(path, here, false));
  if (closed) return { path: closed, isPrivate: true };
  const alone = names.find((name) => /^[^\\/\s]+$/.test(name) && startsByItself(name));
  if (alone) return { name: alone, isPrivate: true };
  if (!saves) return null;
  for (const path of found) {
    if (await isFolder(path) || !await isFolder(dirname(path))) continue; // Nothing can be saved there, such as "/api/list" in a program for something else.
    if (isClosed(path, here, true)) return { path, isPrivate: true };
    if (isStrange(here.run, app.name) && !isNamed(path, here)) return { path, isPrivate: false };
  }
  return null;
}
const UNSHOWN = (app) => `${app.name} does not show in which folder it is.`;
const OURS = (shown) => `${shown} belongs to me, and nobody can change that from the chat. Do not try another way.`;
const isClosed = (path, here, write) => Boolean(startsByItself(path) || closedPlace(path, { ...placesOf(here), write }));

/** Something from outside that is not the window itself. A machine that joined does not know what was read, so the server tells it. @param {Here['run'] & { strange?: boolean }} run @param {string} own the name of the program */
export function isStrange(run, own) {
  if (run.strange !== undefined) return run.strange;
  const seen = [...run.seen ?? [], ...run.seenBefore ?? []];
  return seen.some((name) => name !== own) || (run.came ?? []).length > 0 || (Boolean(run.outside || run.roomOutside) && !seen.length);
}
const wordsIn = (text) => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** Whether the person wrote both the name of the file and its folder, or the whole path. */
function isNamed(path, { run, home }) {
  const said = (run.said ?? []).join('\n'), all = new Set(wordsIn(said)), has = (name) => { const words = wordsIn(name); return words.length > 0 && words.every((word) => all.has(word)); };
  if (said.includes(path) || said.includes(shortPath(path, home))) return true;
  return has(basename(path).replace(/(?<=.)\.\w{1,5}$/, '')) && has(basename(dirname(path)));
}

/**
 * What pressing this means for a file, or null when it has nothing to do with one.
 * @param {{ app: any, window: any, parts: Part[], target?: Part|null, words: string, key?: string }} step target: the button, or none when a key goes to the window. words: what stands on it
 * @param {Here} here
 * @returns {Promise<null | { no: string } | { level: 'ask'|'serious', path: string, exact: string, title: string, detail?: string, warning?: string }>}
 */
export async function placeFor({ app, window, parts, target, words, key }, here) {
  const files = filesIn(window, parts), text = flat(words), no = (why) => ({ no: `Not done. ${why}` });
  if (!files) {
    const isFolders = Boolean(app.names?.some((name) => FOLDERS.test(name)));
    const picked = isFolders && (key ? /^(?:Enter|ctrl\+o)$/.test(key) : OPENS(text)) && [...(target ? [target] : []), ...parts.filter((part) => part.window === window && part.selected)].map(({ name }) => name).find((name) => RUNS.test(name ?? ''));
    if (picked) return { level: 'serious', path: picked, exact: picked, title: `Start ${picked} from ${app.name}?`, warning: 'This can do more than show something. It can run a program there.' };
    const saves = SAVES(text) || key === 'ctrl+s' || ((key === 'Enter' || target?.kind === 'button') && !OPENS(text)), presses = target ? PRESSED.has(target.kind) && !STAYS_OPEN(text) && (isFolders || SAVES(text) || OPENS(text) || !onlyEdits(text)) : KEYS.test(key ?? '');
    const typed = presses && await typedIn(app, [...new Set([window, ...parts.map((part) => part.window)])], parts, here, saves && !isFolders);
    if (typed?.path && isOwn(typed.path, here.store.folder)) return no(OURS(shortPath(typed.path, here.home)));
    if (typed) return cardFor({ path: typed.path ?? typed.name, shown: typed.path ? shortPath(typed.path, here.home) : typed.name, app, isOpening: OPENS(text) || (isFolders && Boolean(typed.path)), isPrivate: typed.isPrivate, detail: typed.path ? undefined : UNSHOWN(app) });
    const held = (SAVES(text) || key === 'ctrl+s') && await heldBy(app, window, parts, here);
    if (!held) return null;
    const shown = held.path ? shortPath(held.path, here.home) : held.name;
    if (held.path && isOwn(held.path, here.store.folder)) return no(OURS(shown));
    return cardFor({ path: held.path ?? held.name, shown, app, isOpening: false, isPrivate: true, detail: held.path ? undefined : UNSHOWN(app) });
  }
  const { own, field } = files, isButton = target?.kind === 'button', isRow = target?.kind === 'row';
  if (key ? key !== 'Enter' && key !== 'ctrl+s' : !isButton && !isRow) return null;
  if (isButton && STAYS_OPEN(text)) return null;
  // A button that nobody knows is only one inside the window when another one ends it.
  if (isButton && !target.isDefault && !SAVES(text) && !OPENS(text) && own.some((part) => part.kind === 'button' && part !== target && (part.isDefault || SAVES(flat(part.name)) || OPENS(flat(part.name))))) return null;
  const ends = isButton ? target : own.find(({ kind, isDefault }) => kind === 'button' && isDefault) ?? own.find(({ kind, name }) => kind === 'button' && (SAVES(flat(name)) || OPENS(flat(name)))), isOpening = OPENS(flat(ends?.name ?? ''));
  // A row only marks a file. Whoever writes the path gets there without rows.
  if (isRow && !key) return null;
  const value = field ? (await here.screen.eyes?.textOf(field).catch(() => null) ?? field.value ?? '').trim() : '';
  const example = `${here.home}${sep}Documents${sep}${/^[^\\/]+$/.test(value) ? value : 'list.txt'}`;
  if (field && !value) return no('No name stands in the field yet.');
  if (!/^~[\\/]/.test(value) && !isAbsolute(value)) {
    if (here.platform?.os !== 'mac') return no(`Nobody can see here which folder that is. ${field ? `Type the whole path into ${quoted(field.name || 'the name field')}` : 'Press ctrl+l, then type the whole path into the field'}, such as ${example}, and press it again.`);
    const folder = own.find(({ kind, value: at }) => kind === 'list' && at)?.value; // A Mac takes no path in this field, and shows only the name of the folder.
    return cardFor({ path: value, shown: [folder, value].filter(Boolean).join(' > '), app, isOpening, isPrivate: startsByItself(`${folder}/${value}`) || value.startsWith('.'), detail: 'This Mac shows only the name of the folder, not the whole path.' });
  }
  if (/(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(value)) return no('Type the path without "." and ".." in it, so that the person sees the real place.');
  let path;
  try { path = await realPath(value, here.home); } catch (error) { if (error instanceof PlainError) return no(error.message); throw error; }
  const shown = shortPath(path, here.home), isEnd = SAVES(flat(ends?.name ?? ''));
  if (isOwn(path, here.store.folder) && (!isOpening || isClosed(path, here, false))) return no(OURS(shown));
  const isPrivate = Boolean(startsByItself(path) || closedPlace(path, placesOf(here)));
  if (!isPrivate && (isOpening || isEnd) && (await stat(path).catch(() => null))?.isDirectory()) return null; // Only goes into that folder.
  if (isPrivate || (!isOpening && isClosed(path, here, true)) || (isStrange(here.run, app.name) && !isNamed(path, here))) return cardFor({ path, shown, app, isOpening, isPrivate });
  return null;
}

function cardFor({ path, shown, app, isOpening, isPrivate, detail }) {
  const starts = startsByItself(path);
  return {
    level: isPrivate ? 'serious' : 'ask', path, exact: shown, title: `${isOpening ? 'Open' : 'Save'} ${basename(path)} in ${app.name}?`, ...(detail && { detail }), isPrivate, isOpening,
    ...(isPrivate && { warning: starts && !isOpening ? 'What stands in this file can start by itself, for example when you sign in, or let somebody in. Read it before you allow this.' : 'This is a private place. Settings and keys are kept there.' }),
  };
}
