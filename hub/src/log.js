// The database: the chat, what the model saw, files offered to phones, and the search index.
import { chmodSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomId } from '../../shared/protocol.js';
import { readJson } from './store.js';

/** @typedef {import('../../shared/protocol.js').ChatMessage} ChatMessage */
/** @typedef {'person'|'beeko'|'result'|'nudge'|'record'} RowKind */
/** @typedef {{ n: number, room: string, run: string, at: number, kind: RowKind, json: any, outside: boolean }} Row
 *  json by kind: person { text, chatId }, beeko { text, reasoning, calls: [{ id, name, args }] },
 *  result { callId, name, text, image? }, nudge { text }, record { text, messages: [{ n, text }] }. */
/** @typedef {{ text: string, kind: 'person'|'beeko'|'memory'|'note', ref: string, at: number, outside: boolean, score: number }} Hit
 *  score is -bm25: higher is better. Only the order means something. */
/** @typedef {{ id: string, path: string, name: string, type: string, size: number, changed: number, at: number }} OfferedFile */

const DAY_MS = 86_400_000;
const FILE_MS = 7 * DAY_MS;
const LOG_MS = 90 * DAY_MS;

const TABLES = `
CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS chat_at ON chat (at);
CREATE INDEX IF NOT EXISTS chat_waiting ON chat (at) WHERE json_extract(json, '$.state') = 'waiting';
CREATE TABLE IF NOT EXISTS log (n INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, run TEXT NOT NULL, at INTEGER NOT NULL,
  kind TEXT NOT NULL, json TEXT NOT NULL, outside INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS log_room ON log (room, n);
CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, path TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  size INTEGER NOT NULL, changed INTEGER NOT NULL, at INTEGER NOT NULL);`;
const SEARCH = `CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5 (text, kind UNINDEXED, ref UNINDEXED, at UNINDEXED, outside UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2')`;
/** Where the entries of each ref stand in the search table, which can only look for words. An earlier version did not know this list, so after one it is made again. */
const PLACES = `CREATE TABLE IF NOT EXISTS places (ref TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (ref, n)) WITHOUT ROWID`;
// Stands in for the search table when it could not be made.
const PLAIN = `(SELECT json_extract(json, '$.text') AS text, CASE json_extract(json, '$.role') WHEN 'user' THEN 'person' ELSE 'beeko' END AS kind,
  id AS ref, at, coalesce(json_extract(json, '$.outside'), 0) AS outside FROM chat WHERE json_extract(json, '$.state') IS NULL)`;

const messagesOf = (rows) => rows.map((row) => JSON.parse(row.json));
const hit = (row) => ({ ...row, outside: Boolean(row.outside) });

export class Log {
  #ready = new Map();

  /** @param {string} folder @param {() => number} now */
  constructor(folder, now = Date.now) {
    this.folder = folder;
    this.now = now;
    const path = join(folder, 'beeko.db');
    this.db = new DatabaseSync(path, { timeout: 2000 });
    chmodSync(path, 0o600);
    // secure_delete: what leaves the tables, such as a mail after "Disconnect", leaves the file too, and does not stay readable in it until something else needs the room.
    try { this.db.exec(`PRAGMA journal_mode=TRUNCATE; PRAGMA secure_delete=ON; PRAGMA foreign_keys=ON; ${TABLES}`); } catch (error) {
      this.close(); // Windows does not let anyone move an open file away.
      throw new Error(`${path} cannot be used (${error.message}). Move it away to start with an empty chat.`, { cause: error });
    }
    try { this.db.exec(SEARCH); this.searchable = true; } catch { this.searchable = false; }
    if (this.searchable) try { this.#place(); } catch (error) { this.close(); throw error; }
    try { this.#importOld(join(folder, 'chat.json')); } catch (error) { this.close(); throw error; }
  }
  close() { if (this.db.isOpen) this.db.close(); }

  #sql(text) {
    if (!this.#ready.has(text)) this.#ready.set(text, this.db.prepare(text));
    return this.#ready.get(text);
  }
  #place() {
    this.db.exec(PLACES);
    const mark = (table, n) => { const { count, last } = this.db.prepare(`SELECT count(*) AS count, max(${n}) AS last FROM ${table}`).get(); return `${count} ${last}`; };
    if (mark('places', 'n') !== mark('search', 'rowid')) this.together(() => this.db.exec('DELETE FROM places; INSERT INTO places (ref, n) SELECT ref, rowid FROM search'));
  }
  /** Runs fn, which must not wait for anything, so that all of its changes are saved or none. */
  together(fn) {
    if (this.db.isTransaction) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // ---- What the phone shows ----

  /** Adds a message, or replaces the one with the same id. It can be found with search unless it still waits. @param {ChatMessage} message */
  saveMessage(message) {
    const { id, at, role, text, state, outside } = message;
    this.together(() => {
      this.#sql('INSERT INTO chat (id, at, json) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json').run(id, at, JSON.stringify(message));
      this.index(id, state ? [] : [{ text, at, kind: role === 'user' ? 'person' : 'beeko', outside: role !== 'user' && outside }]);
    });
  }
  /** The time for a new message. It comes last in the chat even when the clock was set back. */
  nextAt() { return Math.max(this.now(), this.#sql('SELECT max(at) AS at FROM chat').get().at ?? 0); }
  /** @returns {ChatMessage|null} */
  message(id) {
    const row = this.#sql('SELECT json FROM chat WHERE id = ?').get(id);
    return row ? JSON.parse(row.json) : null;
  }
  /** The newest messages, oldest first, or the newest ones before a message.
   *  @param {{ limit?: number, before?: string }} [options] @returns {{ messages: ChatMessage[], more: boolean }} */
  chat({ limit = 100, before } = {}) {
    const rows = before
      ? this.#sql('SELECT json FROM chat WHERE (at, rowid) < (SELECT at, rowid FROM chat WHERE id = ?) ORDER BY at DESC, rowid DESC LIMIT ?').all(before, limit + 1)
      : this.#sql('SELECT json FROM chat ORDER BY at DESC, rowid DESC LIMIT ?').all(limit + 1);
    return { messages: messagesOf(rows.slice(0, limit)).reverse(), more: rows.length > limit };
  }
  /** That message with up to `count` messages before and after it. @returns {ChatMessage[]} */
  around(id, count = 5) {
    const after = this.#sql('SELECT json FROM chat WHERE (at, rowid) >= (SELECT at, rowid FROM chat WHERE id = ?) ORDER BY at, rowid LIMIT ?').all(id, count + 1);
    return [...this.chat({ limit: count, before: id }).messages, ...messagesOf(after)];
  }
  /** Messages sent during a run that Beeko has not read yet, oldest first. @returns {ChatMessage[]} */
  waiting() { return messagesOf(this.#sql(`SELECT json FROM chat WHERE json_extract(json, '$.state') = 'waiting' ORDER BY at, rowid`).all()); }

  // ---- What the model saw. Only added to, never changed ----

  /** @param {{ room: string, run: string, kind: RowKind, json: any, outside?: boolean, at?: number }} row @returns {number} its number */
  addRow({ room, run, kind, json, outside = false, at = this.now() }) {
    return Number(this.#sql('INSERT INTO log (room, run, at, kind, json, outside) VALUES (?, ?, ?, ?, ?, ?)')
      .run(room, run, at, kind, JSON.stringify(json), Number(outside)).lastInsertRowid);
  }
  /** The rows of a room's current context, oldest first. @returns {Row[]} */
  rows(room) {
    return this.#sql('SELECT * FROM log WHERE room = ? AND n >= ? ORDER BY n').all(room, this.state(`start:${room}`, 0))
      .map((row) => ({ ...row, json: JSON.parse(row.json), outside: Boolean(row.outside) }));
  }
  /** Lets the room's context start at this row from now on. */
  setStart(room, n) { this.setState(`start:${room}`, n); }

  // ---- Small values. The names are listed in section 1.3 ----

  state(name, fallback = null) {
    const row = this.#sql('SELECT json FROM state WHERE name = ?').get(name);
    return row ? JSON.parse(row.json) : fallback;
  }
  /** null removes it. */
  setState(name, value) {
    if (value === null) this.#sql('DELETE FROM state WHERE name = ?').run(name);
    else this.#sql('INSERT OR REPLACE INTO state (name, json) VALUES (?, ?)').run(name, JSON.stringify(value));
  }
  /** Every value whose name starts like this, for example 'open:'. @returns {{ name: string, value: any }[]} */
  states(start) {
    return this.#sql('SELECT name, json FROM state WHERE substr(name, 1, length(?)) = ? ORDER BY name').all(start, start)
      .map((row) => ({ name: row.name, value: JSON.parse(row.json) }));
  }

  // ---- Files offered to phones ----

  /** @param {{ path: string, name: string, type: string, size: number, changed: number }} file  changed is mtimeMs, rounded.
   *  @returns {import('../../shared/protocol.js').FileInfo} */
  addFile({ path, name, type, size, changed }) {
    const [id, at] = [randomId(), this.now()];
    this.#sql('INSERT INTO files (id, path, name, type, size, changed, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, path, name, type, size, Math.round(changed), at);
    return { id, name, type, size, until: at + FILE_MS };
  }
  /** Null when the offer ended. @returns {OfferedFile|null} */
  file(id) { return this.#sql('SELECT * FROM files WHERE id = ? AND at > ?').get(id, this.now() - FILE_MS) ?? null; }

  // ---- Search ----

  /** Replaces everything the index holds for this ref: a message id, or a file such as 'memory.md'.
   *  @param {string} ref @param {{ text: string, kind: Hit['kind'], at: number, outside?: boolean }[]} entries */
  index(ref, entries) {
    if (!this.searchable) return;
    this.together(() => {
      this.#sql('DELETE FROM search WHERE rowid IN (SELECT n FROM places WHERE ref = ?)').run(ref);
      this.#sql('DELETE FROM places WHERE ref = ?').run(ref);
      for (const { text, kind, at, outside } of entries) {
        if (!text) continue;
        const { lastInsertRowid } = this.#sql('INSERT INTO search (text, kind, ref, at, outside) VALUES (?, ?, ?, ?, ?)').run(text, kind, ref, at, Number(Boolean(outside)));
        this.#sql('INSERT INTO places (ref, n) VALUES (?, ?)').run(ref, lastInsertRowid);
      }
    });
  }
  /** @param {string} query in FTS5 form, made by ftsQueries in memory.js @returns {Hit[]} best first */
  search(query, limit = 200) {
    if (!this.searchable) return [];
    return this.#sql('SELECT text, kind, ref, at, outside, -bm25(search) AS score FROM search WHERE search MATCH ? ORDER BY bm25(search) LIMIT ?').all(query, limit).map(hit);
  }
  /** Finds a piece of text as it is, newest first. For languages without spaces, and when there is no index. @returns {Hit[]} */
  searchPlain(piece, limit = 200) {
    return this.#sql(`SELECT text, kind, ref, at, outside, 0 AS score FROM ${this.searchable ? 'search' : PLAIN} WHERE text LIKE ? ESCAPE '\\' ORDER BY at DESC LIMIT ?`)
      .all(`%${piece.replace(/[\\%_]/g, '\\$&')}%`, limit).map(hit);
  }

  // ---- Cleaning up ----

  /** Deletes the chat, what the model saw of it, and saved long results. Keeps the index of the Markdown files. */
  clear() {
    this.together(() => {
      this.db.exec('DELETE FROM chat; DELETE FROM files');
      // A scheduled run that is still working needs its own rows.
      this.#sql(`DELETE FROM log WHERE room NOT IN (SELECT json_extract(json, '$.room') FROM state WHERE name LIKE 'open:%' AND json_extract(json, '$.room') <> 'main')`).run();
      for (const name of ['prompt', 'tag', 'sight', 'start:main']) this.setState(name, null);
      if (this.searchable) this.db.exec(`DELETE FROM search WHERE kind IN ('person', 'beeko'); INSERT INTO search (search) VALUES ('optimize'); DELETE FROM places WHERE n NOT IN (SELECT rowid FROM search)`);
    });
    this.db.exec('VACUUM'); // Gives the room back, and clears what an earlier version has left readable in the file.
    rmSync(join(this.folder, 'outputs'), { recursive: true, force: true });
  }
  /** Removes old rows that no context needs any more, and offers that ended. */
  prune() {
    const old = this.now() - LOG_MS;
    this.#sql(`DELETE FROM log WHERE at < ? AND (room LIKE 'job:%' OR n < coalesce((SELECT CAST(json AS INTEGER) FROM state WHERE name = 'start:' || room), 0))`).run(old);
    this.#sql('DELETE FROM files WHERE at < ?').run(this.now() - FILE_MS);
  }

  /** Takes over the chat of the first version. Safe to repeat if the server stops in the middle. */
  #importOld(path) {
    const old = readJson(path, null);
    if (!old) return;
    this.together(() => {
      let run = 'import';
      for (const message of old) {
        if (this.message(message.id)) continue;
        this.saveMessage(message);
        if (message.role === 'user') run = message.id; // Each question with its answer is one run.
        if (!message.text) continue;
        const [kind, json] = message.role === 'user' ? ['person', { text: message.text, chatId: message.id }] : ['beeko', { text: message.text, reasoning: '', calls: [] }];
        this.addRow({ room: 'main', run, kind, json, at: message.at });
      }
    });
    renameSync(path, `${path}.old`);
  }
}
