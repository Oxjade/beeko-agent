// The made-up server: the skills behind the page Skills, and three helpers that read at the same time.

const TEXTS = {
  'server-check': '1. Look at the disks, the memory and the load.\n2. Look which services have failed since yesterday.\n3. Look whether updates are waiting.\n4. Name only what needs attention, the most important first.',
  'slow-internet': '1. Ask the router, then a server outside, how long an answer takes.\n2. Compare the DNS servers.\n3. Say in one sentence where the time is lost, and what helps.',
  'publish-site': '1. Build the website in ~/site.\n2. Copy it to the web server, into a new folder.\n3. Open it and look whether the first page is right.\n4. Only then let the address show the new folder.',
  'free-up-space': '1. Find the ten largest folders.\n2. Say what each of them is for.\n3. Ask before you remove anything.\n4. Look afterwards how much is free.',
};
const skills = ({ world }) => ({ type: 'skills', skills: world.skills });

export const hears = {
  getSkill(demo, { name }) {
    const one = demo.world.skills.find((skill) => skill.name === name);
    demo.tell({ type: 'skill', name, ...(one ? { ...one, text: TEXTS[name] ?? one.description } : { gone: true }) });
  },
  stopHelper({ world }, { id }) { world.team?.get(id)?.(); },
  forgetSkill(demo, { name }) { demo.world.skills = demo.world.skills.filter((skill) => skill.name !== name || !skill.mine); demo.tell(skills(demo)); },
};

const PLACES = [
  ['cellar.example', 'Reading the prices of cellar.example', '500 GB for 5 USD a month.\nYou can take your files out at any time, without a fee.'],
  ['north.example', 'Reading the terms of north.example', '500 GB for 3 USD a month.\nTaking files out costs 0.01 USD for each GB.'],
  ['tide.example', 'Reading the questions about tide.example', '500 GB for 4 USD a month.\nI found nothing about what it costs to take files out.'],
];
/** The programs do not exist. What they need is compared with the made-up server. */
const PROGRAMS = [
  ['Nightcopy', 'Reading the manual of Nightcopy', 'Copies only what changed, encrypts it, and needs 200 MB of memory.\nOne command brings a single file back.'],
  ['Vaultrow', 'Reading the requirements of Vaultrow', 'Needs 6 GB of memory and a database of its own.\nMade for whole companies.'],
  ['Driftback', 'Reading the changes of Driftback', 'Small and quick.\nThe last version is from 2021.'],
  ['Boxkeep', 'Reading the manual of Boxkeep', 'Needs a screen to set it up.\nIt has no way to do that over SSH.'],
  ['Twinfold', 'Reading the questions about Twinfold', 'Copies every file whole each time.\nFor 52 GB of backups that fills your disk in a few days.'],
];
/** For demo-stories.js. Each of the three can be stopped, and then the answer says that it is missing. */
export const stories = [
  [/\bcompare\b|\bbackup programs?\b/i, function* (me, words) {
    const programs = /\bprograms?\b/i.test(words), wanted = programs ? PROGRAMS : PLACES, count = wanted.length, sending = `Sending ${count} helpers`;
    yield* me.first(programs ? 'I will let five helpers look, one for each program and three at a time.' : 'I will let three helpers read at the same time.');
    const sent = me.step('reading', sending, 'mind'), team = me.world.team = new Map(), waits = { ended: undefined };
    const all = wanted.map(([name, doing, found]) => {
      const text = programs ? `Find out whether ${name} fits your server` : `Find out what 500 GB of backups cost at ${name}`, tell = me.step('waiting', text, 'mind'), one = { name, found, open: true, begin: () => one.open && tell('open', text, { ...waits, verb: 'reading', helper: { doing } }) };
      one.end = (state, helper) => { if (!one.open) return; one.open = false; one.good = state === 'done'; tell(state, text, { verb: 'reading', helper }); };
      const id = tell('open', text, { ...waits, helper: {} });
      team.set(id, () => one.end('stopped', { why: 'You stopped this one.' }));
      return one;
    });
    me.status('reading', sending);
    for (const one of all.slice(0, 3)) { yield 350; one.begin(); }
    for (const [turn, i] of [1, 0, 2, 4, 3].filter((at) => at < count).entries()) { yield [2600, 1700, 2300, 1500, 1200][turn]; all[i].end('done', { found: all[i].found, spent: 9000 + i * 1300 }); all[turn + 3]?.begin(); } // The next one starts when one is done.
    team.clear();
    const good = all.filter((one) => one.good);
    sent(good.length ? 'done' : 'failed', good.length ? `${good.length} of ${count} helpers gave a result` : `Did not work: ${sending}`, good.length && { helper: { sent: count } });
    yield 400;
    const missing = all.filter((one) => !one.good).map(({ name }) => name), gap = missing.length ? ` ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} missing here, because you stopped that.` : '';
    if (!good.length) return yield* me.write(`You stopped all ${programs ? 'five' : 'three'}, so I have nothing to compare.`);
    if (programs) return yield* me.write(`${good.includes(all[0]) ? `**Nightcopy** fits atlas best. It needs 200 MB of memory, encrypts the copies, and you can bring back a single file over SSH.\n\n${[['Vaultrow', 'needs 6 GB of memory, and atlas has 8 GB in all'], ['Driftback', 'had no update since 2021'], ['Boxkeep', 'cannot be set up over SSH'], ['Twinfold', 'copies every file whole each time']].filter(([name]) => good.some((one) => one.name === name)).map(([name, why]) => `- **${name}** ${why}.`).join('\n')}\n\n` : 'I cannot name the best one, because you stopped the look at Nightcopy. '}${gap.trim()}${gap ? ' ' : ''}These programs are made up.`);
    yield* me.write(`${good.includes(all[0]) ? 'Take **cellar.example**: 5 USD a month, and you get your files back without a fee. That counts on the day you need them.' : `The best of what is left is **${good[0].name}**. ${good[0].found.split('\n').join(' ')}`}${gap} These places are made up.`);
  }],
];
