// Beeko's own number: what it needs and costs, how it is set up, and what happens with calls to it.
import { fullAddress } from '../../../shared/address.js';
import { MAX } from '../../../shared/protocol.js';
import { loader } from '../../../look/signs.js';
import { el } from '../dom.js';
import { button, field, group, inClockOf, pending, row, toggle } from '../parts.js';
import { picks } from './choose.js';
import { actions, changing, leaf, tellError, tries, under, unreachable } from './leaf.js';
import { living, oneOpen } from './living.js';
import { callVoice } from './parts/call-voice.js';
import { shown, todaySays, voiceSays } from './parts/people.js';

/** What the person should know before they begin: [sign, title, sentence]. */
export const needsOf = (server) => [
  ['person', 'A paid account at Twilio', 'You make it there and pay Twilio yourself. Beeko gets nothing of it.'],
  ['phone', 'A number', 'You choose it there. One in the United States costs about USD 1.15 a month, and each text and minute costs a little more.'],
  ['book', 'For texts inside the United States, a registration', 'The carriers block texts from a number that is not registered. Without a tax number that costs USD 4 and then USD 15 once, and USD 2 a month.'],
  ['info', 'For a German number, an ID with a German address', 'Private persons get no mobile number there.'],
  ['link', 'For calls, an address with HTTPS', 'Twilio has to reach it from the internet. Texts work without it.'],
  ['server', 'For calls, a server with 2 GB of memory', `During a call Beeko uses up to 700 MB on ${server}.`],
];
const CONSOLE = 'console.twilio.com';
const FIELDS = [[/\baddress\b|https:/i, 'address'], [/your own number|confirmed/i, 'own'], [/name that people/i, 'owner'], [/key|token|not active|no number yet|account/i, 'secret']];
/** Which field an error of the server is about. has: the names of the fields that are there. Pure. */
export const fieldFor = (error, has) => FIELDS.find(([fits, name]) => fits.test(error) && has.includes(name))?.[1] ?? has[0];
/** Calls to this number go somewhere else so far: { number, to }, or null. Pure. */
export function leadsAway(error) {
  const [, number, to] = /^Calls to (.+?) lead to (.+?) now\./.exec(error) ?? [];
  return number ? { number, to } : null;
}
/** What the row of the address says. Pure. */
export const wayOf = ({ address, way }) => (!address ? 'Not set. Until then your own phone app opens.' : way === 'here' ? 'It leads here' : `${address.replace(/^https:\/\//, '').split(/[/:]/)[0]} could not be tried from here. The first call will show whether it works.`);
/** What happens when somebody calls the number. Pure. */
export const comesIn = ({ incoming, own }) => (incoming === 'message' ? 'Beeko answers, and what they say comes into the chat.' : incoming === 'forward' && own ? 'It rings on your own phone.' : 'Nobody answers.');

const ASKS = [['chat', 'Text Dan that I am ten minutes late'], ['phone', 'Call Trattoria Sole and book a table for four on Friday at 7:30']];

export function number(app) {
  const { hub } = app, area = changing(), among = oneOpen(), offs = [], secrets = new Set(), line = () => hub.state.last.line?.line;
  const place = leaf(app, "Beeko's own number", { load: () => hub.tell({ type: 'getLine' }) }, area.el);
  let view = null;
  /** Nobody who finds the phone later reads a key here. */
  const forget = () => { for (const one of secrets) one.value = ''; };
  place.closing = place.gone = forget;

  const plain = { autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off' }, server = app.called();
  const make = {
    account: () => field({ label: 'Account SID', placeholder: 'AC', hint: `It stands on the first page of ${CONSOLE}, together with the key.`, ...plain, autocapitalize: 'characters', maxlength: '64' }),
    secret: (kept) => { const one = field({ label: 'Key (auth token)', type: 'password', hint: kept ? 'Leave it empty to keep the one you have.' : `It stays on ${server}. The AI service never gets it.`, ...plain, maxlength: '128' }); secrets.add(one); return one; },
    owner: () => field({ label: 'The name people hear', value: line()?.owner || hub.state.settings?.names?.person || '', hint: 'Beeko says at the start of each call for whom it calls.', autocomplete: 'name', maxlength: String(MAX.name) }),
    own: () => field({ label: 'Your own number', type: 'tel', value: shown(line()?.own), hint: 'So that you can take over a call, and people can call you back.', autocomplete: 'tel', maxlength: '32' }),
    address: () => field({ label: 'Address for calls', type: 'url', value: line()?.address ?? '', placeholder: 'https://atlas.example.ts.net:8443', hint: `Only calls need it. It leads to port 4748 on ${server}, and only for /calls/.`, ...plain, maxlength: String(MAX.address) }),
  };

  /** Sends what stands in these fields, and says at the right one what went wrong. Resolves true when the server has saved it. */
  async function save(go, fields, more = {}) {
    if (go.classList.contains('waiting')) return false;
    const names = Object.keys(fields), said = (name, error) => { fields[name].error(error); fields[name].input.focus(); return false; };
    for (const one of Object.values(fields)) one.error();
    if (fields.address?.value.trim()) fields.address.value = fullAddress(fields.address.value);
    const values = Object.fromEntries(names.map((name) => [name, fields[name].value.trim()]).filter(([, value]) => value));
    go.wait(loader('bee', { label: 'Checking', size: 44 }));
    const { ok, error } = await hub.change({ type: 'setLine', id: undefined, ...values, ...more }, 'line', 'line');
    go.wait(null);
    if (ok) { app.device.buzz('done'); return true; }
    const away = leadsAway(error);
    if (away) return (await app.sure({ title: `Redirect calls to ${away.number} here?`, text: `They go to ${away.to} now. That stops, and it stays so until you change it at Twilio.`, yes: 'Redirect calls', no: 'Cancel' })) ? save(go, fields, { ...more, replace: true }) : false;
    return said(fieldFor(error, names), error);
  }

  // ---- Before there is one ----
  function fresh() {
    const fields = { account: make.account(), secret: make.secret(), owner: make.owner(), own: make.own(), address: make.address() };
    const MISSING = { account: 'Enter the account SID. It begins with AC.', secret: 'Enter the key.', owner: 'Write the name that people should hear.' };
    const go = button('Check and connect', next);
    for (const one of Object.values(fields)) one.input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); next(); } });
    async function next() {
      const empty = Object.keys(MISSING).find((name) => !fields[name].value.trim());
      if (empty) { fields[empty].error(MISSING[empty]); return void fields[empty].input.focus(); }
      if (!(await save(go, fields))) return;
      forget(); app.orb.happy(); app.announce('Connected.'); place.scroll.scrollTop = 0;
    }
    return { el: el('div.stack', {},
      el('p.soft', {}, 'Needs an account at Twilio, a monthly fee for the number, an HTTPS address and a server with 2 GB. You pay Twilio yourself.'),
      group({ title: 'What it needs and costs', note: 'The prices come from the service itself, and they change. Each card shows what a text or a call can cost.' }, ...needsOf(server).map(([icon, title, text]) => row({ icon, title, text }))),
      el('section.group', {}, el('h2', {}, 'Connect your number'), el('div.stack.fields', {}, ...Object.values(fields), go))), fit() {} };
  }

  // ---- One that is there ----
  /** A row that opens with one field and its button. */
  function opens(name, icon, title) {
    const whole = row({ icon, title, text: ' ', onclick: () => {}, more: true });
    const it = living(whole, { among, inside(self) {
      const one = make[name](true), go = button('Check and save', run, 'small white');
      async function run() { if (await save(go, { [name]: one })) { forget(); self.shut(); app.toast('Saved.'); } }
      one.input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); run(); } });
      return { el: el('div.inside', {}, one, actions(go)), focus: one.input };
    } });
    offs.push(it.end);
    return Object.assign(it, { say(head, text) { whole.querySelector('b').textContent = head; whole.querySelector('small').textContent = text; } });
  }
  const set = async (more) => tellError(app, await hub.change({ type: 'setLine', id: undefined, ...more }, 'line', 'line'));
  function flips(icon, title, label, onchange) {
    const end = toggle({ label, onchange }), whole = row({ icon, title, text: ' ', end }), it = living(whole);
    offs.push(it.end);
    return Object.assign(it, { say(on, text) { end.on = on; whole.querySelector('small').textContent = text; } });
  }
  function there() {
    const first = row({ icon: 'phone', title: ' ', text: ' ' }), trial = under(first), slow = el('p.warning', {}), stuck = el('p.warning', { role: 'status' }), head = living(first);
    trial.classList.add('needs');
    const today = group({ note: ' ' }, head.el), which = el('div.stack.fields'), name = opens('owner', 'person'), own = opens('own', 'phone'), key = opens('secret', 'key'), address = opens('address', 'link');
    key.say('Key', `Saved on ${server}`);
    const machine = flips('chat', 'Leave a message on answering machines', 'Leave a message on answering machines', (voicemail) => set({ voicemail }));
    const takes = flips('mail', 'Take messages when somebody calls', 'Take messages when somebody calls', (on) => set({ incoming: on ? 'message' : line().own ? 'forward' : 'off' }));
    const price = row({ icon: 'info', title: 'The most for one text or call', text: ' ', onclick: () => {}, more: true });
    const cost = living(price, { among, inside(self) {
      const one = field({ label: 'In USD', inputmode: 'decimal', value: String(line().cost), autocomplete: 'off', maxlength: '6', onenter: run }), go = button('Save', run, 'small white');
      async function run() {
        const amount = Number(one.value.replace(',', '.'));
        if (!(amount >= 0.01 && amount <= 50)) return void one.error('Choose from 0.01 to 50.');
        if (await set({ cost: amount })) self.shut();
      }
      return { el: el('div.inside', {}, one, el('p.soft', {}, 'What could cost more, you do from your own phone.'), actions(go)), focus: one.input };
    } });
    const sound = callVoice(app);
    offs.push(head.end, cost.end, sound.end);
    let numbers = '';
    return {
      el: el('div.stack', {}, stuck, which, today, el('div.stack.tight', {}, group({ title: 'You' }, name.el, own.el, key.el), sound.panel), slow,
        group({ title: 'Calls' }, address.el, sound.row, machine.el, takes.el),
        group({ title: 'Costs', note: 'The prices come from the service itself.' }, cost.el),
        el('section.group', {}, el('h2', {}, 'Things to ask'), tries(app, ASKS)), actions(button('Disconnect', remove, 'small'))),
      fit(now) {
        first.querySelector('b').textContent = now.number ? shown(now.number) : 'Connected to Twilio'; first.querySelector('small').textContent = now.number ? 'At Twilio' : 'No number is chosen yet';
        trial.textContent = now.trial ? 'This is a trial account. It only reaches numbers that you have confirmed at Twilio.' : ''; trial.hidden = !now.trial;
        today.querySelector('.note').textContent = `${todaySays(now.today)}.`;
        const has = now.number ? '' : JSON.stringify(now.numbers ?? []);
        if (has !== numbers) { numbers = has; which.replaceChildren(...(has ? [el('p.warning', {}, 'Your account has several numbers. Choose which one Beeko uses.'), picks({ label: 'Which number?', options: now.numbers.map((one) => [one.number, shown(one.number)]), onchange: (wanted) => set({ number: wanted }) })] : [])); }
        which.hidden = !has;
        name.say(now.owner ?? '', 'The name people hear');
        own.say(now.own ? shown(now.own) : 'Your own number', now.own ? 'Your own number' : 'Not set. You need it to take over a call.');
        address.say(now.address ? now.address.replace(/^https:\/\//, '') : 'Address for calls', wayOf(now));
        machine.say(Boolean(now.voicemail), now.own ? 'Beeko says your name and your number.' : 'It needs your own number first.');
        takes.say(now.incoming === 'message', now.address ? comesIn(now) : 'It needs the address for calls first.');
        price.querySelector('small').textContent = `USD ${now.cost}`;
        const { callVoice: file } = now, says = file && now.voice === 'none' ? '' : voiceSays(now); // The panel says it, with the button that helps.
        stuck.textContent = inClockOf(now.trouble ?? ''); stuck.hidden = !now.trouble;
        slow.textContent = says; slow.hidden = !says; sound.show(now.address ? file : undefined);
        for (const it of [machine, takes]) { const off = !(it === machine ? now.own : now.address); it.el.classList.toggle('off', off); it.el.querySelector('input').disabled = off; }
      },
    };
  }
  async function remove() {
    if (!(await app.sure({ title: 'Disconnect this number?', text: `Beeko can no longer send texts or call by itself. The key is deleted from ${app.called({ whole: true })}. The number stays yours at Twilio, and it goes on costing there.`, yes: 'Disconnect' }))) return;
    if (await set({ remove: true })) app.toast('Disconnected.');
  }

  const views = { fresh, there };
  place.keep(
    hub.follow(({ last, link }) => last.line?.line ?? link, () => {
      const now = line();
      if (!now) return area.show(hub.state.link === 'offline' ? 'away' : 'pending', () => (hub.state.link === 'offline' ? unreachable(app, 'your number') : pending(3)));
      const kind = now.account ? 'there' : 'fresh';
      if (area.name !== kind) { area.show(kind, () => (view = views[kind]()).el); }
      return view.fit(now);
    }),
    () => { for (const off of offs) off(); },
  );
  return place;
}
