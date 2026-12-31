// Everything Beeko can do beyond its base. Each ability has a folder of its own and brings all it needs, so that no file here has to change for it.
import { ability as browser } from './browser/ability.js';
import { ability as connect } from './connect/ability.js';
import { ability as helpers } from './helpers/ability.js';
import { ability as itself } from './itself/ability.js';
import { ability as machines } from './machines/ability.js';
import { ability as people } from './people/ability.js';
import { ability as ring } from './ring/ability.js';
import { ability as screen } from './screen/ability.js';
import { ability as watch } from './watch/ability.js';

/**
 * @typedef {import('./server.js').Parts} Parts
 * @typedef {{
 *   name: string,
 *   ready?: (parts: Parts) => boolean,                    // this server has it, so the app shows its page
 *   parts?: Record<string, new (parts: Parts) => { start?: () => void, close?: () => void }>,   // each becomes parts[key]
 *   definitions?: any[], bodies?: import('./tools/index.js').ToolBody[],                        // the tools: what the model sees, and what runs
 *   wrap?: (tool: import('./tools/index.js').Tool, parts: Parts) => import('./tools/index.js').Tool|undefined,   // gives an existing tool one more input, such as machine, and its own rule and run around the old ones
 *   drawers?: { name: string, says: string|((parts: Parts) => string), when: string[]|((parts: Parts) => string[]), tools: string[] }[],   // see tools/drawers.js
 *   cannot?: (here: { has: (tool: string) => boolean, mode: string }) => { missing?: string[], says?: string }|null,   // for "Limits right now"
 *   actions?: Record<string, (parts: Parts, phone: any, message: any) => any>,                 // what a message of a phone does. A text that comes back is the reason why not
 *   errors?: Record<string, string>,                      // how that reason is sent: 'settingsError connection' or 'refused sign'
 *   settings?: (parts: Parts) => object,                  // more fields of the settings
 *   secrets?: (parts: Parts) => (string|undefined)[],     // taken out of everything the model and the phone see
 *   sources?: (parts: Parts) => any[],                    // what the rounds look at. See itself/rounds.js
 *   doors?: Record<string, (parts: Parts, request: any, response: any) => any>,   // 'GET /connected': pages of the web server
 *   lines?: Record<string, (parts: Parts, socket: import('ws').WebSocket, door: { known: () => void, wrong: () => void, tired: () => boolean }) => void>,   // '/machine': who comes in there is no phone, and signs in with this. known: it did. wrong: it showed a code that does not exist. tired: it did that too often
 *   sent?: (parts: Parts, message: any, from?: any) => void,   // everything that goes to all phones passes here, and "told". from: only with told, the phone that changed something
 *   left?: (parts: Parts, phone: any, removed: { id: string, name?: string, keys?: object }|null) => void,   // a phone went away. removed: for good, with its name and its keys, and store.device() no longer knows it. phone may be only { deviceId } then, because it was not connected
 *   now?: (parts: Parts, phone: any) => object[],   // messages for a phone that has just come in: what is going on right now, such as an open call, or what this phone is still asked
 * }} Ability
 */

/** @type {Ability[]} In this order for ever, because the prompt is built from it. */
export const abilities = [browser, connect, helpers, itself, machines, people, ring, screen, watch];
