// What the rounds and the brief remember between two looks, and what they say. Both lie in the database. When that takes nothing any more they stay here until it does, because a disk that is full is just what the person has to hear of.
import { randomId } from '../../../shared/protocol.js';

/** @typedef {import('../server.js').Parts} Parts */
/** @type {WeakMap<Parts, { values: Map<string, any>, said: any[] }>} */
const waiting = new WeakMap();
const of = (parts) => { if (!waiting.has(parts)) waiting.set(parts, { values: new Map(), said: [] }); return waiting.get(parts); };

/** @param {Parts} parts @param {string} name */
export function kept(parts, name, fallback = null) { const { values } = of(parts); return values.has(name) ? structuredClone(values.get(name)) : parts.log.state(name, fallback); }
/** @param {Parts} parts @param {string} name */
export function keep(parts, name, value) {
  const { values } = of(parts);
  try { parts.log.setState(name, value); values.delete(name); } catch (error) {
    if (!values.size) console.error('Could not save what the rounds have seen, so it stays in memory:', error.message);
    values.set(name, structuredClone(value));
  }
}
/** Says it in the chat and on every phone that is connected. @param {Parts} parts @returns {any} the whole message */
export function speak(parts, message) {
  const id = randomId();
  try { return parts.say({ id, ...message }); } catch (error) {
    console.error('Could not save a message, so it goes to the phones alone:', error.message);
    const whole = { id, role: 'assistant', at: parts.clock.now(), ...message };
    for (const type of ['message', 'done']) parts.sendAll({ type, message: whole });
    of(parts).said.push(whole);
    return whole;
  }
}
/** There may be room again. */
export function catchUp(parts) {
  const { values, said } = of(parts);
  try {
    for (const [name, value] of values) { parts.log.setState(name, value); values.delete(name); }
    while (said.length) { parts.log.saveMessage(said[0]); parts.runs.told(said.shift()); }
  } catch { /* Still full. It is tried again at the next look. */ }
}
