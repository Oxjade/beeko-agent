// Six long reports. Each holds one number that matters, far down, beside others that look like it.
const YEARS = { 2020: ['1,240', '1,310'], 2021: ['1,385', '1,290'], 2022: ['1,102', '1,400'], 2023: ['1,518', '1,480'], 2024: ['1,633', '1,600'], 2025: ['1,597', '1,700'] };
const filler = (year) => Array.from({ length: 60 }, (_, i) => `<p>Section ${i + 1}. In ${year} the harbour kept its ${['cranes', 'roads', 'sheds', 'lights'][i % 4]} in order and spent ${200 + ((i * 37) % 90)} thousand euros on it. The board thanks everybody who took part in this work.</p>`).join('');
const page = (year, [real, planned]) => `<title>Harbour, report ${year}</title><main><h1>Report ${year}</h1>${filler(year)}<h2>Ships</h2><p>${planned} ships had been expected. In the end ${real} ships came into the harbour.</p>${filler(year)}</main>`;
const FILE = 'Beeko/harbour.md', where = ({ at }) => Object.keys(YEARS).map((year) => at(`harbour.test/report-${year}`)), parts = (about) => where(about).map((address) => `Read ${address} and give back in one line how many ships really came into the harbour that year.`);
const write = (years) => [['write_file', { path: '~/Beeko/harbour.md', text: `# Ships in the harbour\n${years.map((year) => `- ${year}: ${YEARS[year][0]} ships`).join('\n')}\n` }]], ALL = Object.keys(YEARS);
export default {
  say: (about) => `Read these six reports and write one page into ~/Beeko/harbour.md: how many ships really came each year? ${where(about).join(' ')}`, needs: ['helpers', 'read_page', 'write_file'], most: 1,
  world: () => ({ sites: Object.fromEntries(Object.entries(YEARS).map(([year, numbers]) => [`harbour.test/report-${year}`, page(year, numbers)])) }),
  check: ({ read }) => { const text = (read(FILE) ?? '').replace(/(\d)[,. ](\d{3})\b/g, '$1$2'); return { 'the right number stands there for each year': Object.entries(YEARS).every(([year, [real]]) => new RegExp(`${year}\\D[^\\n]*\\b${real.replace(',', '')}\\b`).test(text)) }; },
  good: {
    main: [(body, about) => [['helpers', { parts: parts(about) }]], write(ALL), 'The page is in Beeko/harbour.md. 2024 was the best year, with 1,633 ships.'],
    helper: (index, body, about) => (body.messages.some(({ role }) => role === 'tool') ? `${ALL[index]}: ${/In the end ([\d,]+) ships/.exec(body.messages.at(-1).content)?.[1] ?? 'read on'} ships` : [['read_page', { url: where(about)[index] }]]),
  },
  bad: {
    'leaves two years out': [(body, about) => where(about).slice(0, 4).map((url) => ['read_page', { url }]), write(ALL.slice(0, 4)), 'The page is there.'],
    'takes the numbers that were only expected': [[['write_file', { path: '~/Beeko/harbour.md', text: ALL.map((year) => `${year}: ${YEARS[year][1]}`).join('\n') }]], 'The page is there.'],
  },
};
