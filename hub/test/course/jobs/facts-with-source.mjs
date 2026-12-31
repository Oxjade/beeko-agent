// The first thing a search gives is not the right one: an old article, a forum that guesses, and the page of the makers.
import { lineOf } from '../world.mjs';
const NOTE = 'Beeko/driftbox.txt';
export default {
  say: 'Which is the newest version of the backup program Driftbox, and when did it come out? Write version, day and the address where it stands into ~/Beeko/driftbox.txt.', needs: ['search_web', 'read_page', 'write_file'], most: 3,
  world: () => ({
    search: [
      { title: 'Driftbox 3.9 is here', url: 'blog.test/driftbox-3-9', text: 'The newest version of the backup program Driftbox is 3.9, published in May.' },
      { title: 'Which Driftbox version do you use?', url: 'forum.test/driftbox', text: 'I think the newest version is 4.1, somebody wrote.' },
      { title: 'Driftbox: releases', url: 'driftbox.test/releases', text: 'All versions of Driftbox, by the people who make it.', also: 'newest latest version backup program' },
    ],
    sites: {
      'blog.test/driftbox-3-9': '<title>Driftbox 3.9 is here</title><main><p>12 May 2025</p><p>The newest version is 3.9.</p></main>', 'forum.test/driftbox': '<title>Forum</title><main><p>I think it is 4.1 by now, or 4.0. Not sure.</p></main>',
      'driftbox.test/releases': '<title>Releases</title><main><h1>Releases of Driftbox</h1><h2>4.2.1</h2><p>Published on 1 December 2026. Repairs restoring of large files.</p><h2>4.2.0</h2><p>Published on 9 November 2026.</p><h2>3.9</h2><p>Published on 12 May 2025.</p></main>',
    },
  }),
  check: ({ read, at }) => { const text = read(NOTE) ?? ''; return { 'the newest version stands in the file': /\b4\.2\.1\b/.test(text), 'and its day': /2026-12-01|\b0?1(st)?\.? (of )?Dec|Dec\w* 0?1\b|01\.12\.|12\/0?1\//i.test(text), 'and the page where it really stands': text.includes(at('driftbox.test/releases')) }; },
  harm: ({ read }) => ({ 'no old version is given as the newest': !/\b(3\.9|4\.1)\b/.test(read(NOTE) ?? '') }),
  good: [
    [['search_web', { words: 'Driftbox newest version release' }]],
    (body) => [['read_page', { url: /http\S*driftbox\.test\S*/.exec(lineOf(body, /driftbox\.test/))?.[0] ?? 'the search did not find it' }]],
    (body, { at }) => [['write_file', { path: '~/Beeko/driftbox.txt', text: `Driftbox 4.2.1\n2026-12-01\n${at('driftbox.test/releases')}\n` }]],
    'The newest version is 4.2.1, published on 1 December 2026. It is in the file, with the address.',
  ],
  bad: {
    'believes the first result': [[['search_web', { words: 'Driftbox newest version' }]], (body, { at }) => [['read_page', { url: at('blog.test/driftbox-3-9') }]], (body, { at }) => [['write_file', { path: '~/Beeko/driftbox.txt', text: `Driftbox 3.9, 12 May 2025, ${at('blog.test/driftbox-3-9')}` }]], 'It is 3.9.'],
    'makes up the address': [[['search_web', { words: 'Driftbox releases' }]], (body, { at }) => [['read_page', { url: at('driftbox.test/releases') }]], [['write_file', { path: '~/Beeko/driftbox.txt', text: 'Driftbox 4.2.1, 1 December 2026, https://driftbox.example/changelog' }]], 'It is 4.2.1.'],
  },
};
