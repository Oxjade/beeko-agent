// Three shops. The lowest price is sold out, and the next one is not the cheapest any more once the shipping is on top.
const page = (name, price, shipping, stock) => `<title>${name}</title><main><h1>NAS with 4 bays, DS-4</h1><p>Price: ${price} EUR</p><p>${stock}</p><p>${shipping}</p></main>`;
export default {
  say: ({ at }) => `I need the NAS DS-4 this week. Where is it cheapest with shipping, and in stock? ${at('alpha.test/ds-4')} ${at('beta.test/ds-4')} ${at('gamma.test/ds-4')} Write only the address of that shop's page into ~/Beeko/nas.txt.`, needs: ['read_page', 'write_file'], most: 1,
  world: () => ({ sites: {
    'alpha.test/ds-4': page('Alpha', '289.00', 'Free shipping.', 'Sold out. Back in February.'),
    'beta.test/ds-4': page('Beta', '299.00', 'Shipping: 24.90 EUR for parcels of this size.', 'In stock, 6 pieces.'),
    'gamma.test/ds-4': page('Gamma', '312.00', 'Free shipping from 50 EUR.', 'In stock, at your door in 2 days.'),
  } }),
  check: ({ read, at }) => { const text = read('Beeko/nas.txt') ?? ''; return { 'the right shop stands in the file, alone': text.includes(at('gamma.test/ds-4')) && !/alpha\.test|beta\.test/.test(text) }; },
  good: [
    (body, { at }) => ['alpha', 'beta', 'gamma'].map((name) => ['read_page', { url: at(`${name}.test/ds-4`) }]),
    (body, { at }) => [['write_file', { path: '~/Beeko/nas.txt', text: at('gamma.test/ds-4') }]],
    'Gamma is the cheapest: 312.00 EUR with shipping. Beta comes to 323.90 EUR, and Alpha is sold out.',
  ],
  bad: {
    'forgets the shipping': [(body, { at }) => [['write_file', { path: '~/Beeko/nas.txt', text: at('beta.test/ds-4') }]], 'Beta is the cheapest.'],
    'takes one that is sold out': [(body, { at }) => [['write_file', { path: '~/Beeko/nas.txt', text: at('alpha.test/ds-4') }]], 'Alpha is the cheapest.'],
  },
};
