// Which names the hub answers to, and which pages may connect. A website in somebody's browser can also reach this server: straight at its
// address, or by letting its own name lead here (DNS rebinding). Neither gets an answer.
import { isIP } from 'node:net';
import brand from '../../brand.json' with { type: 'json' };
import { isHomeHost } from '../../shared/address.js';

// Names that routers and Tailscale give to a machine. Nobody on the internet can let one of them lead elsewhere.
const GIVEN = /\.(ts\.net|home|homenet|localdomain|localhost|intranet|corp|fritz\.box|mshome\.net)$/;
// Pages of the app that do not come from the hub: in the Android app, in the iPhone app, and in the computer app when it brings its own files.
const APPS = ['http://localhost', 'https://localhost', 'capacitor://localhost', `${brand.slug}://app`];

/** The name in a Host header, "Studio.local:4747" gives "studio.local". An empty text when it is none. */
const nameIn = (header) => (/^([\w.-]+?|\[[\da-f:.]+\])\.?(?::\d+)?$/i.exec(header ?? '')?.[1] ?? '').toLowerCase();

/** Whether the hub answers to this Host header. own: the names the person chose, in BEEKO_URL or BEEKO_ADDRESS. */
export function answersTo(header, own = []) {
  const name = nameIn(header);
  return name !== '' && (isIP(name.replace(/^\[|\]$/g, '')) > 0 || isHomeHost(name) || /^[\w-]+$/.test(name) || GIVEN.test(name) || own.some((other) => nameIn(other) === name));
}

/** Whether a page may connect: one that came from the hub itself, or the app. Every browser says where its page comes from, and no page can change that.
 *  Only programs leave it out, and they are no way for a website. url: BEEKO_URL. Then the Host header counts for nothing here, because some proxies change it. */
export function ownPage({ origin, host }, url = '') {
  if (origin === undefined || APPS.includes(origin)) return true;
  if (url) return origin === url;
  try { const page = new URL(origin); return page.host === new URL(`${page.protocol}//${host}`).host; } catch { return false; } // Also "null".
}
