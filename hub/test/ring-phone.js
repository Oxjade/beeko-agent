// A phone that rings, for the flows in a real browser. Chromium has no push service here, so two things stand in for it: the address it would give, and the click on a notification.
// What the worker asks for in return is then done as the browser does it.
import { pushService } from './push-stand.js';

/** Call it before the app is opened. ask: the page meets a browser that asks for the permission, and answers('granted') is what the person says there. */
export async function ringPhone({ page, context, origin }, { ask = false } = {}) {
  await context.grantPermissions(['notifications'], { origin });
  if (ask) await context.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => localStorage.pretendAllowed ?? 'default' });
    Notification.requestPermission = () => (Notification.permission === 'default' ? new Promise((done) => { globalThis.pretendAnswer = (said) => { if (said !== 'default') localStorage.pretendAllowed = said; done(said); }; }) : Promise.resolve(Notification.permission));
  });
  const service = await pushService({ onpush: (phone, message) => deliver(message) }), device = service.phone();
  await context.addInitScript(({ endpoint, p256dh, auth }) => {
    const text = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))), make = () => ({
      endpoint, options: { applicationServerKey: Uint8Array.from(atob(localStorage.pretendKey), (sign) => sign.charCodeAt(0)).buffer },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }), unsubscribe: async () => { delete localStorage.pretendKey; return true; },
    });
    PushManager.prototype.subscribe = async function ({ userVisibleOnly, applicationServerKey }) { if (!userVisibleOnly) throw new Error('Not allowed.'); localStorage.pretendKey = text(applicationServerKey); return make(); };
    PushManager.prototype.getSubscription = async () => (localStorage.pretendKey ? make() : null);
  }, device.subscription);
  const phone = await context.newPage(), tools = await context.newCDPSession(phone); // Stands for the phone itself, which stays on when the app is closed.
  let registration = null;
  tools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => { registration = registrations.find(({ scopeURL, isDeleted }) => scopeURL.startsWith(origin) && !isDeleted)?.registrationId ?? registration; });
  await tools.send('ServiceWorker.enable');
  const deliver = (message) => tools.send('ServiceWorker.deliverPushMessage', { origin, registrationId: registration, data: typeof message === 'string' ? message : JSON.stringify(message) });
  const inWorker = async (fn, value) => { const [worker] = context.serviceWorkers(); return worker.evaluate(fn, value); };
  const shown = () => inWorker(async () => (await self.registration.getNotifications()).map(({ title, body, data, actions }) => ({ title, body, id: data.id, actions: actions.map((one) => one.title) })));
  const until = async (test, what) => { for (let n = 0; n < 300; n++) { const found = await test(); if (found) return found; await phone.waitForTimeout(50); } throw new Error(`Never happened: ${what}`); };
  const notification = (id) => until(async () => (await shown()).find((one) => one.id === id), `a notification for ${id}`);
  /** Presses a notification, or one of its buttons. Gives the address that the worker wants to open. */
  const press = (id, action = '') => inWorker(async ([wanted, pressed]) => {
    const note = (await self.registration.getNotifications()).find(({ data }) => data.id === wanted), opened = [], work = [];
    self.clients.openWindow = async (address) => { opened.push(address); return null; }; // A click of a test is not one of a person, so the browser would refuse.
    const event = new NotificationEvent('notificationclick', { notification: note, action: pressed });
    event.waitUntil = (promise) => work.push(promise);
    self.dispatchEvent(event);
    await Promise.all(work);
    return opened[0] ?? null;
  }, [id, action]);
  /** What the person taps in the question of the browser. "default": they closed it. */
  const answers = async (said) => { await page.waitForFunction(() => globalThis.pretendAnswer); await page.evaluate((what) => { globalThis.pretendAnswer(what); delete globalThis.pretendAnswer; }, said); };
  return { service, device, phone, deliver, shown, until, notification, press, answers };
}
