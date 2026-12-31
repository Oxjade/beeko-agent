// One example of each message that the server sends about helpers and skills.
export const examples = [
  { type: 'skill', name: 'home-backup', description: 'Copies the photos to the backup disk and looks whether they are there.', text: '1. Copy ~/photos to /mnt/backup.\n2. Look with find_files whether they are there.', mine: true },
  { type: 'skill', name: 'from-the-old-one', description: 'Greets.', text: 'Say hello.', mine: true, foreign: true, off: 'It is made for another system.' },
  { type: 'skill', name: 'gone', gone: true },
];
