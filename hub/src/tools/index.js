// The tool list in its fixed order, minus what cannot work on this machine.
import { abilities } from '../abilities.js';
import { madeName } from '../allow.js';
import * as computer from './computer.js';
import { definitions, reportDefinition } from './definitions.js';
import * as everyday from './everyday.js';
import * as files from './files.js';
import * as home from './home.js';

/** @typedef {import('../allow.js').Rule} Rule */

/**
 * What a tool gets. Everything in Parts, plus:
 * @typedef {import('../server.js').Parts & {
 *   signal: AbortSignal,                                       // Stop, and in run() also the tool's time limit. Pass it on to everything that waits
 *   run: import('../run.js').Run,
 *   rule: Rule,                                                // only in run(): what rule() returned
 *   did?: 'opened'|'sent'|'cancelled'|'nothing',               // only in run(), when the card opened another app of the phone: what became of it
 *   ask: (question: { question: string, options?: string[], pick?: 'contact'|'search', detail?: string, signal?: AbortSignal }) => Promise<{ answered: boolean, text: string }>,
 *   emit: (message: { type: 'status', verb: import('../../../shared/protocol.js').Verb, text?: string }   // run.js adds the id, sends at most one word
 *     | { type: 'plan', steps: import('../../../shared/protocol.js').PlanStep[] }) => void,                // in 150 ms, and none in a scheduled run
 *   waiting: (open: boolean) => void,                          // a card opened or closed: the word "waiting", and the working time stops
 *   mayRead?: (path: string) => Promise<boolean>               // only on a machine of another server: whether this file may be read right now without asking
 * }} Here
 */

/**
 * @typedef {{
 *   ok: boolean,
 *   text: string,            // what the model reads; the first line says what is true now
 *   outside?: string,        // where outside text came from, in words. run.js adds the fence and sets the mark
 *   seen?: string,           // beside outside: the same in a few words for the person, such as "example.org". Empty: nothing that anybody else could have worded, or a command that only looks
 *   quiet?: boolean,         // beside outside: a fence, but no mark
 *   files?: import('../../../shared/protocol.js').FileInfo[],   // from log.addFile
 *   image?: string,          // a path in outputs/, for a model that can see
 *   done?: string,           // the past-tense line for the phone, such as "Read notes.txt"
 *   pages?: { url: string, asked?: string, title?: string, text?: string, how?: 'read'|'found' }[],   // web pages that this text comes from, for the sources below the answer
 *   facts?: import('../../../shared/protocol.js').UsedFact[],   // saved facts in it, for the phone
 *   did?: [about: string, wanted: any][],   // what this call changed, each by its path, id or command, with what check() needs to look at it again.
 *                                           // A later result about the same thing takes its place
 *   known?: boolean,         // not done, because it is so already
 *   cut?: boolean,           // beside ok: false. It broke off, and nobody knows how far it got. So the phone does not say that it did not work
 *   loose?: boolean,         // it may have changed any file, so what was done before may be different now
 *   report?: { outcome: 'done'|'nothing_new'|'blocked', message: string }   // ends a scheduled run
 * }} Result
 */

/** What looking again gave. ok: as it should be, or not, or null when that cannot be told. text: one short line for the person, without a full stop.
 *  many: how several of these are said in one line: "14 files are in Pictures". failed: it was tried and did not work.
 *  @typedef {{ ok: boolean|null, text: string, failed?: boolean, many?: { says: string, isFile: boolean } }} Look */

/**
 * @typedef {{
 *   name: string, verb: import('../../../shared/protocol.js').Verb,
 *   changes: boolean,        // true when it alters anything
 *   seconds: number,         // time limit of run(); while here.ask waits it does not count
 *   where?: 'mind'|'web'|'home',                               // what it works with, for the picture on the phone. Without it: this machine
 *   title: (args: any, parts: import('../server.js').Parts) => string,   // shown on the phone while it works. The list holds it with the parts already in it
 *   rule: (args: any, here: Here) => Rule | Promise<Rule>,
 *   run: (args: any, here: Here) => Result | Promise<Result>,  // may throw: run.js makes "<tool> failed: ..." of it
 *   check?: (about: string, wanted: any, here: Here) => Look | Promise<Look>,   // before the run ends, for each `did`. Quick, and never changes anything
 *   right?: (row: string, here: Here) => Promise<import('../itself/orders.js').Right|null>,   // a line of a standing order that means this tool: the same act as its rule gives. Null: the line is about something else
 *   works?: (parts: import('../server.js').Parts) => boolean   // false leaves it out of the list
 * }} ToolBody   A tool file exports these.
 * @typedef {ToolBody & { description: string, parameters: { type: 'object', properties: any, required: string[] } }} Tool
 */

const bodies = [...Object.values({ ...computer, ...everyday, ...files, ...home }).filter((item) => item.verb), ...abilities.flatMap((one) => one.bodies ?? [])];
const all = [...definitions, ...abilities.flatMap((one) => one.definitions ?? [])].sort((a, b) => (a.name < b.name ? -1 : 1)); // One order for ever: the service keeps what it has seen before.

/** The tools of one run, in the order the model sees. @param {import('../server.js').Parts} parts @param {{ job?: boolean }} [options] @returns {Tool[]} */
export function toolsFor(parts, { job = false } = {}) {
  return [...all, ...(job ? [reportDefinition] : [])]
    .map((definition) => { const body = bodies.find(({ name }) => name === definition.name); return { ...definition, ...body, title: (args) => body.title(args, parts) }; })
    .map((tool) => abilities.reduce((one, { wrap }) => wrap?.(one, parts) ?? one, tool)) // Another machine, or files in the cloud, for a tool that is there already.
    .filter((tool) => tool.works?.(parts) ?? true) // After that, because what cannot work here may work on another machine.
    .map((tool) => (tool.name === 'run_command' && parts.platform.os === 'windows' ? { ...tool, description: `${tool.description} Write it for Windows PowerShell.` }
      : tool.name === 'write_file' ? { ...tool, description: tool.description.replace('~/Beeko', madeName(parts.home)) } : tool));
}

/** The `tools` field of a request. @param {Tool[]} tools */
export const toolSchemas = (tools) => tools.map(({ name, description, parameters }) => ({
  type: 'function', function: { name, description, parameters: { ...parameters, properties: Object.fromEntries(Object.entries(parameters.properties).map(([key, { allowEmpty, ...rule }]) => [key, rule])) } },
}));
