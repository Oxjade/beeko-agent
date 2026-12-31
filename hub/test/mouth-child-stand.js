// Stands in for mouth-child.js: answers after as long as the text says. "work 300 sound 2" works 300 ms for 2 seconds of sound. "die" ends, "hang" never answers.
const wait = (ms) => new Promise((done) => setTimeout(done, ms)); let line = Promise.resolve();
process.on('message', ({ id, text }) => { line = line.then(async () => {
  if (text.includes('die')) process.exit(1); if (text.includes('hang')) return new Promise(() => {});
  const [, work = 20, sound = 1, took = work / 1000] = /work (\d+) sound ([\d.]+)(?: took ([\d.]+))?/.exec(text) ?? []; await wait(Number(work));
  process.send({ is: 'sound', id, rate: 1000, pcm: new Int16Array(Math.round(Number(sound) * 1000)).fill(5), took: Number(took) });
}); });
process.on('disconnect', () => process.exit(0));
if (process.env.SECRET) process.exit(3); // No key of the server may arrive here.
process.send({ is: 'ready', rate: 1000, voices: 10 });
