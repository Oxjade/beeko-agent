// One true example for each message of the first screen.
export const examples = [
  { type: 'now', at: 9, facts: ['61 GB free', '6 containers'], problems: [], sites: [{ id: 's1', name: 'shop.example', address: 'https://shop.example/', up: null }] },
  { type: 'now', at: 9, facts: [], sites: [{ id: 's1', name: 'shop.example', address: 'https://shop.example/', up: false, since: 1, why: 'It answers with error 502', ends: 99 }, { id: 's2', name: 'blog.example', address: 'https://blog.example/', up: true, since: 1, ms: 210 }], problems: [
    { id: 'site:s1', bad: true, site: 's1', title: 'shop.example is down', note: 'It answers with error 502.' }, { id: 'service:backup.service', bad: true, title: 'backup stopped working', note: 'backup.service has failed since 02:10.', fix: 'Restart it' },
    { id: 'restart', bad: false, title: 'The server wants a restart', how: 'sudo reboot' }, { id: 'disk:/', bad: false, title: 'The disk is filling up', looks: true }] },
  { type: 'fixed', id: 'service:backup.service', ok: true, text: 'backup is fine again.' },
  { type: 'big', id: 'disk:/', list: [{ path: '/srv/backup', size: 52e9 }] }, { type: 'big', id: 'disk:/', error: 'It took too long.', list: [] },
];
