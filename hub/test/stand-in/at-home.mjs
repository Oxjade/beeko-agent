// Loaded in front of a whole Beeko, see ../second-machine.js. That machine stands at home then, also when these tests run on a rented computer, and it knows what its file says and measures nothing new.
import { readFileSync } from 'node:fs';
import { Line, readRows } from '../../src/machines/line.js';

Line.prototype.start = function start() {
  const { store, platform } = this.parts, { health } = platform;
  this.rows = readRows(store.path('line.jsonl'), Date.now()); this.where = { place: 'home', metered: false };
  // What the test writes into this file counts for how the machine is.
  platform.health = async (options) => { const found = await health(options); try { return { ...found, services: null, ...JSON.parse(readFileSync(store.path('health.json'), 'utf8')) }; } catch { return found; } };
};
