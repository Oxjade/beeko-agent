// One machine: how it joins, what it may do, and how it goes. Below it one service at home, such as Proxmox.
import { after } from '../../../look/motion.js';
import { loader } from '../../../look/signs.js';
import { fullAddress } from '../../../shared/address.js';
import { givenName, isLikeCode, isOwnName, machineName } from '../../../shared/machine-name.js';
import { MAX } from '../../../shared/protocol.js';
import { guideAt, serverSays, short } from '../called.js';
import { el } from '../dom.js';
import { button, field, group, row, toggle } from '../parts.js';
import { able, keys, learn } from '../sign.js';
import { picks, segments } from './choose.js';
import { actions, changing, copy, leaf, tellError, tries } from './leaf.js';
import { reveal } from './room.js';
import { open as online } from './parts/connect.js';
import { HOME, homesOf, limit, offLine, open, SOON, stateOf, wrong } from './parts/machines.js';

/** Every message gets an id of its own, but here it would name a machine that joins again. */
const ADD = { type: 'addMachine', id: undefined };
const TEN = 10 * 60_000, UNREADABLE = 'Your server sent something that cannot be read. Update Beeko there.';

// ---- The lines that the person types on another machine ----

const JOIN = /^(sudo sh server\/install\.sh --join|sudo beeko join) '(https?:\/\/[A-Za-z0-9.:[\]-]+(?:\/[A-Za-z0-9._~/-]*)?#join=[\w.-]{4,200})'$/, KEY = /^[\w-]{43}$/;
/**
 * The line for the other machine, with the keys of this phone in it: that machine believes only a yes that they signed. The app puts them in itself and says that it is
 * the app, so a server that somebody took over cannot name others. A browser has this page from that server, so there it could, and it could add the mark too. That is why the line of a browser has
 * no such mark, the machine takes no yes from it by itself, and beeko join says there what a line with the mark means. The server cannot have anything else typed either: null, when the line is not exactly what it has to be. Pure.
 */
export function keyed(command, mine, isApp) {
  const [, start, link] = JOIN.exec(command) ?? [], { tap, finger } = mine ?? {};
  if (!start || !KEY.test(tap?.key ?? '') || (finger && !KEY.test(finger.key))) return null;
  return `${start} '${link}&tap=${tap.key}${finger ? `&finger=${finger.key}` : ''}${isApp ? '&app=1' : ''}'`;
}
/** The line that lets Beeko in with SSH. Only the key comes from the server, and nothing else of what it sent is shown. Pure. */
export function letIn(command) {
  const [key] = /\bssh-ed25519 [A-Za-z0-9+/]{68}(?![A-Za-z0-9+/=])/.exec(command) ?? [];
  return key ? `mkdir -p ~/.ssh && echo '${key} beeko' >> ~/.ssh/authorized_keys` : null;
}
/** "ada@192.168.1.20", also with a port behind a colon. */
export const isLogin = (text) => /^[\w.-]+@[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?$/.test(text.trim());
/** Everything in one line, for a machine that has no Beeko yet. Where it comes from stands in this app and never comes from the server. When the folder is there already, it goes on in it. Pure. */
export const fromNothing = ({ repo, slug }, then) => `git clone ${repo} ${slug}; cd ${slug} && ${then}`;
/** The same line for a PC on which the person sits: only what runs in their own session reaches the programs on the screen, and a service does not. Pure. */
export const forScreen = (typed) => `npm install && npm run join -- '${/'(.+)'$/.exec(typed)?.[1]}' && npm start`;
/** What the person types on that machine, as the Beeko there was started. Pure. */
export const typedThere = ({ service }, job, more) => (service === false ? `npm run ${job}${more ? ` -- ${more}` : ''}` : `sudo beeko ${job}${more ? ` ${more}` : ''}`);
/** What Beeko can do with the screen of a machine. Pure. */
export const screenOf = ({ may, uses }) => (may !== 'change' ? `Beeko can ${uses ? 'read what stands in a program there and ' : ''}take a picture of it, after your yes. It cannot click or type there.`
  : uses ? 'Beeko can use a program there, open something and take a picture, each after your yes. Moving the mouse there stops it at once.' : 'Beeko can open something there and take a picture of it, after your yes. It cannot click or type there.');
/** How long the line works, in words. Pure. */
export const worksFor = (ms) => { const minutes = Math.ceil(ms / 60_000), seconds = Math.ceil(ms / 1000); return ms > 60_000 ? `Works for ${minutes} minutes.` : `Works for ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`; };
/** The clock of the server may be wrong, so what it says only makes the ten minutes shorter. Pure. */
export const endOf = (until, now = Date.now()) => now + (until - now > 5_000 ? Math.min(TEN, until - now) : TEN);

/**
 * Why this machine takes no yes from this phone, or ''. The server sends one word for it, and the sentence is from this app, because it says what to type on that machine.
 * Any other word counts like none, and the name does not stand here, because the server gives it. The installed app never says how to allow a browser. isPage: this page came from the server. Pure.
 */
export function noYes({ no, knows, browser, service }, isPage) {
  const trust = typedThere({ service }, 'trust'), join = typedThere({ service }, 'join', '--browser yes'), only = 'This machine takes a yes only from the Beeko app, because this page comes from your server. Open this in the app', finger = 'This machine takes a yes from a browser only with your fingerprint, face or PIN.';
  const card = `Answer the card on a phone that it knows. When no card comes there, type ${trust} on this machine.`;
  if (no === 'app') return `This machine does not know yet that this phone uses the Beeko app. ${card}`;
  if (isPage && no === 'https') return `${browser ? `${finger} Open this in the app` : only}. In a browser this needs HTTPS and a domain.`;
  if (isPage && no === 'finger') return `${finger} Set that up in Settings first, then type ${trust} on this machine.`;
  if (isPage && no === 'browser') return `${only}, or type ${join}${knows === false ? ` and then ${trust}` : ''} on this machine.`;
  if (isPage && no === 'both') return `${only}. To allow this browser, set up your fingerprint in Settings first. Then type ${join} and then ${trust} on this machine.`;
  return no || knows === false ? `This machine does not know this phone yet, so it takes no yes from here. ${card}` : '';
}
/** One short line of the server that is no sentence and no code, or ''. */
const brief = (text, most) => (typeof text === 'string' && text.length <= most && !/\p{C}|[.!?:;,](?:\s|$)/u.test(text) && !isLikeCode(text) ? text.trim() : '');
const isPath = (text) => /^(?:[~/]|[A-Za-z]:[\\/])/.test(text) && brief(text, 80) === text;
/** What the server says about a machine, as it may stand on its page: a name, a system, a version and folders, and nothing else. What does not look like one is left out. A sentence of the server stands apart, as its words. Pure. */
export const cleaned = (one) => ({
  ...one, name: isOwnName(one.name) ? one.name : 'This machine', os: brief(one.os, 60), version: one.version && (/^\d[\w.+-]{0,19}$/.test(one.version) && !isLikeCode(one.version) ? one.version : 'of an unknown version'),
  ...(one.look && { look: [...new Set([one.look].flat().slice(0, 20).map((folder) => (isPath(folder) ? folder : 'a folder with an unusual name')))] }),
});
/** Which one is true comes from the server, which knows how the machine joined. Pure. */
export const trustOf = ({ signed, browser }, server) => (signed
  ? `Whoever controls ${server} can see what you let Beeko look at here. ${browser === undefined ? 'For changes this machine needs your phone.' : !browser ? 'For changes this machine needs the Beeko app on your phone, not a browser.'
    : `For changes this machine needs your phone, and you allowed a browser for that. Whoever controls ${server} could show you one thing in a browser and have you confirm another.`}`
  : `Whoever controls ${server} can do on this machine what you allow here.`);
/** What Beeko does on a machine that only looks. It opens files only in folders that were named there. Pure. */
export function looksAt({ name, look }) {
  if (!look) return 'Beeko looks there and changes nothing.';
  if (!look.length) return `Beeko sees how ${name} is doing, but no files. It changes nothing.`;
  return `Beeko sees how ${name} is doing, and the files in ${look.length > 1 ? `${look.slice(0, -1).join(', ')} and ${look.at(-1)}` : look[0]}. It changes nothing.`;
}
/** What it means to remove a machine, also one that was stolen. Pure. */
export const removes = ({ version }, server, through) => (version ? `Beeko can no longer reach it, and what it does there ends. ${through ? `What it reaches for Beeko goes too: ${through}. ` : ''}If it was stolen or sold, it cannot reach ${server} any more either. It never had your chats or the key of your AI service. To add it again, you need a new command.`
  : 'Beeko can no longer reach it and forgets who it is. The key of Beeko stays there in the file ~/.ssh/authorized_keys until you delete that line.');
/** A fingerprint that a line may only end behind a colon, so that two of them can be compared pair by pair. */
const inPairs = (text) => text.split(/(?<=:)/).flatMap((pair) => [pair, el('wbr')]);
/** Which field the words of an error are about. Pure. */
export const fieldOf = (error) => (/\b(token|password|key)\b/i.test(error) ? 'token' : 'address');

// ---- What both pages need ----

/** Waits for an answer, but never turns a wheel for longer than ten seconds. The time in front of a closed door does not count. */
function soon(app, asked, late) {
  return new Promise((done) => {
    const off = limit(SOON, () => done({ ok: false, late: true, error: late }), () => !app.places.has('door') && !app.hub.state.cards.length); // While a question is open, everything waits for the person.
    asked.then((result) => { off(); done(result); });
  });
}
/** A line to copy. The words of the button say whether it worked. send: it belongs on another machine, so the phone offers its own ways to get it there. */
function line(app, text, send) {
  const code = el('code.typed', { tabindex: '0' }, text), go = button('Copy', () => copy(app, code.textContent, go), 'small white');
  const share = send && navigator.share && button('Share', () => navigator.share({ text: code.textContent }).catch((error) => { if (error?.name !== 'AbortError') app.toast('This phone could not share it. Copy it instead.', { bad: true }); }), 'small');
  return el('div.stack.typed-line', {}, code, share ? actions(go, share) : go);
}
/** What both pages are made of. find(): what it is about now, or undefined. title: when it is a new one. */
function base(app, title) {
  const area = changing(), offs = [], place = leaf(app, title, {}, area.el);
  place.el.classList.add('one-connection');
  place.keep(() => offs.forEach((off) => off()));
  return { area, offs, place, rename(name) { for (const node of place.el.querySelectorAll('.top h1, .now-title')) node.textContent = name; place.el.setAttribute('aria-label', name); } };
}

// ---- A machine ----

/** @param {{ id?: string }} what   Without id: a new one */
export function machine(app, { id }) {
  const { hub } = app, all = () => hub.state.last.machines?.machines ?? [], raw = () => all().find((one) => one.id === now), find = () => { const one = raw(); return one && cleaned(one); }, server = () => app.called({ whole: true });
  let now = id ?? null, known = null, view = null, fresh = false, ending = false, clock = null;
  const { area, offs, place, rename } = base(app, find()?.name ?? 'Add a machine');

  /** This page came from the server, and no installed app brought it. */
  const isPage = app.device.kind === 'web' && !app.demo;
  const problem = (answer) => (!answer.about || answer.about === 'machine' ? { ok: false, error: serverSays(answer.error) } : null);
  const ask = (message, type, test) => soon(app, hub.want(message, [type, 'settingsError'], (answer) => (answer.type === 'settingsError' ? problem(answer) : test(answer))), `${app.called({ start: true })} has not answered yet. Look at this page again in a moment.`);
  const change = (wanted, test) => ask({ type: 'setMachine', id: now, ...wanted }, 'machines', ({ machines }) => (test(machines.find((one) => one.id === now)) ? { ok: true } : null));

  // ---- A new one ----

  /** From now on this page waits for one that was not there before. */
  const expect = () => { known = new Set(all().map((one) => one.id)); };
  function arrived(one) {
    now = one.id; known = null; fresh = true; clock?.();
    app.orb.happy(); app.device.buzz('done'); app.announce(`${find().name} is here.`);
    show();
    place.scroll.scrollTop = 0;
  }
  /** The keys of this phone go into the line, so it is said before what is missing. */
  function fingerNote(missing = 'Without it, the other machine will refuse what needs it.') {
    const words = el('p', {}), set = button('Set up', async () => { await (await import('../lock.js')).setUpSheet(app); fit(); }, 'small white'), whole = reveal(el('div.warning.lacks', {}, words, set));
    const fit = () => {
      words.textContent = able.cannot === 'page' ? 'On this page Beeko cannot ask for your fingerprint, so the other machine will refuse what needs it. Add it with the phone app, or set up a domain with HTTPS.'
        : able.cannot ? 'This phone has no fingerprint, face or PIN that Beeko can ask for, so the other machine will refuse what needs it.'
          : `This phone has no fingerprint set up for Beeko yet. ${missing}`;
      set.hidden = Boolean(able.cannot);
      whole.show(!able.finger);
    };
    offs.push(whole.end);
    if (!app.demo) learn().then(fit);
    return whole.el;
  }
  function start() {
    const go = button('Show the command', () => command(go)), note = fingerNote(isPage ? 'Without it, the other machine never takes a yes from a browser.' : undefined), page = isPage && el('p.warning', {}, 'This page comes from your server, so the other machine takes no yes from it. Approve things there in the Beeko app.');
    if (page) learn().then(() => { note.hidden = Boolean(able.cannot); if (able.cannot !== 'phone') page.append(able.cannot ? ' In a browser this needs HTTPS and a domain.' : ' You can also allow this browser: type sudo beeko join --browser yes on that machine.'); });
    return el('div.stack.fields', {}, el('p.soft', {}, `Beeko can work on your other computers and servers too. A small part of it runs there and keeps the line to ${app.called()}.`), el('p.soft', {}, 'Each machine decides itself what Beeko may do there. At first it only looks.'), page, note,
      go, button('Use SSH instead', () => { place.scroll.scrollTop = 0; area.show('ssh', ssh); }, 'plain'));
  }
  async function command(go) {
    if (go.classList.contains('waiting')) return;
    go.wait(loader('bee', { label: 'Asking', size: 44 }));
    let got = null;
    const { ok, error } = await ask({ ...ADD }, 'joinMachine', (answer) => { got = answer; return { ok: true }; });
    go.wait(null);
    if (!ok) return void app.toast(error, { bad: true });
    const text = app.demo ? got.command : keyed(got.command, await keys(), !isPage);
    if (!text) return void app.toast(UNREADABLE, { bad: true });
    expect();
    place.scroll.scrollTop = 0;
    area.show(`command ${text} ${Date.now()}`, () => waiting(text, endOf(got.until, app.demo ? got.until - TEN : undefined)));
  }
  function waiting(text, end) {
    const guide = guideAt(app), see = guide ? el('a', { href: guide, target: '_blank', rel: 'noopener noreferrer' }, 'the guide') : 'the guide', time = el('span'), still = el('p.soft', {}, time, ' This page waits until it is there.'), again = button('Show a new command', () => command(again));
    // While nobody can get the code from outside, there is no line that gets it.
    const has = text.startsWith('sudo beeko'), all = (then) => (app.free ? fromNothing(app.brand, then) : then);
    const pc = !has && el('div.stack.fields', {}, el('p.soft', {}, 'Is it a PC, and should Beeko also use the programs on its screen? Then type this instead, as yourself. Beeko runs there until you close the terminal.'), line(app, all(forScreen(text)), true));
    const over = el('div.stack.fields', { hidden: true }, el('p.warning', { role: 'status' }, 'This command does not work any more. Nothing has joined with it.'), again), typed = line(app, app.free && !has ? all(`npm ci && npm run build && ${text}`) : text, true), whole = el('div.stack.fields', {},
      el('p.soft', {}, ...(has ? ['Type this on the other machine:'] : app.free ? ['Paste this into a terminal on the other machine, not as root. It gets Beeko and joins. It needs Git and Node.js there, as ', see, ' shows it.'] : ['Get Beeko on the other machine, as ', see, ' shows it. Then type this in its folder:'])), typed, pc, still, over);
    const tick = () => {
      const left = end - Date.now();
      time.textContent = worksFor(left);
      if (left > 0) { clock = after(1000, tick); return; }
      typed.hidden = still.hidden = true; if (pc) pc.hidden = true; over.hidden = false; whole.firstChild.hidden = true;
    };
    clock?.(); tick();
    return whole;
  }

  // ---- With SSH ----

  function ssh() {
    const login = field({ label: 'User and address', placeholder: 'ada@192.168.1.20', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', maxlength: '300', onenter: () => next() }), go = button('Next', () => next());
    async function next() {
      if (go.classList.contains('waiting')) return;
      login.error();
      if (!isLogin(login.value)) { login.error('Enter the user and the address, such as ada@192.168.1.20.'); return login.input.focus(); }
      const to = login.value.trim();
      go.wait(loader('bee', { label: `Looking for ${short(to.split('@')[1])}`, size: 44 }));
      let got = null;
      const { ok, error } = await ask({ ...ADD, ssh: to }, 'joinMachine', (answer) => { got = answer; return answer.fingerprint ? { ok: true } : null; });
      go.wait(null);
      if (!ok) { login.error(error); return login.input.focus(); }
      const text = letIn(got.command);
      if (!text) return void app.toast(UNREADABLE, { bad: true });
      place.scroll.scrollTop = 0;
      area.show(`compare ${text}`, () => compare(to, text, got.fingerprint));
    }
    return el('div.stack.fields', {}, el('p.soft', {}, 'For a machine where nothing can be installed. Beeko signs in there with a key of its own, never with a password, and runs one command at a time.'),
      el('p.soft', {}, `For this machine there is no signature of your phone. ${trustOf({}, server())}`), login, go, button('Back to the command', () => area.show('start', start), 'plain'));
  }
  function compare(to, text, fingerprint) {
    const yes = button('It is the same', async () => {
      if (yes.classList.contains('waiting')) return;
      expect();
      yes.wait(loader('bee', { label: 'Signing in', size: 44 }));
      const { ok, error, late } = await ask({ ...ADD, ssh: to, fingerprint }, 'machines', ({ machines }) => (machines.some((one) => !known?.has(one.id)) ? { ok: true } : null));
      yes.wait(null);
      if (!ok && !late) known = null;
      if (!ok) app.toast(error, { bad: true });
    });
    return el('div.stack.fields', {}, el('p.soft', {}, 'Type this on that machine. It lets Beeko in:'), line(app, text), el('p.soft', {}, 'Then type this there. It shows who that machine is:'), line(app, 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub'),
      el('p.soft', {}, 'Beeko sees this one. Is it the same?'), el('p.exact', {}, fingerprint), yes, button('It is not the same', () => { app.toast('Then something stands between Beeko and that machine. Nothing was connected.', { bad: true }); area.show('start', start); }, 'plain'));
  }

  // ---- One that is there ----

  /** A switch that goes back when the machine list does not say the same. */
  function flip(name, title, text) {
    const end = toggle({ label: title, onchange: async (on) => { const result = await change({ [name]: on }, (one) => one?.[name] === on); tellError(app, result); return result; } }), it = row({ title, text, end });
    return { el: it, fit(one) { end.on = one[name] === true; it.hidden = typeof one[name] !== 'boolean'; } };
  }
  function there(own) {
    const hello = el('p.soft.is-here', { hidden: true }), off = el('p.warning', { role: 'status' }), says = el('q'), said = el('p.warning', { role: 'status' }, 'Your server says: ', says), named = button('Rename', () => call(true), 'small'), top = row({ icon: 'server', title: ' ', text: ' ', ...(!own && { end: named }) }), [state, about] = top.querySelectorAll('.words b, .words small');
    const name = field({ label: 'Name', autocomplete: 'off', maxlength: '32', enterkeyhint: 'done', onenter: () => save() }), naming = reveal(el('div.stack.fields', {}, name, actions(button('Save', () => save(), 'small white'), button('Not now', () => call(false), 'small'))), { above: 14 });
    offs.push(naming.end);
    let open = false;
    const call = (on) => { open = on; name.error(); if (on) name.value = find()?.name ?? ''; naming.show(on); named.hidden = on; if (on) { name.input.focus({ preventScroll: true }); name.input.select?.(); } else named.focus({ preventScroll: true }); };
    async function save() {
      const wanted = machineName(name.value); // As the server writes it, or this would wait for a name that never comes.
      if (!givenName(wanted)) return name.error(name.value.trim() ? 'Use only letters, digits, spaces and - _ \' here, and nothing that looks like the code of a phone.' : 'Give it a name.'); // Any other name could not stand on a card.
      if (wanted === find()?.name) return call(false);
      const { ok, error } = await change({ name: wanted }, (one) => one?.name === wanted);
      if (ok) call(false); else name.error(error);
    }
    const use = flip('use', 'Beeko may use it', 'When this is off, Beeko leaves this machine alone.'), speed = flip('speed', 'Measure the speed of its line', 'Every 3 hours it loads up to 25 MB from speed.cloudflare.com. That can be 6 GB a month, so it is off until you want it.'), uses = group({}, use.el, speed.el);
    const may = row({ title: ' ', text: ' ' }), [can, how] = may.querySelectorAll('.words b, .words small'), screen = row({ title: 'Its screen', text: ' ' }), decided = el('p.soft'), typed = line(app, ' '), code = typed.querySelector('code'), trust = el('p.soft'), lets = el('code.word', {}, ' '), lost = el('p.soft', {}, 'When a phone is gone, type ', lets, ' on this machine. It shows the codes of your phones and asks which one is yours.');
    const words = el('p'), mine = group({}, row({ icon: 'key', title: 'This phone\'s code', text: 'To type there when it asks for it', onclick: () => app.go('code') })), stranger = el('div.stack.fields', { hidden: true }, el('div.warning', { role: 'status' }, words), mine); // The code itself never stands here, beside what the server says.
    const box = el('div.stack', {}, hello, stranger, off, el('div', {}, group({}, top), naming.el), said, uses,
      !own && el('div.stack.fields', {}, group({ title: 'What it may do' }, may, screen), decided, typed),
      !own && el('section.group.trust', {}, el('h2', {}, 'Who controls it'), trust, lost),
      !own && actions(button('Remove', remove, 'small')));
    return { el: box, fit(one) {
      const beeko = Boolean(one.version), more = one.may === 'change';
      hello.hidden = !fresh || !one.here; hello.textContent = `${one.name} is here.`;
      const problem = wrong(raw()), no = own ? '' : noYes(one, isPage);
      off.hidden = one.here || Boolean(!beeko && problem); if (!off.hidden) off.textContent = offLine(one);
      said.hidden = !problem; says.textContent = problem;
      state.textContent = own ? 'This server' : one.here || !beeko ? stateOf(one) : 'Offline';
      about.textContent = [one.os, beeko && `Beeko ${one.version}`].filter(Boolean).join(', '); about.hidden = !about.textContent;
      use.fit(one); speed.fit(one); if (own) use.el.hidden = true;
      can.textContent = more ? 'Can change things after your yes' : 'Only looks'; how.textContent = more ? 'Every card names this machine before you decide.' : looksAt(one);
      stranger.hidden = !no; words.textContent = no; mine.hidden = app.demo || (isPage && one.browser === false); // Nothing is won with the code before a browser is allowed there.
      screen.hidden = !one.screen; screen.querySelector('.words small').textContent = screenOf(one); lets.textContent = typedThere(one, 'trust');
      // A machine without a version has no Beeko of its own. There the account that Beeko signs in with sets the limits.
      decided.textContent = beeko ? `To let Beeko ${more ? 'only look' : 'change things after your yes'}, type this on ${one.name}:` : `Beeko signs in there with SSH. What it may do is decided by that account on ${one.name}.`; typed.hidden = !beeko;
      code.textContent = typedThere(one, 'join', `--may ${more ? 'look' : 'change'}`);
      trust.textContent = trustOf(one, server()); lost.hidden = !one.signed;
      if (!open && !name.input.matches?.(':focus')) name.value = one.name;
    } };
  }
  async function remove() {
    const one = find(), through = (hub.state.last.connections?.connections ?? []).filter((other) => one && other.through === one.name).map(({ name }) => name).join(', ');
    if (!one || !(await app.sure({ title: `Remove ${one.name}?`, text: removes(one, server(), through), yes: 'Remove', no: 'Cancel' }))) return;
    ending = true;
    const { ok, error } = await change({ remove: true }, (still) => !still);
    if (!ok) { ending = false; app.toast(error, { bad: true }); return show(); }
    app.toast(`${one.name} is removed.`);
    if (app.places.top === 'machine') app.back();
  }

  function show() {
    if (ending) return;
    const one = find();
    if (!now) return area.name ?? area.show('start', start);
    if (!one) return hub.state.last.machines && area.show('gone', () => el('p.soft', {}, 'This machine is no longer there.'));
    const own = raw() === all()[0] && raw().name === hub.state.hubName;
    rename(one.name);
    area.show(`there ${now}`, () => (view = there(own)).el);
    view.fit(one);
  }
  place.keep(
    hub.follow(({ link }) => link, (link) => { if (link === 'online') hub.tell({ type: 'getMachines' }); }),
    hub.follow(({ last }) => last.machines, () => { const come = known && all().find((one) => !known.has(one.id)); if (come) arrived(come); else show(); }),
    () => clock?.(),
  );
  return place;
}

// ---- A service at home ----

/** Which service at home to add. A service on the internet has a page of its own, and the way there stands below. */
export function services(app) {
  const rows = el('div'), place = leaf(app, 'Add a service at home', {}, el('div.stack', {}, el('p.soft', {}, 'These run on your own machines and answer at an address in your home.'), rows,
    app.places.has('connection') ? null : el('div.stack.fields', {}, el('p.soft', {}, 'Is it a service on the internet, such as Notion or GitHub? That has a page of its own.'), actions(button('Another online service', () => online(app, { kind: 'tools' }), 'small')))));
  let was = '';
  place.keep(app.hub.follow(({ last }) => last.connections?.connections, (all = []) => {
    const now = homesOf(all), names = now.map(({ id }) => id).join();
    if (was !== names) { was = names; rows.replaceChildren(group({}, ...now.map(({ title, text, open: what }) => row({ icon: 'plus', title, text, onclick: () => open(app, 'service', what), more: true })))); }
  }));
  return place;
}

const ASKS = {
  proxmox: ['Which virtual machines are running?', 'How full is the storage of Proxmox?'], portainer: ['Which containers are not running?', 'Why does nginx keep restarting?'],
  'pi-hole': ['How many ads were blocked today?', 'Turn Pi-hole off for 5 minutes'], adguard: ['How many ads were blocked today?', 'Turn AdGuard Home off for 5 minutes'], 'uptime-kuma': ['Is everything up at home?'],
};

/** @param {{ id?: string, known?: string }} what   id: one that is there. known: a new one from the list HOME. Without both: a new one by its address, see services() */
export function service(app, { id, known: from }) {
  const { hub } = app, all = () => hub.state.last.connections?.connections ?? [], find = () => all().find((one) => one.id === now), about = (one) => HOME.find(({ name }) => name === one?.name);
  let now = id ?? null, view = null, fresh = false, ending = false;
  const plan = HOME.find((one) => one.id === from) ?? about(find()), { area, place, rename } = base(app, find()?.name ?? plan?.name ?? 'Another service at home'), secrets = new Set();

  /** Nobody who finds the phone later reads a token here. */
  const forget = () => { for (const one of secrets) one.value = ''; };
  place.closing = place.gone = forget;
  const secret = (label, more) => { const one = field({ label, type: 'password', autocomplete: 'off', maxlength: String(MAX.key), ...more }); secrets.add(one); return one; };
  const change = (wanted, test) => soon(app, hub.want({ type: 'setConnection', id: undefined, ...wanted }, ['connections', 'settingsError'], (answer) => (answer.type === 'settingsError' ? (!answer.about || answer.about === 'connection' ? { ok: false, error: wanted.machine || find()?.through ? serverSays(answer.error) : answer.error, said: true } : null) : test(answer.connections))), 'It has not answered yet. When it does, it stands here by itself.');
  const mine = (test) => (connections) => { const one = connections.find((other) => other.id === now); return one && test(one) ? { ok: true } : null; };
  const certificate = (one) => (one.tools ?? []).find(({ name, state }) => name === 'certificate' && (state === 'new' || state === 'changed'));

  let hope = null; // What tells a new one from those that were there. It stays when the answer takes longer than ten seconds.
  async function connect(go, wanted, checks, at) {
    if (go.classList.contains('waiting')) return;
    const before = new Set(all().map((one) => one.id)), done = now ? mine((one) => !one.problem) : (list) => { const one = list.find((other) => other.kind === 'home' && !before.has(other.id)); return one ? { ok: true, id: one.id } : null; };
    hope = done;
    go.wait(loader('bee', { label: `Checking ${checks}`, size: 44 }));
    const result = await change(now ? { id: now, ...wanted } : { kind: 'home', ...wanted }, done);
    go.wait(null);
    if (result.ok) return arrived(result.id);
    if (!result.late) hope = null;
    if (!result.said) return void app.toast(result.error, { bad: true });
    const blamed = at(fieldOf(result.error)); blamed.error(result.error); blamed.input.focus();
  }
  function arrived(id_) {
    if (!hope) return; // The list was quicker than the answer.
    hope = null; fresh = !now; now = id_ ?? now;
    forget(); app.orb.happy(); app.device.buzz('done'); app.announce(certificate(find() ?? {}) ? 'Its certificate waits for your yes.' : 'Connected.');
    show();
    place.scroll.scrollTop = 0;
  }
  const host = (address) => { try { return short(new URL(fullAddress(address)).hostname); } catch { return 'the address'; } };
  const key = plan?.user ? 'password' : 'token', stays = (on) => `It stays on ${on ?? app.called()}. The AI service never gets it.`; // Some services know no tokens, only a name and a password.
  /** Machines at home that can reach it, for a server that stands somewhere else. */
  const reach = () => (hub.state.last.machines?.machines ?? []).filter((one) => one.services && one.here && one.use);
  const who = (hint) => field({ label: 'Name there', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', maxlength: '80', hint });

  function fresh_() {
    const near = reach(), here = hub.state.last.machines?.machines.find(({ id: one }) => one === 'm0'), keeps = el('span', {});
    let from_ = near.length && here?.rented ? near[0].id : ''; // A rented server does not reach anything at home.
    const told = () => { const one = near.find(({ id: own }) => own === from_); keeps.textContent = one ? `It goes to ${one.name} and stays there. ${one.name} ${app.device.kind === 'web' && one.browser !== undefined ? 'takes it only with a yes from the Beeko app, not from this page' : 'asks on this phone before it takes it'}.` : stays(); };
    const where = near.length > 0 && el('section.group', {}, el('h2', {}, 'Reached from'), (near.length < 3 ? segments : picks)({ label: 'Reached from', options: [['', app.called({ start: true })], ...near.map((one) => [one.id, one.name])], value: from_, onchange: (one) => { from_ = one; told(); } }));
    told();
    const name = field({ label: 'Name', placeholder: 'Router', hint: 'So that you know it on a card.', autocomplete: 'off', maxlength: '40', onenter: () => save() }), address = field({ label: 'Address', type: 'url', placeholder: plan?.address ?? 'http://192.168.1.20:8080', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', maxlength: String(MAX.address), onenter: () => save() }), user = plan?.user && who(), token = secret(plan?.user ? 'Password' : 'Token', { hint: plan?.token ?? 'Only when the service wants one. It may name its header, such as X-Api-Key: 1a2b3c.', onenter: () => save() }), go = button('Check and connect', () => save());
    function save() {
      address.error(); token.error();
      if (!address.value.trim()) { address.error('Enter the address.'); return address.input.focus(); }
      user?.error?.();
      if (user && !user.value.trim()) { user.error('Enter the name.'); return user.input.focus(); }
      if (plan && !token.value.trim()) { token.error(`Enter the ${key}.`); return token.input.focus(); }
      // The address goes as it was typed. The server knows better which port and which kind of line the service has.
      connect(go, { ...(plan ? { tested: plan.id } : name.value.trim() && { app: name.value.trim() }), address: address.value.trim(), ...(user && { user: user.value.trim() }), ...(token.value.trim() && { password: token.value.trim() }), ...(from_ && { machine: from_ }) }, host(address.value), (which) => (which === 'token' ? token : address));
    }
    return el('div.stack.fields', {}, el('p.soft', {}, `Beeko may look there by itself. Before it changes something, it shows you the exact request.${plan?.user ? '' : plan ? ' Give it a token that can do no more than you want.' : ' It has to be a service in your home that you trust.'}`), address, !plan && name, user, token, where, el('p.soft', {}, keeps), go);
  }
  function there() {
    const hello = el('p.soft.is-here', { hidden: true }), top = row({ icon: 'network', title: ' ', text: ' ' }), [state, host_] = top.querySelectorAll('.words b, .words small');
    const words = el('p.warning', {}), user = plan?.user && who('Leave it empty when it is the same as before.'), token = secret(`New ${key}`, { hint: stays(find()?.through), onenter: () => save() }), go = button('Check and connect', () => save()), broken = el('div.stack.fields', {}, words, user, token, go);
    function save() { token.error(); if (!token.value.trim()) return token.error(`Enter the ${key}.`); connect(go, { ...(user?.value.trim() && { user: user.value.trim() }), password: token.value.trim() }, host(find()?.text ?? ''), () => token); }
    const why = el('p.warning', {}), print = el('p.exact', {}), old = el('div.stack.fields', {}, el('p.soft', {}, 'It was this one before:'), el('p.exact', {})), agree = button('It is the same', async () => {
      if (agree.classList.contains('waiting')) return;
      agree.wait(loader('bee', { label: 'Saving', size: 44 }));
      const done = tellError(app, await change({ id: now, accept: true }, mine((one) => !certificate(one))));
      agree.wait(null);
      if (done) { app.device.buzz('done'); app.toast('Beeko can use it now.'); }
    }), paper = el('div.stack.fields', {}, why, print, old, agree);
    const asks = el('div.stack', {}, el('p.soft', {}, 'Beeko may look there by itself. Before it changes something, it asks you.'), ASKS[plan?.id] && el('section.group', {}, el('h2', {}, 'Things to ask'), tries(app, ASKS[plan.id].map((text) => ['network', text]))));
    const box = el('div.stack', {}, hello, el('div.stack.fields', {}, group({}, top), broken), paper, asks, actions(button('Disconnect', remove, 'small')));
    return { el: box, fit(one) {
      const waits = certificate(one), changed = waits?.state === 'changed';
      hello.hidden = !fresh || Boolean(waits || one.problem); hello.textContent = `${one.name} is connected.`; asks.hidden = Boolean(waits || one.problem);
      state.textContent = one.problem ? 'Not connected' : waits ? 'Waits for your yes' : 'Connected'; host_.textContent = one.through ? `${one.text}, through ${one.through}` : one.text;
      broken.hidden = !one.problem; words.textContent = one.through && one.problem ? serverSays(one.problem) : one.problem ?? '';
      paper.hidden = !waits || Boolean(one.problem); old.hidden = !changed || !waits.was;
      if (!waits) return;
      why.textContent = changed ? `The certificate of ${one.name} changed. Did you renew it? If not, something may stand between Beeko and ${one.name}.` : `${one.name} made its certificate itself, so nobody else can say if it is the right one. Compare this once with what ${one.name} shows${plan?.id === 'proxmox' ? ' under your node, System, Certificates' : ''}.`;
      print.replaceChildren(...inPairs(waits.text)); old.lastChild.replaceChildren(...inPairs(waits.was ?? ''));
      agree.say(changed ? 'I renewed it' : 'It is the same');
    } };
  }
  async function remove() {
    const one = find();
    if (!one || !(await app.sure({ title: `Disconnect ${one.name}?`, text: `Beeko can no longer look there. Its ${key} is deleted from ${one.through ?? app.called({ whole: true })}.`, yes: 'Disconnect' }))) return;
    ending = true;
    const { ok, error } = await change({ id: one.id, remove: true }, (connections) => (connections.some((other) => other.id === one.id) ? null : { ok: true }));
    if (!ok) { ending = false; app.toast(error, { bad: true }); return show(); }
    app.toast('Disconnected.');
    if (app.places.top === 'machine') app.back();
  }
  function show() {
    if (ending) return;
    const one = find();
    if (!now) return area.show('new', fresh_);
    if (!one) return hub.state.last.connections && area.show('gone', () => el('p.soft', {}, 'This connection is no longer there.'));
    rename(one.name);
    area.show(`there ${now}`, () => (view = there()).el);
    view.fit(one);
  }
  place.keep(
    hub.follow(({ link }) => link, (link) => { if (link === 'online') hub.tell({ type: 'getConnections' }); }),
    hub.follow(({ last }) => last.connections, () => { const back = hope?.(all()); if (back) arrived(back.id); else show(); }),
    forget,
  );
  return place;
}
