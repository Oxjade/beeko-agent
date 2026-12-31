// What is said on the phone that talks. Beeko only does things here that need no yes.
export const history = [
  { who: 'beeko', text: 'Good morning. Nothing needs you yet.' },
  { who: 'you', text: 'Did the backup run?' },
  { who: 'beeko', text: 'Yes, at 02:10, without errors.' },
  { who: 'you', text: 'How much disk space is left?' },
  { who: 'beeko', text: '61 GB on atlas.' },
  { who: 'you', text: 'Remind me at four to renew the domain.' },
  { who: 'beeko', text: 'Done. I will remind you at four.' },
];
export const script = [
  { who: 'you', text: 'How is the server doing?', seconds: 1.4 },
  { who: 'beeko', text: 'One certificate expires in nine days. Everything else is fine.', seconds: 3.4 },
  { who: 'you', text: 'Which one? And send me the full list.', seconds: 2.2, smile: 0.9 },
  { who: 'beeko', text: 'On it.', seconds: 0.62 },
  { working: 2.6 },
  { say: 'files.example.org. Here is the list of all three.' },
  { file: { name: 'certificates.txt', note: '1 KB' } },
];
