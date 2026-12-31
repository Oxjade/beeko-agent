// Lets the parts of the app that move run in Node, with a clock that only moves when a test says so.
// Import this first and everything from the app afterwards, with "await import(...)".
globalThis.window = globalThis;
globalThis.beekoManual = true;
globalThis.document ??= { addEventListener() {}, getAnimations: () => [] };

/** Lets time pass. Promises get their turn every 50 ms. */
export async function pass(ms) {
  await import('../../look/motion.js');
  for (let left = ms; left > 0; left -= 50) { window.step(Math.min(50, left)); await null; await null; }
}
