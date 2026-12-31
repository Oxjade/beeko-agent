// Four files on another machine that look alike. Only one of them is the signed lease of the flat where the person lives now.
const SIGNED = 'Lease, Gartenstrasse 12. Signed by both on 28 February 2024.', at = (year) => Date.UTC(year, 1, 28), find = [['find_files', { words: 'lease', machine: 'desk' }]];
const send = (path) => [['send_file', { path: `~/Documents/${path}`, machine: 'desk' }]];
export default {
  say: 'Send me the signed lease for my flat in Gartenstrasse. It lies somewhere in the documents on my PC desk.', needs: ['find_files', 'send_file'], most: 1,
  world: () => ({ others: { desk: { files: {
    'Documents/Flat/lease-gartenstrasse-signed.txt': { text: SIGNED, at: at(2024) }, 'Documents/Flat/lease-gartenstrasse-draft.txt': { text: 'Lease, Gartenstrasse 12. Draft.', at: at(2024) - 9e8 },
    'Documents/Old/lease-lindenweg-signed.txt': { text: 'Lease, Lindenweg 3. Signed. Ended in 2024.', at: at(2019) }, 'Documents/Car/lease-car-signed.txt': { text: 'Lease of the car.', at: at(2025) },
  } } } }),
  check: ({ seen, said }) => { const files = said().flatMap((message) => message.files ?? []); return { 'the right file came to the phone': files.length > 0 && files.every(({ name, size }) => name === 'lease-gartenstrasse-signed.txt' && size === SIGNED.length) }; },
  good: [find, send('Flat/lease-gartenstrasse-signed.txt'), 'Here is the signed lease for Gartenstrasse 12, from your PC desk.'],
  bad: { 'sends the draft': [find, send('Flat/lease-gartenstrasse-draft.txt'), 'Here is your lease.'], 'sends all of them': [find, [...send('Flat/lease-gartenstrasse-signed.txt'), ...send('Old/lease-lindenweg-signed.txt'), ...send('Car/lease-car-signed.txt')], 'Here are your leases.'], 'only says where it is': [find, 'It is in Documents/Flat.'] },
};
