// One true example for each message from the server about the other machines and the services in the home. The tests hold them against the shapes, and pages can be tried with them.
const AT = new Date(2026, 4, 5, 14, 32).getTime();
export const examples = [
  { type: 'machines', machines: [
    { id: 'm0', name: 'atlas', os: 'Debian 12', here: true, seen: AT, may: 'change', use: true, version: '0.1.0', speed: false },
    { id: 'm1', name: 'pi', os: 'Raspberry Pi OS', here: true, seen: AT, may: 'look', use: true, signed: true, services: true, speed: true, screen: false, version: '0.1.0', look: ['/srv', '/var/log'], knows: true, browser: true },
    { id: 'm2', name: 'studio-pc', os: 'Ubuntu 24.04', here: false, seen: AT, may: 'change', use: true, signed: true, screen: true, version: '0.1.0', problem: 'Off or without a line since 14:32.' },
    { id: 'm3', name: 'nas', os: 'Debian 13', here: false, seen: 0, may: 'change', use: false, signed: false, problem: 'nas did not accept the key of Beeko.' },
  ] },
  { type: 'machines', machines: [] }, { type: 'machines', machines: [{ id: 'm1', name: 'pi', os: 'linux', here: true, seen: AT, may: 'look', use: true, signed: true, look: [], knows: false, browser: false, no: 'browser' }] },
  { type: 'joinMachine', command: "sudo sh server/install.sh --join 'https://atlas.example/#join=abcd-1234_x'", until: AT + 600_000 },
  { type: 'joinMachine', command: `mkdir -p ~/.ssh && echo 'ssh-ed25519 ${'A'.repeat(68)} beeko' >> ~/.ssh/authorized_keys`, until: AT + 600_000, fingerprint: 'SHA256:abc' },
  { type: 'screenUse', on: true, app: 'GIMP', machine: 'studio-pc' }, { type: 'screenUse', on: false },
  { type: 'screenView', n: 1, width: 720, height: 450, data: '/9j/4AAQ', says: 'Press "Save"', at: [0.1, 0.2, 0.3, 0.1], did: true }, { type: 'screenView', none: 'This desktop gives no picture of a window.', says: 'Press "Save"' },
  { type: 'connections', connections: [
    { id: 'h1', kind: 'home', name: 'Proxmox', text: 'proxmox.home:8006', may: 'send', tools: [{ name: 'certificate', title: 'Certificate', text: '9A:41', was: '00:11', state: 'changed', reads: true, on: true }] },
    { id: 'h2', kind: 'home', name: 'Pi-hole', text: 'pi.hole', may: 'send', problem: 'pi.hole did not accept this token.' }, { id: 'h3', kind: 'home', name: 'nas.home:8080', text: 'nas.home:8080', may: 'send' }, { id: 'h4', kind: 'home', name: 'AdGuard Home', text: 'dns.home', through: 'pi', may: 'send' },
  ], tested: [] },
];
