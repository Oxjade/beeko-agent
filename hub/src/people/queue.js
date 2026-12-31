// In which order the voice makes its sentences. Something that is waited for goes first. What is made in advance rests while the other side speaks, because the ear needs the processor then.
export function queue() {
  const waiting = []; let rest = false;
  const put = (job) => { if (job.quick) waiting.splice(waiting.findLastIndex((one) => one.quick) + 1, 0, job); else waiting.push(job); };
  return {
    put,
    /** Made in advance, and now somebody waits for it. */
    now(id) { const i = waiting.findIndex((job) => job.id === id); if (i >= 0) put({ ...waiting.splice(i, 1)[0], quick: true, later: false }); },
    /** Nobody wants it any more. True when it was still waiting. */
    drop(id) { const i = waiting.findIndex((job) => job.id === id); if (i >= 0) waiting.splice(i, 1); return i >= 0; },
    rest(on) { rest = on; },
    next() { const i = waiting.findIndex((job) => !(rest && job.later)); return i < 0 ? null : waiting.splice(i, 1)[0]; },
  };
}
