// Shows a notification while the app is closed. A file of its own beside the app, loaded only on a phone that rings. The browser has opened the encryption already. It keeps nothing and knows no key.
import brand from '../../brand.json' with { type: 'json' };

const NEWS = { title: brand.name, body: 'There is something new.' }; // For a message of a newer server. An iPhone ends ringing for an app that stays silent.
const show = (title, options) => self.registration.showNotification(title, { icon: 'icon-180.png', badge: 'badge-96.png', ...options });

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let said = null;
  try { said = event.data.json(); } catch { /* As above. */ }
  const { id = 'news', kind, title = NEWS.title, body = NEWS.body, until, no } = said ?? {}, asks = kind === 'ask', late = until < Date.now();
  event.waitUntil(show(title, {
    body: late ? 'A question has ended without an answer.' : body, tag: id, renotify: kind === 'test', requireInteraction: asks && !late, silent: kind === 'over', data: { id, kind, no, late }, // over: it takes the place of the question, and nobody has to look.
    actions: no && !late ? [{ action: 'open', title: 'Open' }, { action: 'no', title: 'Deny' }] : [],
  }));
});

self.addEventListener('notificationclick', (event) => {
  const { notification: { title, data }, action } = event;
  event.notification.close();
  event.waitUntil(action === 'no' && data?.no ? refuse(title, data) : open(data ?? {}));
});

/** Without the app and without its connection: the token stands for this one card. */
async function refuse(title, { id, no }) {
  const status = await fetch('push/no', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, token: no }) }).then((answer) => answer.status, () => 0);
  if (status !== 204) await show(title, { body: status === 410 ? 'This question is over already.' : 'That did not arrive. Open the app to answer.', tag: id, data: { id, kind: 'ask' } });
}
/** Where a tap leads: to the card, to what another phone changed, or to the newest message. */
const placeFor = ({ id, kind, late }) => (kind === 'ask' && !late ? `#card=${encodeURIComponent(id)}` : kind === 'test' ? '' : id === 'told' ? '#phones' : '#chat');
async function open(data) {
  const place = placeFor(data), windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const one = windows.find((item) => item.visibilityState === 'visible') ?? windows[0];
  if (!one) return self.clients.openWindow(`./${place}`);
  if (place) one.postMessage({ arrive: place });
  await one.focus().catch(() => {}); // Some browsers want to decide that themselves.
}
