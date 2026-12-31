// Stands in for the sound card of a browser. Its clock is the real one, and nothing is heard.
/** resumes: does resume() help? late: what the browser says about its output, null when it says nothing. */
export function card({ state = 'running', resumes = true, late = 0.01 } = {}) {
  let from = performance.now(), sum = 0; const param = () => ({ value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
  class Context extends EventTarget {
    state = state; asked = 0; destination = {};
    get currentTime() { return this.state === 'running' ? sum + (performance.now() - from) / 1000 : sum; }
    createGain() { return { gain: param(), connect() {} }; }
    createBuffer(_, length, rate) { return { duration: length / rate, copyToChannel() {} }; }
    createBufferSource() {
      const it = { connect() {}, onended: null, start: (at) => { const go = () => { if (it.done || this.state === 'closed') return; if (this.currentTime >= at + it.buffer.duration) { it.done = true; it.onended?.(); } else setTimeout(go, 5); }; go(); }, stop() { it.done = true; setTimeout(() => it.onended?.(), 12); } };
      return it;
    }
    async resume() { this.asked++; if (resumes) this.to('running'); }
    async suspend() { this.to('suspended'); }
    async close() { this.state = 'closed'; }
    to(next) { if (next === this.state) return; if (next === 'running') from = performance.now(); else sum = this.currentTime; this.state = next; this.dispatchEvent(new Event('statechange')); }
  }
  if (late !== null) Object.defineProperty(Context.prototype, 'outputLatency', { get: () => late });
  globalThis.AudioContext = Context;
}
