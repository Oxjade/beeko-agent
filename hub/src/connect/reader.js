// Reads mails in a thread of its own. Anybody can send one, and nobody can promise that no mail keeps a reader busy. Then only this thread stands still, and never the hub that all phones wait for.
import { createHash } from 'node:crypto';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { PlainError } from '../checks.js';
import { pageText, plainText } from './letter.js';

/** What stands in the place of a mail that took too long, or that makes no sense. */
export const UNREADABLE = 'This mail could not be read.';
const PAGE_BYTES = 1_000_000, REST_MS = 60_000, START_MS = 60_000;

/** @typedef {{ text: string, replyTo?: string, messageId?: string, references?: string, invite?: string, files: { name: string, type: string, size: number, bytes?: Uint8Array }[] }} Read */
/** @returns {Promise<Read>} */
async function read(source, files) {
  const { default: PostalMime } = await import('postal-mime');
  const mail = await PostalMime.parse(source, { maxNestingDepth: 20 }), page = mail.html ? pageText(mail.html.slice(0, PAGE_BYTES)) : '', bytesOf = ({ content }) => (typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content));
  const calendar = mail.attachments.find((one) => one.mimeType === 'text/calendar');
  return {
    text: page || plainText((mail.text ?? '').slice(0, PAGE_BYTES)), // Mail programs show the page when there is one, so that is what the person knows.
    replyTo: mail.replyTo?.[0]?.address, messageId: mail.messageId, references: mail.references, invite: calendar && plainText(new TextDecoder().decode(bytesOf(calendar))),
    files: mail.attachments.filter((one) => one.disposition === 'attachment' || !one.related).map((one) => { const bytes = bytesOf(one); return { name: one.filename ?? '', type: one.mimeType, size: bytes.byteLength, ...(files && { bytes }) }; }),
  };
}

/** Mails that could not be read, so that nobody waits for one a second time. */
const stuck = new Set(), printOf = (source) => createHash('sha256').update(source).digest('base64');
/** One thread for all of them, one mail after the other. It rests after a while. */
let thread = null, turn = Promise.resolve(), rest;
function begin() {
  const worker = new Worker(new URL(import.meta.url), { workerData: { mails: true }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
  worker.on('error', () => {}); worker.on('exit', () => { if (thread === worker) thread = null; });
  return worker;
}
const end = () => { const old = thread; thread = null; old?.terminate(); };
function one(source, { files, signal, patience }) {
  signal?.throwIfAborted();
  const print = printOf(source);
  if (stuck.has(print)) throw new PlainError(UNREADABLE);
  clearTimeout(rest);
  const isNew = !thread, worker = thread ??= begin();
  worker.ref();
  return new Promise((resolve, reject) => {
    let timer, there = !isNew;
    const done = (go, value) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); worker.off('message', hear).off('error', giveUp); worker.unref(); rest = setTimeout(end, REST_MS).unref(); go(value); };
    const stop = () => { end(); done(reject, signal.reason); };
    const giveUp = () => { end(); if (there) { stuck.add(print); if (stuck.size > 5000) stuck.delete(stuck.values().next().value); } done(reject, new PlainError(UNREADABLE)); }; // Also when it ran out of memory over this one.
    const wait = () => { clearTimeout(timer); timer = setTimeout(giveUp, patience + source.length / 1000); };
    const hear = (message) => {
      if (message === null) { there = true; return wait(); }
      if (message.value) return done(resolve, message.value);
      return giveUp();
    };
    if (isNew) timer = setTimeout(giveUp, START_MS); else wait(); // A busy server can take long to begin a thread. That is not the fault of the mail.
    signal?.addEventListener('abort', stop); worker.on('message', hear).on('error', giveUp);
    worker.postMessage({ source, files });
  });
}
/** What this mail says. files: also what hangs on it. An error says that it could not be read.
 *  @param {Uint8Array} source @param {{ files?: boolean, signal?: AbortSignal, patience?: number }} [how] @returns {Promise<Read>} */
export function readApart(source, { files = false, signal, patience = 5000 } = {}) {
  const work = turn.then(() => one(source, { files, signal, patience }));
  turn = work.then(() => {}, () => {});
  return work;
}

if (!isMainThread && workerData?.mails) {
  parentPort.on('message', async ({ source, files }) => {
    try { const value = await read(source, files); parentPort.postMessage({ value }, value.files.flatMap(({ bytes }) => (bytes ? [bytes.buffer] : []))); } catch { parentPort.postMessage({}); }
  });
  parentPort.postMessage(null);
}
