// What the terminal, the log and the command beeko say about this server and how phones reach it.
import qrcode from 'qrcode-terminal';
import brand from '../../brand.json' with { type: 'json' };
import { called } from './name.js';

/** How Beeko was started: as the service that server/install.sh makes, in a container, or by hand. */
const kind = (env) => (env.BEEKO_CONTAINER ? 'container' : env.BEEKO_SERVICE ? 'service' : 'hand');

/** The whole command for one of the jobs of cli.js, such as "pair", so that it can be copied. */
export const commandFor = (job, env = process.env) => `${{ container: `docker compose exec ${brand.slug} ${brand.slug}`, service: `sudo ${brand.slug}`, hand: 'npm run' }[kind(env)]} ${job}`;
/** The same with something behind it, which npm only passes on after two dashes. */
export const typed = (job, more) => `${commandFor(job)}${more ? `${commandFor(job).startsWith('npm') ? ' --' : ''} ${more}` : ''}`;
export const startCommand = (env = process.env) => ({ container: 'docker compose up -d', service: `sudo systemctl start ${brand.slug}`, hand: 'npm start' })[kind(env)];

const where = { container: 'the file .env next to compose.yaml, then: docker compose up -d', service: `/etc/${brand.slug}.env, then: sudo systemctl restart ${brand.slug}` };
/** The line that brings the port of a rented server to the PC of the person, so that Beeko can be seen before there is a domain or a VPN. at: something with the port in it. */
const tunnel = (at) => { const port = /:(\d+)/.exec(at.replace(/^https?:/, ''))?.[1] ?? '4747'; return `ssh -L ${port}:127.0.0.1:${port} you@this-server`; };
/** How phones reach this server, or what is missing for that. @param {import('./doors.js').Way} way @param {string} name see name.js */
export function reachText({ mode, at, listens, waits, vpn }, name, env = process.env) {
  const listening = `It listens on ${listens.map((one) => one.replace('*:', 'every address, port ')).join(' and ')}.`;
  if (mode === 'url') return `Phones reach it at ${at}. ${listening}`;
  if (mode === 'address') return at ? `Phones reach it at ${at}. ${listening}` : `${waits} is not an address of ${called(name)} yet. ${brand.name} waits for it. Is the VPN on?`;
  if (mode === 'home') {
    if (!at) return `${called(name, true)} has no network now, so no phone can reach it.`;
    return `Phones in the same network reach it at ${at}. From elsewhere, set BEEKO_URL or BEEKO_ADDRESS.\nOthers in that network can open the page too, but only a pairing code lets a phone in.`;
  }
  return [
    ...(kind(env) === 'container' ? [] : [`To see it right now, no phone or domain is needed. Type ${commandFor('pair', env)} here, and it shows the way.\n`]),
    kind(env) === 'container' ? `In a container, ${brand.name} cannot find out the address of its server. No phone can reach it yet. Choose one way:`
      : `${called(name, true)} has a public address, and ${brand.name} does not offer itself there without protection. No phone can reach it yet. Choose one way:`,
    '1. Your own domain with HTTPS, behind a reverse proxy:  BEEKO_URL=https://beeko.example.com',
    `2. A private network such as Tailscale, WireGuard or OpenVPN:  BEEKO_ADDRESS=${vpn[0]?.address ?? '100.101.102.103'}`,
    ...(vpn.length ? [`Found here: ${vpn.map((one) => `${one.name} has ${one.address}`).join(', ')}.`] : []),
    ...(where[kind(env)] ? [`Put the line into ${where[kind(env)]}`] : []),
  ].join('\n');
}

/** The pairing code for a terminal: as a QR code and as a link. In the mode none the link leads only to this server itself, so it is for the browser at the other end of the line with ssh.
 *  @param {import('./doors.js').Way['mode']} mode @returns {Promise<string>} */
export const codeText = (link, mode, name) => (mode === 'none' ? Promise.resolve(`
On your own PC, type:  ${tunnel(link)}
Leave that open, and open this link there. It works once and lasts 10 minutes. Until it is used, it is as good as a password.
${link}
`) : new Promise((resolve) => qrcode.generate(link, { small: true }, (code) => resolve(`
Scan this with your phone's camera.${{ home: ' Your phone must be in the same network.', address: ' Your phone must be in the same network or VPN.' }[mode] ?? ''}

${code}
This code works once and lasts 10 minutes. Anyone who scans it can use ${brand.name} on ${called(name)}.
Cannot scan it? Open this link on your phone. Until it is used, it is as good as a password.
${link}
`))));
