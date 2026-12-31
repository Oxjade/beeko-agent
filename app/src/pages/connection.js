// One connection: how it is made, what Beeko may do with it, and how it ends.
import { fullAddress, isHomeHost } from '../../../shared/address.js';
import { MAX } from '../../../shared/protocol.js';
import { loader } from '../../../look/signs.js';
import { short } from '../called.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { button, empty, field, group, pending, row } from '../parts.js';
import { picks } from './choose.js';
import { actions, changing, copy, goTo, leaf, tellError, tries, unreachable } from './leaf.js';
import { reveal } from './room.js';
import { isProgram, kindOf, named, RIGHTS, stateOf } from './parts/connect.js';
import { atHome } from './parts/machines.js';
import { away, known, tools } from './service.js';

// ---- What an address needs ----

const GOOGLE = /^(gmail|googlemail)\.com$/, APPLE = /^(icloud|me|mac)\.com$/, FASTMAIL = /^fastmail\.(com|fm)$/, MICROSOFT = /^(outlook|hotmail|live|msn)\.[a-z.]+$|(^|\.)(office365|office|outlook)\.com$/;
const PAGES = {
  Google: ['Google wants an app password. Turn on 2-step verification, then make one at ', 'myaccount.google.com/apppasswords', '.'],
  Apple: ['Apple wants an app password. Make one at ', 'account.apple.com', ', under Sign-In and Security.'],
  Fastmail: ['Fastmail wants an app password. Make one at ', 'app.fastmail.com/settings/security/apps', '.'],
};
const GUESSED = {
  mail: 'Beeko could not find the servers of this address, so these names are a guess. Your mail provider tells you the right ones, and whether it wants an app password.',
  calendar: 'Beeko could not find the server of this address, so this one is a guess. Your provider tells you the right one, and whether it wants an app password.',
};
const NEXTCLOUD = 'If your Nextcloud asks for a second step when you sign in, it wants an app password. You make it there in the settings, under Security.';
const domainOf = (address) => address.trim().toLowerCase().split('@')[1] ?? '';
const whole = (address) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(address.trim());
/**
 * What the page asks for next. Pure.
 * way: 'known' a password is enough · 'own' the server has to look first where the mailbox is, and what stands here is a guess · 'closed' it cannot be connected, and why says so · 'open' the address is not whole yet
 */
export function mailNeeds(address) {
  const domain = domainOf(address);
  if (GOOGLE.test(domain)) return { way: 'known', name: 'Google' };
  if (APPLE.test(domain)) return { way: 'known', name: 'Apple' };
  if (FASTMAIL.test(domain)) return { way: 'known', name: 'Fastmail' };
  if (MICROSOFT.test(domain)) return { way: 'closed', why: 'Microsoft accepts no password here. Beeko cannot connect this mailbox yet.' };
  return whole(address) ? { way: 'own', imap: `imap.${domain}`, smtp: `smtp.${domain}` } : { way: 'open' };
}
/** The same for a calendar. The person types a mail address or the address of the server. server: where it is, as far as it can be known. */
export function calendarNeeds(text) {
  const typed = text.trim(), mail = typed.includes('@') && !typed.includes('/'), domain = mail ? domainOf(typed) : typed.toLowerCase().replace(/^\w+:\/\//, '').split(/[/:]/)[0];
  if (GOOGLE.test(domain) || /(^|\.)google\.[a-z.]+$/.test(domain)) return { way: 'closed', why: 'Google accepts no password for calendars. Beeko cannot connect this calendar yet.' };
  if (MICROSOFT.test(domain)) return { way: 'closed', why: 'Microsoft accepts no password here. Beeko cannot connect this calendar yet.' };
  if (mail && APPLE.test(domain)) return { way: 'known', name: 'Apple', server: 'https://caldav.icloud.com', user: typed };
  if (mail && FASTMAIL.test(domain)) return { way: 'known', name: 'Fastmail', server: 'https://caldav.fastmail.com', user: typed };
  if (mail) return whole(typed) ? { way: 'own', server: `https://${domain}`, user: typed } : { way: 'open' };
  return domain ? { way: 'own' } : { way: 'open' };
}
/** What is needed after the server has looked. found: its answer. byHand: the person wants to enter the servers. Pure. sure: the names in it come from the provider. */
export function needsNow(guess, found, byHand = false) {
  if (guess.way !== 'own' || !found) return guess;
  const { way, says, ...rest } = found, all = { ...guess, ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value)), says, looked: true };
  return way === 'closed' ? { way: 'closed', why: says } : way === 'found' && !byHand ? { ...all, way: 'known' } : { ...all, way: 'own', says: undefined, sure: way === 'found' };
}
/** Which field the words of an error are about. fields: { name: the text in it }. A server that is named comes first, unless the words are about its password. Pure. */
export function fieldFor(error, { imap = '', smtp = '' } = {}) {
  if (/\bpassword\b|\bkey\b|\bsign in\b/i.test(error)) return 'password';
  const host = (server) => server.trim().toLowerCase().split(':')[0], says = error.toLowerCase();
  if (host(smtp) && host(smtp) !== host(imap) && says.includes(host(smtp))) return 'smtp';
  return host(imap) && says.includes(host(imap)) ? 'imap' : 'address';
}
/** The page where a service wants the person to sign in comes from that service, so only a web address is opened. Pure. */
export function signInAt(url) {
  try { const { protocol, host, hostname } = new URL(url); return protocol === 'https:' || (protocol === 'http:' && isHomeHost(hostname)) ? host : null; } catch { return null; }
}

const START = {
  mail: 'Beeko starts with reading and drafts. You can let it send later. It never deletes a mail for good.',
  calendar: 'Beeko starts with reading and changing your own appointments. You can let it invite people later.',
  files: 'Beeko asks you each time before it saves a file there. You can also let it only read.',
  read: 'Beeko starts with reading. You can let it do more later.',
};
const ASKS = {
  mail: ['What matters in my mail today?', 'Put the newsletters into the archive'],
  calendar: ['What is on this week?', 'Add dinner with Lena on Friday at 7'],
  files: ['What is new in my files?'],
};
const plain = (label, more) => field({ label, autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', maxlength: String(MAX.model), ...more });

/** @param {{ id?: string, kind?: string }} what   id: one that is there. kind: a new one */
export function connection(app, { id, kind }) {
  const { hub } = app, area = changing(), offs = [], secrets = new Set();
  const all = () => hub.state.last.connections?.connections ?? [], find = () => all().find((one) => one.id === now);
  let now = id ?? null, hope = null, view = null, fresh = false, ending = false;
  const first = find(), own = kindOf(first?.kind ?? kind), place = leaf(app, first ? titleOf(first) : own[1], {}, area.el);
  const rename = (title) => { for (const node of place.el.querySelectorAll('.top h1, .now-title')) node.textContent = title; place.el.setAttribute('aria-label', title); };
  function titleOf(one) { return RIGHTS[one.kind] ? kindOf(one.kind)[1] : one.name; }

  /** Nobody who finds the phone later reads a password here. */
  const forget = () => { for (const one of secrets) one.value = ''; };
  const secret = (label, more) => { const one = field({ label, type: 'password', autocomplete: 'off', maxlength: String(MAX.key), ...more }); secrets.add(one); return one; };
  place.closing = place.gone = forget;

  /** Sends a change and waits until the list shows it. A closed door is no answer: lock.js opens it and sends again. */
  const change = (wanted, done) => hub.want({ type: 'setConnection', id: undefined, ...wanted }, ['connections', 'signIn', 'settingsError'], (answer) => {
    if (answer.type === 'settingsError') return !answer.about || answer.about === 'connection' ? { ok: false, error: answer.error, said: true } : null;
    if (answer.type === 'signIn') return { ok: true, url: answer.url, code: answer.code, paste: answer.paste };
    return done(answer.connections);
  });
  const page = { app, now: () => now, all, find, offs, icon: own[3], secret, change, mine: (test) => mine(test), connect: (...how) => connect(...how) }; // For service.js.
  const mine = (test) => (connections) => { const one = connections.find((other) => other.id === now); return one && test(one) ? { ok: true } : null; };
  /** The way of a new one, and of one that has to be connected again. go: the button that waits. checks: what happens now, for the person. at(error): the field to blame. */
  async function connect(go, wanted, { checks, at }) {
    if (go.classList.contains('waiting')) return;
    const known = new Set(all().map((one) => one.id)), done = now ? mine((one) => !one.problem) : (list_) => { const one = list_.find((other) => !known.has(other.id)); return one ? { ok: true, id: one.id } : null; };
    go.wait(loader('bee', { label: checks, size: 44 }));
    const result = await change(now ? { id: now, ...wanted } : wanted, done);
    go.wait(null);
    if (!result.ok) { if (!result.said || !at) return void app.toast(result.error, { bad: true }); const blamed = at(result.error); blamed.error(result.error); return void blamed.input.focus(); }
    if (result.url) return signIn(result, done);
    arrived(result.id);
  }
  function arrived(id_) {
    fresh = !now; now = id_ ?? now; hope = null;
    forget(); app.orb.happy(); app.device.buzz('done'); app.announce('Connected.');
    show();
    place.scroll.scrollTop = 0;
    place.el.querySelector('.top h1').focus({ preventScroll: true }); // The button that had the focus is gone with the form.
  }

  // ---- Signing in at the service ----

  function signIn({ url, code, paste }, done) {
    const host = signInAt(url);
    if (!host) return void app.toast('This service sends you to a page that is not safe to open, so it stays closed.', { bad: true });
    hope = done;
    const words = el('p.soft', {}, `You sign in at ${host}. ${app.name} never sees your password there. ${paste ? 'At the end your browser shows a page that does not open. That is as it should be: copy its address, come back here and paste it.' : 'When you are done, come back here.'}`);
    place.scroll.scrollTop = 0;
    if (paste) return bring(url, words, done);
    area.show(`sign in ${url}`, () => el('div.stack.fields', {}, words, code && el('p.soft', {}, 'That page asks for this code:'), code && el('p.exact', {}, code), button('Open the page', () => goTo(url)), button('Not now', () => { hope = null; show(); }, 'plain')));
  }

  /** This server has no address with HTTPS, so the browser cannot come back to it. The person brings the address of the last page instead. */
  function bring(url, words, done) {
    const last = plain('Address of the page that does not open', { type: 'url', placeholder: 'http://localhost/connected?code=...', maxlength: '4000', onenter: () => finish() }), go = button('Finish', () => finish());
    const start = button('Open the page', () => { goTo(url); start.hidden = true; rest.show(true); }), rest = reveal(el('div.stack.fields', {}, last, go, button('Open the page again', () => goTo(url), 'plain')), { above: 0 }); // One thing at a time: first the page, then its address.
    offs.push(rest.end);
    async function finish() {
      last.error();
      if (!last.value.trim()) return void last.error('Paste the address here first.');
      go.wait(loader('bee', { label: 'Finishing', size: 44 }));
      const result = await change({ back: last.value.trim() }, done);
      go.wait(null);
      if (!result.ok) { last.error(result.error); return void last.input.focus(); }
      if (hope) arrived(result.id);
    }
    area.show(`sign in ${url}`, () => el('div.stack.fields', {}, words, el('div', {}, start, rest.el), button('Not now', () => { hope = null; show(); }, 'plain')));
  }

  // ---- A new one ----

  /** One field first. What else is needed opens below it, when it is clear whose address it is.
   *  look: 'mail' or 'calendar', when the server can find out where an address lives. Only what nobody finds out has to come from the person. */
  function stepByStep({ address, needs: guess, line, fields, wanted, checks, look }) {
    const words = el('p.soft', {}), byHand = look && button('Enter the server yourself', () => { hands = true; fit(true); Object.values(fields)[0].input.focus({ preventScroll: true }); }, 'plain');
    const rest = reveal(el('div.stack.fields', {}, words, ...Object.values(fields), byHand), { above: 14 }), go = button('Next', () => next());
    offs.push(rest.end);
    let shown = null, known = null, hands = false;
    const needs = (text) => needsNow(guess(text), known?.address === text.trim() ? known : null, hands), mustLook = (found) => look && found.way === 'own' && !found.looked && whole(address.value); // The address of a server says itself where it is.
    /** Asks the server where this address lives. Gives false when nothing was found out because of the line, or when the address is another one by now. */
    async function search() {
      const at = address.value.trim();
      go.wait(loader('bee', { label: `Looking for the server of ${domainOf(at)}`, size: 44 }));
      const result = await hub.want({ type: 'findServers', kind: look, address: at }, ['servers', 'settingsError'], (answer) => (answer.type === 'settingsError' ? answer.about === 'connection' && { ok: true, way: 'none' } : answer.address === at && { ...answer, ok: true }));
      go.wait(null);
      if (address.value.trim() !== at || !tellError(app, result)) return false;
      const { way, name, says, page, app: isApp, imap, smtp, user, server } = result;
      known = { address: at, way, name, says, page, app: isApp, imap, smtp, user, server };
      return true;
    }
    function fit(sure) {
      const found = needs(address.value), open_ = found.way === 'known' || (found.way === 'own' && !mustLook(found) && (sure || shown === 'own')) ? found.way : null;
      if (found.way === 'closed') address.error(found.why);
      if (byHand) byHand.hidden = !(found.way === 'known' && found.looked);
      if (open_) {
        const isApp = Boolean(found.app || PAGES[found.name]);
        words.replaceChildren(...line(found));
        for (const [name, one] of Object.entries(fields)) one.hidden = !one.when(found, name);
        fields.password.querySelector('label').textContent = isApp ? 'App password' : 'Password'; fields.password.missing = isApp ? 'Enter the app password.' : 'Enter the password.';
      }
      go.say(open_ ? 'Check and connect' : 'Next'); go.hidden = found.way === 'closed';
      shown = open_;
      rest.show(open_);
      return open_ && found;
    }
    async function next() {
      if (go.classList.contains('waiting')) return;
      address.error();
      if (mustLook(needs(address.value)) && !await search()) return;
      const before = shown, found = fit(true);
      if (!found) return void (needs(address.value).way !== 'closed' && address.error(address.missing));
      if (before !== shown) return void Object.values(fields).find((one) => !one.hidden && one.missing && !one.value)?.input.focus({ preventScroll: true });
      const empty = Object.values(fields).find((one) => { one.error(); return !one.hidden && one.missing && !one.value.trim(); });
      if (empty) { empty.error(empty.missing); return void empty.input.focus(); }
      connect(go, wanted(found), { checks: `Checking ${checks(found)}`, at: (error) => { const name = fieldFor(error, { imap: fields.imap?.value, smtp: fields.smtp?.value }); return fields[name] && !fields[name].hidden ? fields[name] : address; } });
    }
    address.input.addEventListener('input', () => { hands = false; fit(false); });
    for (const one of [address, ...Object.values(fields)]) one.input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); next(); } });
    return el('div.stack.tight', {}, address, rest.el, el('div.stack.fields', { style: 'margin-top: 14px' }, go));
  }
  const need = (one, missing, when = () => true) => Object.assign(one, { missing, when });
  const link = (at) => el('a', { href: `https://${at}`, target: '_blank', rel: 'noopener noreferrer' }, at);
  /** The sentence of the server has the address of a page in it. The person can open it there. */
  const linked = (says_, at) => { const [before, after] = says_.split(at); return [before, link(at), after]; };
  const says = ({ name, says: said, page }, other) => (said ? (page ? linked(said, page) : [said]) : PAGES[name] ? PAGES[name].map((part, i) => (i === 1 ? link(part) : part)) : [other()]);
  const hostsOf = (...places) => [...new Set(places.map((at) => short(at.replace(/^https?:\/\//, '').split(/[:/]/)[0])))].join(' and '), NORMAL = 'If your usual password does not work, your provider wants an app password.';
  const STAYS = `It stays on ${app.called()}. The AI service never gets it.`;
  const host = (address) => { try { return short(new URL(fullAddress(address)).hostname); } catch { return 'the address'; } };

  function mail() {
    const isOwn = ({ way }) => way === 'own';
    const address = need(plain('Mail address', { type: 'email', inputmode: 'email', placeholder: 'you@example.org' }), 'Enter your whole mail address.');
    const fields = {
      imap: need(plain('Incoming mail server (IMAP)'), 'Enter the name of the server.', isOwn), smtp: need(plain('Outgoing mail server (SMTP)'), 'Enter the name of the server.', isOwn),
      user: need(plain('User name', { hint: 'Only when it is not your mail address.' }), '', isOwn), password: need(secret('Password', { hint: STAYS }), 'Enter the password.'),
    };
    let last = {};
    return stepByStep({
      address, fields, needs: mailNeeds, look: 'mail', checks: (found) => found.name ?? (found.way === 'known' ? hostsOf(found.imap) : host(fields.imap.value)),
      line(found) {
        for (const name of ['imap', 'smtp']) if (found[name] && [last[name] ?? '', ''].includes(fields[name].value)) fields[name].value = found[name];
        last = found;
        return says(found, () => (found.way === 'known' ? `Your password goes to ${hostsOf(found.imap, found.smtp)}. ${NORMAL}` : found.sure ? NORMAL : named(app, GUESSED.mail)));
      },
      wanted: ({ way, looked, imap, smtp, user }) => ({ kind: 'mail', address: address.value.trim(), password: fields.password.value.trim(), ...(way === 'known' && looked && { imap, smtp, ...(user && { user }) }), ...(way === 'own' && { imap: fields.imap.value.trim(), smtp: fields.smtp.value.trim(), ...(fields.user.value.trim() && { user: fields.user.value.trim() }) }) }),
    });
  }
  function calendar() {
    const address = need(plain('Mail address or address of the server', { placeholder: 'you@icloud.com or cloud.example.org', maxlength: String(MAX.address) }), 'Enter your mail address, or the address of the server.');
    const fields = {
      server: need(plain('Address of the server', { type: 'url', maxlength: String(MAX.address) }), 'Enter the address of the server.', ({ way, server }) => way === 'own' && Boolean(server)),
      user: need(plain('User name'), 'Enter the user name.', ({ way, user }) => way === 'own' && !user), password: need(secret('Password', { hint: STAYS }), 'Enter the password.'),
    };
    let last = '';
    const at = (found) => (found.way === 'known' ? found.server : fullAddress(found.server ? fields.server.value : address.value));
    return stepByStep({
      address, fields, needs: calendarNeeds, look: 'calendar', checks: (found) => found.name ?? host(at(found)),
      line(found) { if (found.server && [last, ''].includes(fields.server.value)) fields.server.value = last = found.server; return says(found, () => (found.way === 'known' ? `Your password goes to ${hostsOf(found.server)}. ${NORMAL}` : found.sure ? NORMAL : found.server ? named(app, GUESSED.calendar) : NEXTCLOUD)); },
      wanted: (found) => ({ kind: 'calendar', address: at(found), user: found.user ?? fields.user.value.trim(), password: fields.password.value.trim() }),
    });
  }
  function files() {
    const address = need(plain('Address of the folder', { type: 'url', placeholder: 'https://cloud.example.org', hint: 'Nextcloud shows it at the bottom left, under Files settings.', maxlength: String(MAX.address) }), 'Enter the address of the folder.');
    const fields = { user: need(plain('User name'), 'Enter the user name.'), password: need(secret('Password', { hint: STAYS }), 'Enter the password.') };
    return stepByStep({
      address, fields, needs: (text) => ({ way: text.trim() ? 'own' : 'open' }), checks: () => host(address.value),
      line: () => [`${app.name} sees only this folder and what is in it. ${NEXTCLOUD}`],
      wanted: () => ({ kind: 'files', address: address.value = fullAddress(address.value), user: fields.user.value.trim(), password: fields.password.value.trim() }),
    });
  }
  function service() {
    const address = plain('Address', { type: 'url', placeholder: 'https://mcp.example.org/mcp', hint: 'The service tells you its address for MCP.', maxlength: String(MAX.address), onenter: () => save() }), key = secret('Key', { hint: 'Only when the service gave you one. Otherwise you sign in there.', onenter: () => save() });
    // Some services want that the person makes an ID there first. The hub says so, and only then these fields are there.
    const back = hub.state.last.connections?.back, id_ = plain('Client ID', { hint: 'You make it at the service, where it speaks of apps or of OAuth.', onenter: () => save() }), code = secret('Client secret', { hint: 'Only when the service gave you one.', onenter: () => save() });
    const take = back && button('Copy the address', () => copy(app, back, take, 'Copy the address'), 'small');
    const byId = reveal(el('div.stack.fields', {}, back && el('p.soft', {}, 'The service asks for the address to come back to. It is this one:'), back && el('p.exact', {}, back), back && take, id_, code), { above: 14 }), byKey = reveal(key, { above: 14 });
    let own_ = false;
    const fit = () => { byId.show(own_); byKey.show(!own_); };
    offs.push(byId.end, byKey.end); fit();
    const go = button('Check and connect', () => save());
    function save() {
      for (const one of [address, key, id_, code]) one.error();
      if (!address.value.trim()) return address.error('Enter the address.');
      if (own_ && !id_.value.trim()) return id_.error('Enter the ID that you made there.');
      address.value = fullAddress(address.value); // So the person sees what is really used.
      const password = (own_ ? code : key).value.trim();
      connect(go, { kind: 'tools', address: address.value, ...(own_ && { app: id_.value.trim() }), ...(password && { password }) }, { checks: `Checking ${host(address.value)}`, at(error) {
        if (/"Client ID"/.test(error)) { own_ = true; fit(); return id_; }
        return fieldFor(error) !== 'password' ? address : own_ ? code : key;
      } });
    }
    address.input.addEventListener('input', () => { if (own_) { own_ = false; id_.value = code.value = ''; fit(); } }); // Another service, another way in.
    return el('div.stack', {}, el('p.soft', {}, `Connect only services you trust. They see what ${app.name} sends them, and you see it first.`), ...known(page),
      el('div.stack.fields', {}, el('p.soft', {}, 'For any other service with MCP, enter its address.'), el('div', {}, address, byKey.el, byId.el), go),
      app.places.has('machine') ? null : el('div.stack.fields', {}, el('p.soft', {}, 'Does it run in your own home, such as Proxmox or Pi-hole? That has a page of its own.'), actions(button('Add a service at home', () => atHome(app), 'small'))));
  }

  // ---- One that is there ----

  function rights(one) {
    const title = `What ${app.name} may do`, box = picks({ label: title, options: RIGHTS[one.kind].map(([may, name, text]) => [may, name, named(app, text)]), value: one.may, async onchange(may) { tellError(app, await change({ id: now, may }, mine((other) => other.may === may))); box.set(find()?.may); } });
    return { el: group({ title, note: one.kind === 'mail' && `${app.name} moves mails only after your yes, and never deletes one for good.` }, box), fit: (now_) => box.set(now_?.may) };
  }
  /** It does not answer any more, mostly because the password was changed there. */
  function again(one) {
    const service_ = one.kind === 'tools', words = el('p.warning', {}), isApp = PAGES[(one.kind === 'calendar' ? calendarNeeds : mailNeeds)(one.text).name], password = secret(service_ ? 'New key' : isApp ? 'New app password' : 'New password', { hint: service_ ? 'Leave it empty to sign in there again.' : STAYS, onenter: () => save() }), go = button('Check and connect', () => save());
    function save() {
      password.error();
      if (!service_ && !password.value.trim()) return password.error(isApp ? 'Enter the app password.' : 'Enter the password.');
      connect(go, password.value.trim() ? { password: password.value.trim() } : {}, { checks: `Checking ${short(one.text.split('@').at(-1))}`, at: () => password });
    }
    return { el: el('div.stack.fields', {}, words, password, go), fit(now_) { words.textContent = now_.problem; } };
  }
  function there() {
    const one = find(), service_ = !RIGHTS[one.kind], line = row({ icon: own[3], title: service_ ? one.name : one.text, text: ' ' }), small = line.querySelector('small'), start = fresh && !service_ && el('p.soft', {}, named(app, one.may === 'read' ? START.read : START[one.kind]));
    const broken = again(one), quiet = service_ && away(page), may = service_ ? tools(page) : rights(one), box = el('div.stack', {},
      start, el('div.stack.fields', {}, group({}, line), broken.el, quiet && quiet.el),
      may.el,
      ASKS[one.kind] && el('section.group', {}, el('h2', {}, 'Things to ask'), tries(app, ASKS[one.kind].map((text) => [own[3], text]))),
      actions(button('Disconnect', remove, 'small')));
    return { el: box, fit(next) {
      small.textContent = next.problem ? 'Not connected' : next.away ? 'Does not answer right now' : stateOf(next);
      if (quiet) { quiet.el.hidden = !next.away; if (next.away) quiet.fit(next); }
      broken.el.hidden = !next.problem; if (next.problem) broken.fit(next);
      may.fit(next);
    } };
  }
  async function remove() {
    const one = find();
    if (!one) return;
    const service_ = !RIGHTS[one.kind], server = app.called({ whole: true });
    const text = isProgram(one) ? `${app.name} can no longer use it. The program is deleted from ${server}, with everything it saved.` : service_ ? `${app.name} can no longer use its tools. The key is deleted from ${server}. If you made that key yourself, delete it at ${one.name} too.` : `${app.name} can no longer see or change anything there. The password is deleted from ${server}. What ${app.name} told you stays in the chat until you clear it${one.kind === 'mail' ? ', and files you got from your mail stay on the server' : ''}.`;
    if (!(await app.sure({ title: `Disconnect ${service_ ? one.name : one.text}?`, text, yes: 'Disconnect' }))) return;
    ending = true;
    const { ok, error } = await change({ id: one.id, remove: true }, (connections) => (connections.some((other) => other.id === one.id) ? null : { ok: true }));
    if (!ok) { ending = false; return void app.toast(error, { bad: true }); }
    app.toast('Disconnected.');
    if (app.places.top === 'connection') app.back();
  }

  function show() {
    const one = find();
    if (ending) return;
    if (!now) return area.show('new', { mail, calendar, files }[own[0]] ?? service);
    if (!one) return hub.state.last.connections ? area.show('gone', () => empty('This connection is no longer there.', button('Back', () => app.back(), 'small'))) : hub.state.link === 'offline' ? area.show('away', () => unreachable(app, 'this')) : area.show('pending', () => pending(2));
    rename(titleOf(one));
    area.show(`there ${now}`, () => (view = there()).el);
    view.fit(one);
  }
  place.keep(
    hub.follow(({ link: line }) => line, (line) => { if (line === 'online') hub.tell({ type: 'getConnections' }); else show(); }), // Also after each new line: a yes to tools counts only for the list that this line was sent.
    hub.follow(({ last }) => last.connections, () => { const back = hope?.(all()); if (back) arrived(back.id); else show(); }),
    forget, () => offs.forEach((off) => off()),
  );
  return place;
}
