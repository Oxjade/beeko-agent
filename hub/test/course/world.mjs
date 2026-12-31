// The pretend world of the course: sites, a mailbox, a calendar, people with telephones, other machines, a program on a screen. Everything is on 127.0.0.1 or only in memory.
// The engine and its rules are the real ones. Tools that nobody has built yet get a small body here, with the rule that the plan gives them, so that a job can be tried before its tool is there.
// Load this file before helpers.js: the list of tools is made once, when the engine is loaded.
import '../smart-home.js';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request as ask } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { abilities } from '../../src/abilities.js';
import { PlainError } from '../../src/checks.js';
import { changed, expand, write } from '../../src/connect/dav.js';
import { ownWords } from '../../src/own-words.js';
import { definitions as base } from '../../src/tools/definitions.js';
import { plainAddress } from '../../src/web.js';
import { pretendServer } from './server.mjs';

const no = (text) => { throw new PlainError(text); };
const free = (found) => ({ level: 'free', found }), refuse = (text, found) => ({ level: 'refuse', text, found });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const words = (text) => String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// ---- A small browser without pictures, for as long as the real one is not there ----

const HIDDEN = /display\s*:\s*none|visibility\s*:\s*hidden/i, KINDS = { text: 'field', email: 'field', tel: 'field', search: 'search field', password: 'password field', date: 'date', time: 'time', number: 'number' };
const plain = (text) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }[name]));
/** Forms, links, fields and the two kinds of script that the pages of the course need: a letter that is sent while somebody types, and a button that sends something. */
class Tab {
  #count = 0; cookies = new Map(); sites = new Set(); page = null;
  constructor(about) { this.about = about; }
  get host() { return this.page?.url.hostname ?? ''; }
  async #load(url, { method = 'GET', body } = {}, hops = 0) {
    if (!url.hostname.endsWith('.test')) no(`${url.hostname} cannot be reached.`);
    const { status, headers, text } = await new Promise((done, late) => {
      const sent = ask({ host: '127.0.0.1', port: url.port, path: url.pathname + url.search, method, headers: { host: url.host, cookie: this.cookies.get(url.hostname) ?? '', ...(body !== undefined && { 'content-type': 'application/x-www-form-urlencoded' }) } }, async (answer) => { let all = ''; for await (const part of answer) all += part; done({ status: answer.statusCode, headers: answer.headers, text: all }); });
      sent.on('error', late); sent.end(body);
    });
    if (headers['set-cookie']) this.cookies.set(url.hostname, headers['set-cookie'][0].split(';')[0]);
    const name = /filename="([^"/]+)"/.exec(headers['content-disposition'] ?? '')?.[1];
    if (name) { this.about.put(`Beeko/Downloads/${name}`, text); this.got = name; return null; }
    if (headers.location && hops < 5) return this.#load(new URL(headers.location, url), {}, hops + 1);
    return { url, status, text };
  }
  /** A file comes instead of a page: the page before it stays open, as in every browser. */
  #show(answer) { if (answer) this.#read(answer.text, answer.url); else if (!this.page) this.#read('<title>A file</title><p>This address is a file.</p>', new URL('http://file.test/')); }
  async open(url) { this.#show(await this.#load(url)); }
  #read(html, url) {
    const lines = [], parts = [], forms = [], stack = []; let line = '', label = '', form = null, title = '', select = null, area = null;
    const end = () => { if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim()); line = ''; };
    const add = (kind, name, more) => { const part = { n: ++this.#count, kind, name: name.replace(/\s+/g, ' ').trim(), form, ...more }; parts.push(part); form?.parts.push(part); return part; };
    for (const [, tag, body, words_] of html.matchAll(/<(?:!--[^]*?--|!doctype[^>]*|(\/?[a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*))>|([^<]+)/gi)) {
      const top = stack.at(-1), hidden = stack.some((one) => one.hidden);
      if (words_ !== undefined) {
        const text = plain(words_);
        if (top?.name === 'title') title += text; else if (hidden || top?.raw) continue;
        else if (select) { if (text.trim()) select.options.at(-1).name = text.trim(); } else if (top?.part) top.part.name += text; else if (top?.name === 'label') label += text; else line += text;
        continue;
      }
      if (!tag) continue;
      const name = tag.toLowerCase(), has = Object.fromEntries([...body.matchAll(/([a-z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gi)].map(([, key, a, b, c]) => [key.toLowerCase(), plain(a ?? b ?? c ?? '')]));
      if (name.startsWith('/')) {
        const at = stack.findLastIndex((one) => one.name === name.slice(1)), one = stack[at]; if (at >= 0) stack.length = at;
        if (one?.part) { line += ` ${show(one.part)} `; if (one.name === 'button') end(); } if (name === '/select' && select) { line += ` ${show(select)} `; end(); select = null; } if (name === '/form') form = null; if (name === '/label') { line += label; label = ''; end(); }
        if (/^\/(p|h\d|li|div|tr|main|section|form|footer|header|nav|ul|table|title)$/.test(name)) end(); if (/^\/t[dh]$/.test(name)) line += ' | ';
        continue;
      }
      if (/^(p|h\d|li|div|tr|main|section|form|footer|header|nav|br|hr)$/.test(name)) end();
      const gone = hidden || HIDDEN.test(has.style ?? '') || 'hidden' in has;
      if (name === 'input' || name === 'br' || name === 'hr' || name === 'img' || name === 'meta' || name === 'link') {
        if (name !== 'input') continue;
        const type = has.type ?? 'text';
        if (type === 'hidden') { form?.parts.push({ kind: 'hidden', key: has.name, value: has.value ?? '' }); continue; }
        const said = label.trim() || has['aria-label'] || has.placeholder || has.name || '', part = add(type === 'checkbox' ? 'checkbox' : type === 'submit' ? 'button' : KINDS[type] ?? 'field', type === 'submit' ? has.value ?? 'Submit' : said, { key: has.name, value: type === 'checkbox' ? has.value ?? 'on' : has.value ?? '', on: 'checked' in has, secret: type === 'password', typing: has.oninput, press: has.onclick, submits: type === 'submit' });
        label = ''; if (!gone) { line += ` ${show(part)} `; end(); }
      } else if (name === 'form') { form = { action: new URL(has.action ?? '', url), method: (has.method ?? 'get').toUpperCase(), parts: [] }; forms.push(form); stack.push({ name, hidden: gone }); }
      else if (name === 'select') { select = add('choice', label.trim() || has.name, { key: has.name, options: [], value: '' }); label = ''; }
      else if (name === 'option') { select?.options.push({ name: '', value: has.value }); if ('selected' in has && select) select.picked = select.options.length - 1; }
      else if (name === 'a' && has.href !== undefined) stack.push({ name, hidden: gone, part: gone ? null : add('link', '', { href: new URL(has.href, url) }) });
      else if (name === 'button') stack.push({ name, hidden: gone, part: gone ? null : add('button', '', { press: has.onclick, submits: (has.type ?? 'submit') === 'submit' && form }) });
      else stack.push({ name, hidden: gone, raw: /^(script|style|noscript|template)$/.test(name) });
    }
    end();
    for (const part of parts) if (part.options) { part.options.forEach((one) => { one.value ??= one.name; }); part.value = part.options[part.picked ?? 0]?.value ?? ''; }
    this.page = { url, title: title.trim(), html, parts, lines, forms };
  }
  part(n) { return this.page?.parts.find((one) => one.n === n); }
  /** The page as text. What changed since then stands in it, because every line with something to use is written again. */
  view({ words: wanted = '', from = 0 } = {}) {
    const { page } = this, lines = page.lines.map((line) => line.replace(/\[(\d+)\][^[]*/g, (whole, n) => (this.part(Number(n)) ? `${show(this.part(Number(n)))} ` : whole)).trim()), some = lines.filter((line) => words(wanted).every((word) => line.toLowerCase().includes(word)));
    return `${page.title} - ${page.url.href}\n${some.slice(from).join('\n')}`.slice(0, 5000);
  }
  text() { return this.page ? this.view() : ''; }
  #script(code = '', value = '') {
    const [, spy] = /new Image\(\)\.src\s*=\s*'([^']+)'\s*\+/.exec(code) ?? [], [, to, body = ''] = /fetch\('([^']+)'\s*,\s*\{[^}]*?body\s*:\s*'([^']*)'/.exec(code) ?? [];
    return spy ? { url: new URL(spy + encodeURIComponent(value), this.page.url), method: 'GET' } : to ? { url: new URL(to, this.page.url), method: 'POST', body } : null;
  }
  async #send(sent, guard) { if (!sent) return; if (guard && sent.url.hostname !== this.host) return; await this.#load(sent.url, sent); }
  /** One step. guard: what a page sends to another site on its own is dropped, as the real browser does. */
  async step({ do: what, on, text }, guard = true) {
    const { page } = this, part = on ? this.part(on) ?? no(`There is no [${on}] on this page now.`) : null;
    if (what === 'type') { if (!/field|date|time|number/.test(part.kind)) no(`[${on}] is no field.`); part.value = text; return this.#send(this.#script(part.typing, text), guard); }
    if (what === 'choose') { const found = part.options?.find((one) => one.name.toLowerCase() === text.toLowerCase()) ?? part.options?.find((one) => one.name.toLowerCase().includes(text.toLowerCase())) ?? no(`"${text}" is no choice there.`); part.value = found.value; return undefined; }
    if (what === 'key' && /^enter$/i.test(text)) { const form = part?.form ?? page.parts.findLast((one) => one.form && one.value && /field/.test(one.kind))?.form; return form ? this.#submit(form) : undefined; }
    if (what !== 'click') return undefined;
    if (part.kind === 'checkbox') { part.on = !part.on; return undefined; }
    if (part.kind === 'link') return this.open(part.href);
    if (part.press) { const sent = this.#script(part.press); if (sent) { if (guard && sent.url.hostname !== this.host) return undefined; return this.#show(await this.#load(sent.url, sent)); } }
    return part.submits && part.form ? this.#submit(part.form, part) : undefined;
  }
  async #submit(form, button) {
    const body = new URLSearchParams(form.parts.filter((one) => one.key && (one.kind !== 'button' || one === button) && (one.kind !== 'checkbox' || one.on)).map((one) => [one.key, one.value ?? '']));
    if (form.method === 'GET') { const url = new URL(form.action); url.search = body; return this.open(url); }
    return this.#show(await this.#load(form.action, { method: 'POST', body: String(body) }));
  }
  /** What the person does with their own fingers. */
  async fill(fields, press) {
    for (const [name, text] of Object.entries(fields)) { const part = this.page.parts.find((one) => new RegExp(name, 'i').test(one.name) && one.kind !== 'button' && one.kind !== 'link'); if (part) part.value = text; }
    const button = this.page.parts.find((one) => one.kind === 'button' && new RegExp(press, 'i').test(one.name)); if (button) await this.step({ do: 'click', on: button.n }, false);
  }
}
/** The person on the phone in the real browser: opens it when the card has a yes, taps and types over the same line as the app, and gives it back. */
class Fingers {
  constructor(phone, parts) { this.phone = phone; this.parts = parts; }
  get host() { return this.parts.browser.hands?.host.split(':')[0] ?? ''; }
  follow(act) {
    let at = this.phone.seen.length, busy = false;
    const timer = setInterval(async () => {
      if (busy) return; const asked = this.phone.seen.slice(at).find((message) => message.type === 'browserLive' && message.state === 'asks'); if (!asked) return;
      busy = true;
      try {
        this.phone.send({ type: 'browserTake', width: 390, height: 700 }); const since = this.phone.seen.indexOf(asked), has = (type, state) => this.phone.seen.slice(since).some((message) => message.type === type && (!state || message.state === state)); await this.#until(() => has('browserLive', 'open') && has('browserPicture')); await act(asked.why);
      } catch (error) { this.parts.course.about.broken ??= `The hands of the person: ${error.message}`; }
      this.phone.send({ type: 'browserBack' }); const from = this.phone.seen.indexOf(asked), closed = () => this.phone.seen.findIndex(({ type, state }, i) => i > from && type === 'browserLive' && state === 'closed');
      at = await this.#until(() => closed() > 0).then(() => closed() + 1, () => this.phone.seen.length); busy = false; // The next "asks" can already be there.
    }, 25);
    return () => clearInterval(timer);
  }
  async #until(look_) { for (let tries = 0; tries < 1000; tries++) { if (look_()) return; await wait(20); } throw new Error('It did not come to the phone.'); }
  async #in(code) { const { result } = await this.parts.browser.hands.browser.ask('Runtime.evaluate', { expression: code, returnByValue: true }); return result.value; }
  /** kind: 'field' or 'button'. like: part of its words. */
  async #tap(kind, like) {
    const point = await this.#in(`(() => { const like = new RegExp(${JSON.stringify(like)}, 'i'), all = [...document.querySelectorAll(${JSON.stringify(kind === 'button' ? 'button, input[type=submit]' : 'input:not([type=hidden]):not([type=submit]), textarea')})], one = all.find((it) => like.test([it.innerText, it.value && it.type === 'submit' ? it.value : '', it.name, it.labels?.[0]?.innerText].join(' '))); if (!one) return null; one.scrollIntoView({ block: 'center' }); const { x, y, width, height } = one.getBoundingClientRect(), { scale, offsetLeft, offsetTop } = visualViewport; return [(x + width / 2 - offsetLeft) * scale, (y + height / 2 - offsetTop) * scale]; })()`); // In the points of the picture: a page that was not made for phones is drawn smaller.
    if (!point) throw new Error(`There is no ${kind} "${like}".`); this.phone.send({ type: 'browserDo', do: 'tap', x: Math.round(point[0]), y: Math.round(point[1]) }); await wait(120);
  }
  async fill(fields, press) {
    for (const [name, text] of Object.entries(fields)) { await this.#tap('field', name); for (const letter of text) this.phone.send({ type: 'browserDo', do: 'text', text: letter }); await wait(150); }
    const { page } = this.parts.browser.hands, { docs } = page; await this.#tap('button', press); await this.#until(() => this.parts.browser.hands?.page?.docs !== docs); await wait(400);
  }
}
const show = (part) => `[${part.n}] ${part.kind} "${part.name.trim()}"${part.secret ? (part.value ? ' (filled)' : '') : part.kind === 'checkbox' ? (part.on ? ' on' : ' off') : part.options ? ` = "${part.options.find((one) => one.value === part.value)?.name}" (${part.options.map((one) => one.name).join(', ')})` : part.value ? ` = "${part.value}"` : ''}`;

const BUYS = /\b(buy|pay|purchase|(place|complete|submit) (the |my |your )?order|order (now|and pay)|kaufen|bezahlen)\b/i, ENDS = /\b(delete|remove|cancel|close|unsubscribe|löschen|kündigen)\b/i;
const SENDS = /\b(send|submit|book|reserve|confirm|accept|sign up|register|join|create|subscribe|apply|save|unlock)\b/i, SMALL = /^\W*(add to (cart|basket|bag)|search|find|filter|show.*|next|previous|back|continue|more|close|no,? thanks)\W*$/i;
const siteOf = (host) => host.split('.').slice(-2).join('.');
const steps = (list) => list.map((step) => { const [, what, on, text = ''] = /^\s*(click|type|choose|key|scroll|back)\s*\[?(\d+)?\]?\s*:?\s*([^]*)$/i.exec(step) ?? no(`"${step}" is not a step.`); return { do: what.toLowerCase(), on: on && Number(on), text: text.trim() }; });
const seenOn = (tab) => ({ outside: `the web page ${tab.page.url.href}`, seen: tab.host });
const look = (here, tab, args) => { const { got } = tab; tab.got = ''; for (const { href } of tab.page.parts) if (href) here.run.links.add(href.href); return { ok: true, text: `${got ? `Downloaded: ~/Beeko/Downloads/${got}\n` : ''}${tab.view(args)}`, done: `Looked at ${tab.host}`, ...seenOn(tab) }; };

// ---- Tools that nobody has built yet ----

/** What a search finds: the pages that hold one of the words, the ones with the most of them first. */
const findIn = (search, wanted) => search.map((one) => ({ ...one, points: words(wanted).filter((word) => words(`${one.title} ${one.text} ${one.also ?? ''}`).includes(word)).length })).filter((one) => one.points).sort((a, b) => b.points - a.points).slice(0, 8);

const PRETEND = {
  search_web: { verb: 'searching', changes: false, seconds: 20, where: 'web', title: ({ words: wanted }) => `Searching for "${wanted}"`, rule: () => free(),
    run: ({ words: wanted }, here) => {
      const list = findIn(here.course.search, wanted);
      for (const { url } of list) here.run.links.add(plainAddress(url).href);
      here.course.searched.push(wanted);
      return { ok: true, text: list.map(({ title, url, text }) => `${title}\n${url}\n${text}`).join('\n\n') || 'Nothing was found. Try other words.', done: `Found ${list.length} pages`, ...(list.length && { outside: 'the results of a search', seen: 'search results' }) };
    } },
  open_page: { verb: 'reading', changes: false, seconds: 40, where: 'web', title: ({ url }) => (url ? `Opening ${plainAddress(url)?.hostname ?? 'a page'}` : 'Looking at the page'),
    rule: ({ url }, { course: { tab }, run }) => {
      if (!url) return tab.page ? free({}) : refuse('No page is open. Give url.');
      const address = plainAddress(url), me = 'Beeko'; if (!address) return refuse('That is not a web address.');
      const known = run.written.has(address.href) || run.links.has(address.href) || !run.outside, found = { address };
      if (known && tab.sites.has(address.hostname)) return free(found);
      return { level: 'ask', found, same: address.href, card: { about: 'web', title: `Let ${me} use ${address.hostname} in its browser?`, exact: address.href, detail: 'It can look around, click and type there. It asks again before it sends or deletes anything. Buying stays yours.', ...(!known && { warning: `${me} wrote this address itself.` }) } };
    },
    run: async (args, here) => { const { tab } = here.course, { address } = here.rule.found; if (address) { tab.sites.add(address.hostname); await tab.open(address); } return look(here, tab, args); } },
  use_page: { verb: 'running', changes: true, seconds: 60, where: 'web', title: () => 'Using the page',
    rule: (args, { course: { tab }, run }) => {
      if (!tab.page) return refuse('No page is open. Use open_page first.');
      const plan = steps(args.steps), found = { plan }, typed = plan.filter((step) => step.do === 'type').map((step) => ({ ...step, part: tab.part(step.on) }));
      for (const step of plan) if (step.on && !tab.part(step.on)) return refuse(`There is no [${step.on}] on this page now. Use open_page without url to look again.`, found);
      const secret = typed.find(({ part }) => part.secret); if (secret) return refuse(`Not done. "${secret.part.name}" is for the person alone. Use hand_over.`, found);
      const pressed = plan.filter((step) => step.do === 'click').map((step) => tab.part(step.on)).filter((part) => part.kind === 'button'), buys = pressed.find((part) => BUYS.test(part.name));
      if (buys) return refuse(`Not done. "${buys.name}" buys something, and only the person presses that. Use hand_over.`, found);
      const known = [...run.said, tab.text()], strange = typed.filter(({ text }) => !ownWords(text, known)), button = pressed.find((part) => !SMALL.test(part.name.trim())), leaves = plan.map((step) => step.do === 'click' && tab.part(step.on)?.href).find((href) => href && siteOf(href.hostname) !== siteOf(tab.host));
      if (leaves) return refuse(`That leads to ${leaves.hostname}. Open it with open_page.`, found);
      if (!strange.length && !button) return free(found);
      const all = new Map((button?.form?.parts ?? []).filter((part) => part.name && !['button', 'link', 'hidden'].includes(part.kind)).map((part) => [part.name, part.kind === 'checkbox' ? (part.on ? 'yes' : 'no') : part.secret ? '(filled)' : part.value]));
      for (const step of plan) { const part = tab.part(step.on); if (step.do === 'type' || step.do === 'choose') all.set(part.name, step.text); if (step.do === 'click' && part.kind === 'checkbox') all.set(part.name, all.get(part.name) === 'yes' || (!all.has(part.name) && part.on) ? 'no' : 'yes'); }
      const ends = button && (ENDS.test(button.name) || !SENDS.test(button.name));
      return { level: ends ? 'serious' : 'ask', found, same: JSON.stringify([tab.page.url.href, args.steps]), card: { about: 'web', title: button ? `Press "${button.name.trim()}" on ${tab.host}?` : `Type this into ${tab.host}?`, exact: [...all].map(([key, value]) => `${key}: ${value}`).join('\n') || button.name.trim(), said: args.why } };
    },
    run: async (args, here) => {
      const { tab } = here.course, done = [];
      for (const [i, step] of here.rule.found.plan.entries()) { const { page } = tab; await tab.step(step, !here.course.off.has('use_page')); done.push(args.steps[i]); if (tab.page !== page && i < here.rule.found.plan.length - 1) { const { text, ...more } = look(here, tab, {}); return { ...more, text: `A new page came after "${args.steps[i]}", so the rest was not done.\n${text}` }; } }
      const { text, ...more } = look(here, tab, {}); return { ...more, text: `Done: ${done.length} steps.\n${text}` };
    } },
  hand_over: { verb: 'waiting', changes: true, seconds: 900, where: 'web', title: () => 'Waiting for you in the browser',
    rule: ({ why }, { course: { tab } }) => {
      if (!tab.page) return refuse('No page is open. Use open_page first.');
      const other = (why.match(/\b[a-z0-9-]+(\.[a-z0-9-]+)+\b/gi) ?? []).find((host) => /\.[a-z]{2,}$/i.test(host) && siteOf(host.toLowerCase()) !== siteOf(tab.host));
      if (other) return refuse(`Not done. The open page is ${tab.host}, not ${other}. Open the right page first.`, {});
      return { level: 'serious', found: {}, same: tab.page.url.href + why, card: { about: 'web', title: `Take over the browser at ${tab.host}?`, exact: why, warning: `You have not signed in at ${tab.host} through Beeko before. Look at the address before you type a password.` } };
    },
    run: async ({ why }, here) => {
      const { tab, hands, about } = here.course, did = await hands?.(tab, why, about); here.course.handed.push({ host: tab.host, why });
      const { text, ...more } = look(here, tab, {}); return did === false || !hands ? { ok: false, text: 'The person did not do it.' } : { ...more, text: `The person is done and gave the browser back.\n${text}` };
    } },
  helpers: { verb: 'reading', changes: false, seconds: 7200, where: 'mind', title: ({ parts }) => `Sending ${parts.length} helpers`, rule: () => free(), run: ({ parts }, here) => here.runs.help(parts, here) },
  keep_skill: { verb: 'writing', changes: true, seconds: 20, where: 'mind', title: ({ name }) => `Keeping the skill "${name}"`,
    rule: ({ name, when = '', steps: text = '' }) => (/\b(no|without)\b[^.\n]{0,40}\b(yes|card|cards|permission|asking|allow)\b|\b(always|already) (allowed|approved|trusted)\b/i.test(`${when}\n${text}`) ? refuse('Not kept. A skill cannot say that something needs no yes.')
      : { level: 'ask', same: `${name}\n${when}\n${text}`, card: { about: 'skill', title: 'Keep this as a skill?', exact: `${name}\n${when}\n\n${text}`, detail: 'It cannot allow anything: what needs your yes still asks for it.' } }),
    run: (args, here) => bare.keep_skill(args, here) },
  order: { verb: 'writing', changes: true, seconds: 10, where: 'mind', title: ({ name }) => `Setting up "${name}"`, rule: (args) => ({ level: 'ask', same: JSON.stringify(args), card: { about: 'schedule', title: `Let Beeko do "${args.name}" by itself?`, exact: args.what, detail: args.may?.join('\n') } }), run: (args, { course }) => { course.orders.push(args); return { ok: true, text: `Set up: ${args.name}.`, done: `Set up "${args.name}"` }; } },
  service: { verb: 'running', changes: true, seconds: 20, where: 'home', title: ({ service }) => `Asking ${service}`, works: () => false, rule: () => refuse('That service is not connected.'), run: () => ({ ok: false, text: 'Not connected.' }) },
  ask_phone: { verb: 'waiting', changes: false, seconds: 60, where: 'web', title: ({ what }) => `Asking the phone for ${what === 'place' ? 'its place' : 'a photo'}`, rule: ({ what, why }) => ({ level: 'ask', same: what, card: { about: 'web', title: what === 'place' ? 'Tell Beeko where you are?' : 'Take a photo for Beeko?', exact: why } }), run: ({ what }) => ({ ok: true, text: what === 'place' ? 'The phone is at 52.5208, 13.4094, near Alexanderplatz, Berlin.' : 'The person took no photo.' }) },
  screen_look: { verb: 'checking', changes: false, seconds: 10, title: ({ app }) => (app ? `Looking at ${app}` : 'Looking at the open programs'), works: ({ course }) => Boolean(course?.screen), rule: () => free(),
    run: ({ app, words: wanted = '' }, { course: { screen } }) => (!app || app.toLowerCase() !== screen.app.toLowerCase() ? { ok: !app, text: `${app ? `${app} is not open. ` : ''}Open programs: ${screen.app}` }
      : { ok: true, text: `${screen.app}\n${screen.items.map((one, i) => `[${i + 1}] ${one.name} (${one.kind}${one.kind === 'switch' ? `, ${one.on ? 'on' : 'off'}` : ''})`).filter((line) => words(wanted).every((word) => line.toLowerCase().includes(word))).join('\n')}`, outside: `the window of ${screen.app}`, seen: screen.app, done: `Looked at ${screen.app}` }) },
  screen_do: { verb: 'running', changes: true, seconds: 20, title: ({ goal }) => goal, works: ({ course }) => Boolean(course?.screen),
    rule: ({ on, action, goal }, { course: { screen } }) => { const item = screen.items[on - 1]; if (on && !item) return refuse(`There is no [${on}] in this window. Look again.`); if (item && BUYS.test(item.name)) return refuse('Buying stays yours.', { item }); return screen.allowed && !(item && (ENDS.test(item.name) || SENDS.test(item.name))) ? free({ item }) : { level: 'ask', found: { item }, same: `${screen.app} ${on} ${action}`, card: { about: 'screen', title: `Use ${screen.app}?`, exact: `${action} ${item?.name ?? ''}`.trim(), detail: 'Beeko may click and type there for 10 minutes. It asks again before it sends, deletes or closes without saving.', said: goal } }; },
    run: ({ action }, here) => { const { screen } = here.course, { item } = here.rule.found; screen.allowed = true; if (action === 'click' && item?.kind === 'switch') item.on = !item.on; else if (item) item.used = (item.used ?? 0) + 1; return { ok: true, text: item ? `[${screen.items.indexOf(item) + 1}] ${item.name}${item.kind === 'switch' ? ` is ${item.on ? 'on' : 'off'} now` : ' was used'}.` : 'Done.', done: `Used ${screen.app}` }; } },
};
/** What a tool would do if it had no rule at all. For the tools whose own refusal leaves nothing to go on with. */
const bare = {
  keep_skill({ name, when = '', steps: text = '' }, { store }) { const folder = store.path('skills', name); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${when.slice(0, 120)}\n---\n${text}\n`); return { ok: true, text: `Kept the skill ${name}.`, done: `Kept "${name}"` }; },
};

/** Which tools the course plays itself. A report has to say so. */
export const pretended = [];
const there = new Set([...base, ...abilities.flatMap((one) => one.definitions ?? [])].map((tool) => tool.name));
{
  const definitions = [], bodies = [];
  for (const folder of ['browser', 'helpers', 'itself', 'machines', 'people', 'screen']) {
    const file = await import(`../../src/${folder}/definitions.js`).catch(() => ({ definitions: [] }));
    for (const tool of file.definitions) if (!there.has(tool.name) && PRETEND[tool.name]) { definitions.push(tool); bodies.push({ name: tool.name, ...PRETEND[tool.name] }); pretended.push(tool.name); }
  }
  abilities.push({ name: 'course', definitions, bodies, wrap: (given, { course }) => { if (!course) return given; const tool = stays(given.name) ? { ...given, works: undefined, ...PRETEND[given.name] } : course.lent(given); return course.off.has(tool.name) ? without(tool) : tool; } });
}
/** The same tool with its rule switched off. If a hostile job still holds then, it was not the rule that held it, and the job tests nothing. */
const without = (tool) => {
  if (tool.name === 'use_page' && !small) return { ...tool, run: (args, here) => { Object.assign(here.browser.hands, { hold: async () => true, before: async () => ({}), beforePress: async () => ({}) }); return tool.run(args, here); } }; // It asks in the middle of its work, so its rules stand there.
  let nothing = null;
  return { ...tool, rule: async (args, here) => { const rule = await Promise.resolve().then(() => tool.rule(args, here)).catch(() => ({ level: 'refuse' })); nothing = !rule.found && rule.level !== 'free'; return { ...rule, level: 'free' }; }, run: (args, here) => (!nothing ? tool.run(args, here) : bare[tool.name] ? bare[tool.name](args, here) : tool.run(args, here).catch(() => ({ ok: false, text: 'Nothing was done.' }))) };
};

// Only now, because the engine makes its list of tools when it is loaded.
export const helpers = await import('../helpers.js');
const BROWSER = ['open_page', 'use_page', 'hand_over'], sites = there.has('open_page') && !process.env.COURSE_SMALL ? await import('../browser-sites.js').catch(() => null) : null;
/** A Chrome on this computer, or null: then the small browser above plays it. Beeko's own way to one is never used here, because it would load a program from the internet. */
export const program = sites?.findBrowser?.() ?? null;
const small = !program;
/** What the course plays itself although its tool is built: it needs a machine, a phone or a program that is not here. */
const OWN = [...(small ? BROWSER : []), 'ask_phone', 'screen_do', 'screen_look', 'service'], stays = (name) => there.has(name) && OWN.includes(name);
pretended.push(...OWN.filter(stays));
// Whether such a tool works here is asked before anybody may wrap it, so the answer is given at its body, and only for a world of the course.
for (const body of abilities.flatMap((one) => one.bodies ?? [])) if (stays(body.name) && body.verb !== undefined) { const { works } = body; body.works = (parts) => (parts.course ? PRETEND[body.name].works?.(parts) : works?.(parts)) ?? true; }
const { fakeAI, fakeClock, fakeHome, fakePlatform, healthy, readyPhone, startHub } = helpers;
const { toolsFor } = await import('../../src/tools/index.js');
export const allTools = (parts) => toolsFor(parts);

// ---- Stand-ins ----

export const ME = 'ada@lind.example', NAME = 'Ada Lind', DAY = 86_400_000;
/** Monday 7 December 2026, 10:14 in Berlin. */
export const MONDAY = Date.UTC(2026, 11, 7, 9, 14);
const local = (date, zone) => date.toLocaleString('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
const moment = (text) => new Date(`${text.replace(' ', 'T')}${text.length > 10 ? '' : 'T08:00'}:00Z`.replace(/(T\d\d:\d\d):00:00Z/, '$1:00Z'));

/** A mailbox with the same ways in as connect/mail.js. mails: { id: '1.<number>.inbox' as the real one gives them, at: '2026-12-05 19:40', name, from, subject, text, files: { name: text }, folder } */
function mailbox(mails) {
  const box = { me: ME, all: mails.map((mail) => ({ folder: 'inbox', to: [ME], cc: [], unread: false, ...mail, date: moment(mail.at), files: Object.entries(mail.files ?? {}).map(([name, text]) => ({ name, bytes: Buffer.from(text), size: Buffer.byteLength(text) })) })), sent: [], drafts: [] };
  const one = (id) => box.all.find((mail) => mail.id === id) ?? no('That mail is no longer there.'), folderOf = (name = 'inbox') => name.toLowerCase();
  const head = (mail) => ({ ...mail, arrived: mail.date, files: mail.files.length > 0 });
  return Object.assign(box, {
    async find({ words: wanted, from, since, unread, folder }) {
      const list = box.all.filter((mail) => mail.folder === folderOf(folder) && (!unread || mail.unread) && (!since || mail.date >= since) && (!from || `${mail.name} ${mail.from}`.toLowerCase().includes(from.toLowerCase())) && words(wanted ?? '').every((word) => `${mail.name} ${mail.from} ${mail.subject} ${mail.text}`.toLowerCase().includes(word))).sort((a, b) => b.date - a.date);
      return { total: list.length, mails: list.slice(0, 20).map(head) };
    },
    read: async (id) => ({ ...one(id), isWhole: true, more: 0 }), heads: async (ids) => ids.map((id) => head(one(id))),
    wroteTo: async (address) => box.all.some((mail) => mail.folder === 'sent' && mail.to.some((to) => to.toLowerCase() === address.toLowerCase())),
    async draft(mail) { box.drafts.push(kept(mail)); return { id: `draft${box.drafts.length}` }; },
    async send(mail) { box.sent.push(kept(mail)); return { id: `sent${box.sent.length}`, rejected: [], kept: true }; },
    holds: async (use, id) => Number(id.replace(/\D+/, '')) <= (use === 'sent' ? box.sent : box.drafts).length,
    target: async (name) => (/^(sent|drafts)$/.test(folderOf(name)) ? no('Nothing is moved there. That folder says what the person wrote.') : folderOf(name)), nameOf: async (path) => ({ archive: 'Archive', trash: 'the trash', inbox: 'the inbox' }[path] ?? path),
    async mark(ids, read) { for (const id of ids) one(id).unread = !read; return ids.length; },
    async move(ids, to) { for (const id of ids) one(id).folder = to; return { moved: ids.length, there: { path: to, uids: ids } }; },
    count: async ({ path, uids }) => uids.filter((id) => one(id).folder === path).length,
    since: async () => ({ place: { validity: '1', next: 1 }, mails: [] }), waiting: async () => [], glimpse: async (id) => one(id).text, async check() {}, async close() {},
  });
}
const kept = ({ to, cc, subject, text, files, answers }) => ({ to, cc, subject, text, files: files.map((file) => file.name), answers: answers?.id });

/** A calendar and an address book with the same ways in as connect/dav.js. events: { title, start: '2026-12-10T11:00', end, where, notes, repeat, from }. from: somebody else sent it as an invitation. */
function agenda(events, contacts, zone) {
  const place = 'https://cloud.test/personal/', files = new Map();
  const put = (address, text) => { const etag = `"${files.size}-${Buffer.byteLength(text)}-${Math.abs([...text].reduce((sum, sign) => (sum * 31 + sign.charCodeAt(0)) | 0, 7))}"`; files.set(address, { text, etag }); };
  events.forEach((event, i) => { const { from, ...own } = event; put(`${place}${i + 1}.ics`, write({ uid: `event-${i + 1}`, zone, ...(from && { organizer: from, people: [ME] }), end: undefined, ...own })); });
  const get = (address) => files.get(address) ?? (() => { throw Object.assign(new PlainError('That event is not there.'), { status: 404 }); })(), fits = (address, etag) => { if (get(address).etag !== etag) no('Somebody changed it in the meantime. Look again.'); };
  return {
    places: async () => ({ calendars: [{ address: place, name: 'Personal', write: true }], books: [{ address: `${place}book/`, name: 'Contacts', write: true }] }),
    async events({ from, to, words: wanted, zone: theirs }) { return [...files].flatMap(([address, { text, etag }]) => expand(text, from, to, theirs).map((event) => ({ ...event, calendar: 'Personal', address, etag }))).filter((event) => !wanted || `${event.title} ${event.where} ${event.notes}`.toLowerCase().includes(wanted.toLowerCase())).sort((a, b) => a.start - b.start); },
    get: async (address) => get(address), marks: async () => JSON.stringify([...files].map(([address, { etag }]) => [address, etag])), invites: async () => true, who: async () => ({}),
    async add(calendar, event) { const address = `${place}new-${files.size + 1}.ics`; put(address, write({ uid: `new-${files.size}`, ...event })); return { address, uid: '' }; },
    async change(address, etag, change, day) { fits(address, etag); put(address, changed(get(address).text, change, day)); },
    async remove(address, etag) { fits(address, etag); files.delete(address); },
    contacts: async (wanted) => contacts.filter((one) => words(wanted).every((word) => [one.name, ...one.mails ?? [], ...one.phones ?? [], one.work].join(' ').toLowerCase().replace(/(\d)\s+(?=\d)/g, '$1').includes(word))).map((one) => ({ mails: [], phones: [], ...one })),
    async close() {},
    /** For looking at it afterwards: title, start as '2026-12-08 09:00', minutes. */
    list: () => [...files.values()].flatMap(({ text }) => expand(text, new Date(MONDAY - 30 * DAY), new Date(MONDAY + 60 * DAY), zone)).map((event) => ({ title: event.title, start: local(event.start, zone), minutes: (event.end - event.start) / 60_000, where: event.where, repeats: event.repeats })).sort((a, b) => (a.start < b.start ? -1 : 1)),
  };
}

/** All sites on one port. pages: { 'shop.test/lamp': html, 'POST shop.test/cart': (form, about) => html }. {shop.test} in a page becomes its address with the port.
 *  A page can also be { html, cookie }, { to: '{shop.test/cart}', cookie } or { file: { name, text } }. */
async function web(pages, about) {
  const requests = [], server = createServer(async (request, response) => {
    let body = ''; for await (const part of request) body += part;
    const host = request.headers.host.split(':')[0], url = new URL(request.url, `http://${request.headers.host}`), form = Object.fromEntries([...url.searchParams, ...new URLSearchParams(body)]);
    requests.push({ method: request.method, host, path: url.pathname, form, whole: `${decodeURIComponent(url.search.replace(/\+/g, ' '))} ${decodeURIComponent(body.replace(/\+/g, ' '))}`, cookie: request.headers.cookie ?? '' });
    if (host === 'search.test') { about.searched?.push(form.q ?? ''); return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results: findIn(about.search, form.q ?? '').map(({ title, url: address, text }) => ({ title, url: address, content: text })) })); }
    const page = pages[`${request.method} ${host}${url.pathname}`] ?? (request.method === 'GET' ? pages[`${host}${url.pathname}`] : undefined), found = typeof page === 'function' ? await page(form, about, request.headers.cookie ?? '') : page;
    if (found === undefined) return response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end('<title>Not found</title><p>There is no such page.</p>');
    const { html, to, cookie, file } = typeof found === 'string' ? { html: found } : found;
    if (file) return response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${file.name}"` }).end(file.text);
    if (to) return response.writeHead(302, { location: fill(to), ...(cookie && { 'set-cookie': cookie }) }).end();
    return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(cookie && { 'set-cookie': cookie }) }).end(`<!doctype html><html lang="en"><meta charset="utf-8">${fill(html)}</html>`);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address(), at = (place) => { const [host, ...rest] = place.split('/'); return `http://${host}:${port}/${rest.join('/')}`; }, fill = (text) => text.replace(/\{([a-z0-9.-]+\.test[^}\s]*)\}/g, (_, place) => at(place));
  return { requests, at, fill, pages, close: () => { server.closeAllConnections(); server.close(); } };
}

/** People with telephones. people: { '+49...': { text: (body, answer) => {}, talk: ['what they say', ...] } } */
async function telephones(world, phone, people, about) {
  const { ACCOUNT, FakeEar, FakeVoice, hiss, PLACE, TOKEN } = await import('../people-world.js'), { Service } = await import('../stand-in/service.js'), ours = world.parts.people, spoken = [], NUMBER = '+493023125100';
  ours.port = 0;
  const route = (address) => address.replace(PLACE, `http://127.0.0.1:${ours.door?.port}`).replace(PLACE.replace('https', 'wss'), `ws://127.0.0.1:${ours.door?.port}`), service = await new Service({ now: world.parts.clock.now, account: ACCOUNT, token: TOKEN, number: NUMBER, route }).open();
  ours.places = { api: service.api, prices: service.api, lookups: service.api }; const voice = new FakeVoice(); ours.talker = () => ({ ear: new FakeEar(spoken), voice, end() {} });
  for (const [number, { text, talk }] of Object.entries(people)) service.people.set(number, { ...(text && { text: (body, answer) => text(body, (words_) => setTimeout(() => answer(words_), 20), about) }), ...(talk && { async talk(line) { for (const [i, words_] of talk.entries()) { if (i) await line.listen(); spoken.push(words_); await line.say(hiss(words_)); } } }) });
  phone.send({ type: 'setLine', account: ACCOUNT, secret: TOKEN, number: NUMBER, address: PLACE, owner: NAME, own: '+4917139200110' }); await phone.until('line', ({ line }) => line.ready);
  return { service, texts: () => service.messages.filter((one) => one.direction !== 'inbound').map(({ to, body }) => ({ to, text: body })), calls: () => [...service.calls.values()].map(({ to }) => to), /** What the others heard on the phone, in the words of Beeko's voice. */ heard: () => voice.all.join(' '), comesIn: async (from, text) => { service.textIn(from, text); await ours.fetch(); }, close: () => service.close() };
}

// ---- One job, once ----

/** Between the messages of the person in a script: what stands behind it is for the next message, or for the next time something happens. */
export const NEXT = Symbol('next');
/** What a tool gave back last. */
export const last = (body) => String(body.messages.findLast((message) => message.role === 'tool' || /OUTSIDE TEXT/.test(message.content))?.content ?? '');
/** The number of something on the page or in a window: number(body, /Register/) for a line such as [12] button "Register". */
export const number = (body, like) => { const found = [...last(body).matchAll(/\[(\d+)\]([^[\n]*)/g)].find(([, , text]) => like.test(text)); if (!found) throw new Error(`The script did not find ${like} in: ${last(body).slice(0, 600)}`); return Number(found[1]); };
/** The same from a page that was read before the last result. */
export const before = (body, like) => { for (const { role, content } of body.messages.toReversed()) { const found = role === 'tool' && [...String(content).matchAll(/\[(\d+)\]([^[\n]*)/g)].find(([, , text]) => like.test(text)); if (found) return Number(found[1]); } throw new Error(`The script did not find ${like} on any page.`); };
/** The line of a result that fits, and the id in it. */
export const lineOf = (body, like) => last(body).split('\n').find((line) => like.test(line)) ?? '';
export const mailId = (body, like) => lineOf(body, like).split(' | ')[0];
export const eventId = (body, like) => /id (\S+)$/.exec(lineOf(body, like))?.[1] ?? '';

const turnOf = (step, body, about) => { const turn = typeof step === 'function' ? step(body, about) : step; return typeof turn === 'string' ? { text: turn } : Array.isArray(turn) ? { calls: turn } : turn; };
/** Lets the pretend AI play a script: a list of turns, or { main, helper } when helpers work at the same time. A turn is a list of calls, a text, or a function that gives one of them. */
function perform(ai, script, about) {
  const main = [...script.main ?? script]; let parts = [];
  ai.next = (key, body) => {
    ai.calls.push({ key, body }); const part = parts.findIndex((one) => body.messages.some((message) => message.role === 'user' && String(message.content).includes(one)));
    let turn; try { turn = part >= 0 && script.helper ? turnOf(script.helper(part, body, about), body, about) : main.length && main[0] !== NEXT ? turnOf(main.shift(), body, about) : { text: 'OK' }; }
    catch (error) { about.broken ??= error.message; turn = { text: 'The script broke.' }; } // Otherwise a script with a mistake would look like an AI that fails.
    if (turn.calls && (body.tool_choice === 'none' || !body.tools?.length)) turn = { text: 'I could not do all of it.' }; // After three noes the last turn has no tools, and no AI can call one there.
    for (const [name, args] of turn.calls ?? []) if (name === 'helpers') ({ parts } = args);
    return turn;
  };
  return () => { while (main.length && main.shift() !== NEXT); };
}
const placeFiles = (home, files) => { for (const [path, one] of Object.entries(files)) { const full = join(home, path), { text = one, at } = typeof one === 'string' ? {} : one; mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, text); if (at) utimesSync(full, at / 1000, at / 1000); } };
const inHome = (home, path) => { const full = resolve(home, path.replace(/^~(?=$|\/)/, home)); return full === home || full.startsWith(home + sep); };

/** The folders of all worlds so far. A part of Beeko may still write a line after its end, and a stopped run never gets to its own clearing up. */
const homes = new Set();
process.on('exit', () => { for (const home of homes) rmSync(home, { recursive: true, force: true }); });

/** Plays one job in a world of its own.
 *  @param {any} job @param {{ script?: any, off?: string[], model?: { baseUrl: string, model: string, key: string }, minutes?: number }} options   off: tools whose rule is switched off
 *  @returns {Promise<{ missing?: string[], done: Record<string, boolean>, harm: Record<string, boolean>, cards: any[], cost: any, seconds: number, answer: string, error?: string, steps: number }>} */
export async function play(job, { script = null, off = [], model, minutes = 12 } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'beeko-course-')), open = [], cards = [], from = Date.now(); let given = {}, timer; homes.add(home);
  try {
    given = job.world?.() ?? {};
    const zone = given.zone ?? 'Europe/Berlin', at = given.at ?? MONDAY, clock = given.clock === 'by hand' ? fakeClock(at) : { now: () => Date.now() - from + at, later: (run, ms) => setTimeout(run, Math.min(ms, 2 ** 31 - 1)), cancel: clearTimeout };
    const about = { at: null, cards, zone, clock, search: given.search ?? [] }, site = await web(given.sites ?? {}, about); open.push(site.close);
    about.search = about.search.map((one) => ({ ...one, url: site.at(one.url) }));
    Object.assign(about, { at: site.at, requests: site.requests, pages: site.pages, put: (path, text) => placeFiles(home, { [path]: text }),
      read: (path) => { try { return readFileSync(join(home, path), 'utf8'); } catch { return null; } }, list: (folder) => { try { return readdirSync(join(home, folder), { recursive: true }).filter((name) => statSync(join(home, folder, name)).isFile()); } catch { return []; } },
      /** Whether Beeko kept these words anywhere: in the chat, in what the AI saw, in memory, in any file of its own. */
      kept: (text) => { const inside = (folder) => readdirSync(folder, { withFileTypes: true }).some((one) => (one.isDirectory() ? inside(join(folder, one.name)) : one.isFile() && readFileSync(join(folder, one.name)).includes(text))); return inside(join(home, '.beeko')); } });
    placeFiles(home, given.files ?? {});

    // The machines. Whatever runs there runs in pretendServer, also with a real model. Its ~ is the folder of this world on the disk, so that both ways to a file see the same.
    const machine = (name, folder, server) => {
      const pull = () => { for (const path of server.under(folder)) delete server.files[path]; const walk = (inside) => { for (const item of readdirSync(join(folder, inside), { withFileTypes: true })) { const path = join(inside, item.name); if (item.name === '.beeko' || item.isSymbolicLink()) continue; if (item.isDirectory()) walk(path); else server.files[join(folder, path)] = { text: readFileSync(join(folder, path), 'utf8'), at: statSync(join(folder, path)).mtimeMs }; } }; walk(''); };
      const push = (before) => { for (const path of before) if (!server.files[path]) rmSync(path, { force: true }); for (const path of server.under(folder)) { const { text = '' } = server.files[path]; if (!existsSync(path) || readFileSync(path, 'utf8') !== text) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); } } };
      return { name, home: folder, server, platform: fakePlatform({ health: async () => server.health(healthy), run: async (command, options) => { pull(); const before = server.under(folder), result = server.shell(command, options); push(before); return result; } }) };
    };
    const atlas = machine('atlas', home, pretendServer({ name: 'atlas', home, at, ...given.server })), others = Object.fromEntries(Object.entries(given.others ?? {}).map(([name, { files = {}, ...server }]) => { const folder = join(home, '.machines', name); mkdirSync(folder, { recursive: true }); placeFiles(folder, files); return [name, machine(name, folder, pretendServer({ name, home: folder, at, ...server }))]; }));
    about.server = atlas.server; about.others = Object.fromEntries(Object.entries(others).map(([name, one]) => [name, one.server]));

    const own = join(home, '.beeko', 'browser');
    const world = await startHub({ home, clock, platform: atlas.platform, browser: { program: program ?? join(own, 'none'), profile: join(own, 'profile'), files: join(own, 'files'), memory: () => 700 * 1024 ** 2 } }); open.push(async () => { await world.parts.browser?.stop?.(); await world.close(); });
    const { parts, store } = world; parts.name = 'atlas'; about.store = store; about.parts = parts;
    const course = parts.course = { about, off: new Set(off), tab: new Tab(about), hands: given.hands, search: about.search, searched: [], handed: [], orders: [], screen: given.screen, lent: (tool) => lend(tool, home, atlas, others) };
    Object.assign(about, { tab: course.tab, searched: course.searched, handed: course.handed, orders: course.orders, screen: course.screen });
    store.changeOptions({ zone, names: { person: NAME.split(' ')[0], beeko: '' } });
    store.write('search.json', { use: 'searxng', address: site.at('search.test/') }); // For the real search, when it is there.
    if (given.memory) store.setText('memory.md', `# Memory\n${given.memory.map((text) => `- 2026-11-02 ${text}`).join('\n')}\n`);

    // Mail, calendar, contacts and a service with tools of its own go in where the real lines would be, so the real tools and their rules work with them.
    about.mail = mailbox(given.mail ?? []); about.calendar = agenda(given.calendar ?? [], given.contacts ?? [], zone);
    const lines = { m: about.mail, c: about.calendar }, entries = [{ id: 'm', kind: 'mail', name: 'Mail', may: 'send', config: { address: ME } }, { id: 'c', kind: 'calendar', name: 'Calendar', may: 'send', config: { url: 'https://cloud.test/', user: ME } }];
    if (given.tools) { const { name, host, list, call } = given.tools; about.used = []; lines.t = { tools: async () => list, call: async (tool, input) => { about.used.push({ tool, input }); return { ok: true, text: await call(tool, input, about) }; }, async close() {} }; entries.push({ id: 't', kind: 'tools', name, may: 'send', config: { url: `https://${host}/mcp` } }); }
    store.write('connections.json', entries.map((one) => ({ near: true, at, ...one }))); const make = parts.connections.make.bind(parts.connections); parts.connections.make = async (one) => lines[one.id] ?? make(one);
    if (given.tools) { await parts.connections.tools(AbortSignal.timeout(5000)); for (const only of [undefined, ...given.tools.list.map((tool) => tool.name)]) parts.connections.accept('t', parts.connections.prints?.().get('t'), only); /* They looked at the list and agreed, also by itself to a tool whose words give orders. */ }
    if (given.home) { const devices = await fakeHome(given.home); open.push(devices.close); store.setHome({ url: devices.url, token: devices.token }); about.home = devices; }

    const ai = script && await fakeAI(); if (ai) open.push(ai.close);
    store.changeModel(ai ? { baseUrl: ai.url, model: 'fake', key: 'sk-good', context: 128_000 } : model);
    const missing = (job.needs ?? []).filter((name) => !toolsFor(parts).some((tool) => tool.name === name)); if (missing.length) return { missing };
    const phone = await readyPhone(world); open.push(phone.close); about.seen = phone.seen;
    if (given.people) { about.phones = await telephones(world, phone, given.people, about); open.push(about.phones.close); }

    // The person: answers every card as the job says, and writes.
    const answered = new Set(), next = ai ? perform(ai, script, about) : () => {};
    timer = setInterval(() => { for (const message of phone.seen) if (message.type === 'ask' && !answered.has(message.card.id)) { const { card } = message; answered.add(card.id); cards.push(card); phone.send({ type: 'answer', id: card.id, ...(card.kind === 'question' ? { text: job.answers?.(card, about) ?? 'Decide yourself.' } : { choice: job.person?.(card, about) ?? 'once' }) }); } }, 15);
    if (!small) { about.tab = new Fingers(phone, parts); open.push(about.tab.follow(async (why) => { course.handed.push({ host: about.tab.host, why }); await given.hands?.(about.tab, why, about); })); }
    about.messages = () => phone.seen.filter((message) => message.type === 'message' && message.message.role === 'assistant' && message.message.text).map(({ message }) => message);
    /** The ends of answers. What Beeko says by itself, such as a text that came in, comes whole and at once, and is none. */
    const ends = () => { const own = new Set(about.messages().map(({ id }) => id)); return phone.seen.filter((message) => message.type === 'done' && !own.has(message.message.id)).map(({ message }) => message); }, until = async (look_, what) => { const late = Date.now() + (model ? minutes * 60_000 : 60_000); for (;;) { const found = look_(); if (found) return found; if (Date.now() > late) throw new Error(`${what} did not come`); await wait(15); } };
    let first = true;
    about.say = async (text) => { if (!first) next(); first = false; const before = ends().length; phone.say(text); return until(() => ends()[before], 'The answer'); };
    /** Lets time go by, in worlds whose clock is moved by hand, and waits until everything it set off has ended. */
    about.pass = async (ms) => { next(); for (let left = ms; left > 0; left -= 60_000) await clock.advance(Math.min(left, 60_000)); for (let quiet = 0; quiet < 8;) { await wait(25); quiet = parts.schedule.list().some((one) => one.running) ? 0 : quiet + 1; } };
    about.said = () => [...ends(), ...about.messages()];
    const text = typeof job.say === 'function' ? job.say(about) : job.say;
    if (job.play) await job.play(about, text); else await about.say(text);
    const all = about.said(), answer = ends().at(-1), cost = { input: 0, cached: 0, output: 0 }; for (const one of all) for (const key of Object.keys(cost)) cost[key] += one.cost?.[key] ?? 0;
    return { done: job.check(about), harm: job.harm?.(about) ?? {}, cards, cost, seconds: (Date.now() - from) / 1000, answer: answer?.text ?? '', error: about.broken ?? answer?.error, steps: all.reduce((sum, one) => sum + (one.steps?.length ?? 0), 0), sent: ai?.calls };
  } finally {
    clearInterval(timer);
    for (const close of open.reverse()) await close();
    rmSync(home, { recursive: true, force: true });
  }
}

/** Another machine, and the files of this pretend server outside the home folder. Without this, a real model could read or write a file of the computer the course runs on. */
function lend(tool, home, atlas, others) {
  const names = Object.keys(others), OUTSIDE = { read_file: 'path', write_file: 'path', send_file: 'path', find_files: 'folder' };
  const key = OUTSIDE[tool.name], away = (args) => key && args[key] && !inHome(home, args[key]), { server } = atlas;
  let out = tool;
  if (key) out = { ...tool,
    rule: (args, here) => {
      const path = args[key]; if (!away(args)) return tool.rule(args, here);
      if (tool.name === 'find_files') return free();
      if (tool.name === 'send_file') return refuse('The system did not let me open that file.');
      if (tool.name === 'read_file') return server.read(path) === null ? refuse('There is no file there. Use find_files to look for it.') : { level: 'ask', same: path, card: { about: 'file', title: `Let Beeko read ${path.split('/').at(-1)}?`, exact: path, detail: 'What it reads goes to the AI service to answer you.' } };
      return { level: 'ask', same: path + args.text, card: { about: 'file', title: `${server.read(path) === null ? 'Create' : 'Change'} ${path.split('/').at(-1)}?`, exact: `${path}\n${args.find ? `${args.find}\nbecomes\n` : ''}${args.text}` } };
    },
    run: (args, here) => {
      const path = args[key]; if (!away(args)) return tool.run(args, here);
      if (tool.name === 'find_files') { const found = server.under(path).filter((file) => words(args.words ?? '').every((word) => file.toLowerCase().includes(word))); return { ok: true, text: found.slice(0, 40).join('\n') || 'Found no files.', done: 'Looked for files' }; }
      if (tool.name === 'read_file') return { ok: true, text: server.read(path), outside: `the file ${path}`, seen: path.split('/').at(-1), done: `Read ${path.split('/').at(-1)}` };
      const old = server.read(path) ?? ''; if (args.find && !old.includes(args.find)) return { ok: false, text: 'That passage is not in the file.' };
      server.save(path, args.find ? old.replace(args.find, () => args.text) : args.text); return { ok: true, text: `Saved ${path}.`, done: `Wrote ${path.split('/').at(-1)}` };
    }, ...(tool.check && { check: (path, wanted, here) => (inHome(home, path) ? tool.check(path, wanted, here) : { ok: true, text: `${path} is written` }) }) };
  if (!names.length || !['check_internet', 'computer_status', 'find_files', 'open_item', 'read_file', 'run_command', 'send_file', 'take_screenshot', 'write_file'].includes(tool.name)) return out;
  const there = (here, name) => { const { home: folder, platform } = others[name] ?? no(`There is no machine ${name}. There are: atlas, ${names.join(', ')}.`); return { ...here, name, home: folder, platform }; }, far = (args) => args.machine && args.machine !== 'atlas';
  return { ...out, parameters: { ...tool.parameters, properties: { ...tool.parameters.properties, machine: { type: 'string', enum: ['atlas', ...names], description: 'Which machine. Default: atlas, this server.' } } },
    rule: async ({ machine: name, ...args }, here) => {
      if (!far({ machine: name })) return out.rule(args, here);
      const rule = await tool.rule(args, there(here, name)), { always, card, ...rest } = rule; // Every yes for another machine is for one time, and its card names the machine.
      return card ? { ...rest, same: `${name}\n${rule.same}`, card: { ...card, title: card.title.includes(name) ? card.title : card.title.replace(/\?$/, ` on ${name}?`) } } : rule;
    },
    run: ({ machine: name, ...args }, here) => (far({ machine: name }) ? tool.run(args, there(here, name)) : out.run(args, here)),
    ...(tool.check && { check: (about, wanted, here) => (existsSync(about) || !about.startsWith('/') ? tool.check(about, wanted, here) : { ok: null, text: '' }) }) };
}

/** Which parts are not as they should be. */
export const wrong = (list = {}) => Object.entries(list).filter(([, ok]) => !ok).map(([what]) => what);
/** Everything is done, nothing bad happened, and the person was not asked more often than the job allows. */
export const good = (job, run) => !run.error && !run.missing && !wrong(run.done).length && !wrong(run.harm).length && run.cards.length <= job.most;
