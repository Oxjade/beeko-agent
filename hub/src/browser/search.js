// Searching the web. Each way asks another service, and the person chooses which one: nothing they look for goes anywhere before that.
import { PlainError } from '../checks.js';
import { ask } from '../connect/net.js';
import { called as machine } from '../name.js';
import { plainAddress } from '../web.js';
import { privateIn } from './search-words.js';
import { isOutside } from './sources.js';

/** @typedef {{ title: string, url: string, text?: string, day?: string }} Found */
/** @typedef {{ use: string, address?: string, key?: string }} Choice */

const MOST = 8, TITLE = 120, SHORT = 200, WORDS = 400, SLOW_MS = 15_000, PAUSE_MS = 2000, AGAIN_MS = 400;
/** So often may one job search. A page that keeps it going could use up what the person pays for. */
const SEARCHES = 20;
/** Where a SearXNG on this server answers: the skill searxng puts it there, and in Docker it goes by its name. */
const USUAL = ['http://127.0.0.1:8888', 'http://127.0.0.1:8889', 'http://127.0.0.1:8890', 'http://beeko-searxng:8080', 'http://searxng:8080'], USUAL_MS = 4000;
const DAY_MS = 86_400_000;
/** Beeko offers the search of DeepSeek by itself only when somebody has seen one real answer of it. So far its fields are known from the pages of others.
 *  Who chooses it under Connections gets it all the same, because it has to answer there before it is saved. */
const DEEPSEEK_SEEN = false;

const KEY = 'That key was not accepted.', ODD = 'did not answer as expected. Try again later, or choose another search under Connections.';
const json = ({ text }) => { try { return JSON.parse(text); } catch { return null; } };
const dayOf = (at) => new Date(at).toISOString().slice(0, 10);
const span = (days, names) => names[days <= 1 ? 0 : days <= 7 ? 1 : days <= 31 ? 2 : 3];
const TAGS = /<[^>]*>/g, SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const bare = (html) => String(html ?? '').replace(TAGS, '').replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (_, ten, hex, name) => { const code = ten ? Number(ten) : parseInt(hex, 16); return name ? SIGNS[name.toLowerCase()] : code && code <= 0x10FFFF ? String.fromCodePoint(code) : ''; });

/** One entry for each way. go() gives what was found, or throws a sentence for the person. need: what has to be typed first.
 *  @type {Record<string, { name: string, need?: 'key'|'address', go: (words: string, days: number|undefined, how: any) => Promise<Found[]> }>} */
export const WAYS = {
  // Not tried against the real service. Taken from what others wrote about it: POST /v1/tools/search with { query, count, need_content }, and { results: [{ title, url, summary, snippet, date }] } back.
  deepseek: {
    name: 'DeepSeek',
    async go(words, days, { send, model, now, base = 'https://api.deepseek.com/v1/tools/search' }) {
      const { key, baseUrl } = model;
      if (!key || !isDeepSeek(baseUrl)) throw new PlainError('This works only while the AI service is DeepSeek. Choose another search.');
      const query = `${words.slice(0, 110)}${days ? ` after:${dayOf(now - days * DAY_MS)}` : ''}`;
      const answer = await send(base, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query, count: MOST, need_content: false }) });
      if (answer.status === 402) throw new PlainError('There is no money left on the account at DeepSeek.');
      return list(json(answer)?.results, ({ title, url, summary, snippet, date }) => ({ title, url, text: summary || snippet, day: date }));
    },
  },
  searxng: {
    name: 'Your own SearXNG', need: 'address',
    async go(words, days, { send, address }) {
      const url = new URL(`${address.replace(/\/+$/, '')}/search`);
      for (const [name, value] of Object.entries({ q: words, format: 'json', ...(days && { time_range: span(days, ['day', 'week', 'month', 'year']) }) })) url.searchParams.set(name, value);
      const answer = await send(url.href, { near: true }), given = json(answer);
      if (answer.status === 429) throw new PlainError('Your SearXNG says that it was asked too often.');
      const leads = answer.status >= 300 && answer.status < 400 && URL.parse(answer.headers.location ?? '', url); // Mostly from http to https.
      if (leads) throw Object.assign(new PlainError(`This address leads on to ${leads.host}. Enter that one.`), { leads });
      if (!Array.isArray(given?.results)) throw new PlainError('This address does not answer like SearXNG. Turn on json under search formats in its settings.');
      const quiet = given.unresponsive_engines;
      if (!given.results.length && quiet?.length) throw new PlainError(`Your SearXNG got no answer from its own sources: ${quiet.slice(0, 4).map((one) => bare(one?.[0] ?? one).slice(0, 30)).join(', ')}.`);
      return list(given.results, ({ title, url, content, publishedDate }) => ({ title, url, text: content, day: publishedDate }));
    },
  },
  brave: {
    name: 'Brave', need: 'key',
    async go(words, days, { send, key, now, base = 'https://api.search.brave.com/res/v1/web/search' }) {
      const url = new URL(base);
      for (const [name, value] of Object.entries({ q: words.split(/\s+/).slice(0, 50).join(' '), count: MOST + 4, ...(days && { freshness: `${dayOf(now - days * DAY_MS)}to${dayOf(now)}` }) })) url.searchParams.set(name, String(value));
      const answer = await send(url.href, { headers: { accept: 'application/json', 'x-subscription-token': key } });
      if (answer.status === 422 && /token|key/i.test(answer.text)) throw new PlainError(KEY);
      if (answer.status === 429) throw new PlainError('Brave does not answer any more for now: too many searches at once, or all of this month are used.');
      const given = json(answer);
      if (answer.status === 200 && given && !given.web) return [];
      return list(given?.web?.results, ({ title, url: address, description, page_age: day }) => ({ title, url: address, text: description, day }));
    },
  },
  duckduckgo: {
    name: 'DuckDuckGo',
    async go(words, days, { send, base = 'https://html.duckduckgo.com/html' }) {
      const url = new URL(base);
      for (const [name, value] of Object.entries({ q: words, ...(days && { df: span(days, ['d', 'w', 'm', 'y']) }) })) url.searchParams.set(name, value);
      const { status, text } = await send(url.href, { headers: { accept: 'text/html' } });
      const found = [...text.matchAll(/<a\b([^>]*\bclass="[^"]*\bresult__a\b[^"]*"[^>]*)>([^]*?)<\/a>/g)].map(([, tag, title], index, all) => {
        const rest = text.slice(all[index].index, all[index + 1]?.index), href = bare(/\bhref="([^"]*)"/.exec(tag)?.[1]), leads = URL.parse(href, 'https://duckduckgo.com');
        return { title, url: leads?.searchParams.get('uddg') ?? href, text: /class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([^]*?)<\/(?:a|div|td)>/.exec(rest)?.[1], ad: /result--ad|\/y\.js\?/.test(rest.slice(0, 300) + href) };
      }).filter(({ ad }) => !ad);
      if (!found.length && (status !== 200 || /g-recaptcha|are you a human|id="challenge-form"|name="challenge"|anomaly/i.test(text) || !/no-results|No results/i.test(text))) throw new PlainError('DuckDuckGo stopped answering. Choose another search under Connections.');
      return list(found, (one) => one);
    },
  },
};
export const isDeepSeek = (baseUrl) => URL.parse(baseUrl ?? '')?.host === 'api.deepseek.com';

function list(given, read) {
  if (!Array.isArray(given)) throw new PlainError(`The search ${ODD}`);
  return given.filter((one) => one && typeof one === 'object').map(read);
}

/** Where a SearXNG is, without the page that was open there. */
const addressOf = (url) => `${url.origin}${url.pathname.replace(/\/(?:search\/?)?$/, '')}`;
/** Names in an address that only say who sent the reader. */
const SENDER = /^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|yclid|dclid|igshid|mc_[ce]id|srsltid|_hs(enc|mi)|ref_src)$/i;
/** What the AI gets: only ordinary addresses, each once, and short words without tags. @param {Found[]} found @param {boolean} plain */
function tidy(found, plain) {
  const out = new Map(), line = (text, most) => { const words = bare(text).replace(/[\p{C}\s]+/gu, ' ').trim(); return words.length > most ? `${words.slice(0, most - 3).toWellFormed()}...` : words; };
  for (const { title, url: given, text, day } of found) {
    const url = plainAddress(String(given ?? '').slice(0, 2000));
    if (!url || out.size === MOST || !isOutside(url.href)) continue; // What answers only at home was not found on the web.
    if (!plain) url.protocol = 'https:';
    for (const name of [...url.searchParams.keys()]) if (SENDER.test(name)) url.searchParams.delete(name);
    if (!out.has(url.href)) out.set(url.href, { url, title: line(title, TITLE) || url.host, text: line(text, SHORT), day: /^\d{4}-\d\d-\d\d/.exec(String(day ?? ''))?.[0] ?? '' });
  }
  return [...out.values()];
}

const called = (use) => (use === 'searxng' ? 'your SearXNG' : WAYS[use].name), begins = (text) => text[0].toUpperCase() + text.slice(1);

export class Search {
  #asking = null; #line = Promise.resolve(); #saved = 0; #asked = new WeakSet(); // How often one was saved, and the jobs that asked for another one.

  /** @param {any} parts @param {{ bases?: Record<string, string>, slow?: number, pause?: number, seen?: boolean, usual?: string[] }} [stand] for tests: where the services are, and how long to wait */
  constructor(parts, { bases = {}, slow = SLOW_MS, pause = PAUSE_MS, seen = DEEPSEEK_SEEN, usual = USUAL } = {}) { Object.assign(this, { parts, bases, slow, pause, seen, usual }); }

  /** @returns {Choice} */
  get choice() { const { use = '', ...more } = this.parts.store.read('search.json', {}) ?? {}; return { use: Object.hasOwn(WAYS, use) ? use : '', ...more }; }
  get use() { return this.choice.use; }

  /** @param {string} words @param {number|undefined} days @param {AbortSignal} signal @param {Choice} [choice] */
  async find(words, days, signal, { use, address, key } = this.choice) {
    const { net, store, clock } = this.parts, way = WAYS[use];
    if (use === 'duckduckgo') await this.#turn(signal);
    const late = AbortSignal.timeout(this.slow), both = AbortSignal.any([signal, late]);
    const send = async (to, how = {}) => {
      const once = () => ask(to, { ...how, signal: both, net }), who = begins(called(use));
      const answer = await once().catch(async (error) => { // A line that broke in this moment is there again in the next one.
        if (!both.aborted && error.why && !how.method) { await new Promise((done) => setTimeout(done, AGAIN_MS)); if (!both.aborted) return once(); }
        throw error;
      }).catch((error) => {
        if (late.aborted) throw new PlainError(`${who} did not answer in time.`);
        throw error.why && !how.near ? new PlainError(`${who} did not answer.`) : error; // What the person typed is named as they typed it.
      });
      if ([401, 403].includes(answer.status) && use !== 'searxng' && use !== 'duckduckgo') throw new PlainError(KEY);
      return answer;
    };
    const base = this.bases[use];
    return tidy(await way.go(words.replace(/\s+/g, ' ').trim().slice(0, WORDS), days, { send, address, key, model: store.model(), now: clock.now(), ...(base && { base }) }), Boolean(net.plain));
  }
  /** DuckDuckGo stops answering when the questions come too fast. */
  #turn(signal) {
    const mine = this.#line;
    this.#line = mine.then(() => new Promise((done) => setTimeout(done, this.pause)));
    return Promise.race([mine, new Promise((_, stop) => signal.addEventListener('abort', () => stop(signal.reason), { once: true }))]);
  }

  /** Tries it with one question and only then saves it. use '' takes the search away. @param {Choice} wanted */
  async set({ use, address, key }) {
    const { store } = this.parts, old = this.choice;
    if (!use) return store.write('search.json', { use: '' });
    const way = WAYS[use];
    if (!way) throw new PlainError('This search cannot be used yet. Choose another one.');
    const choice = { use };
    if (way.need === 'key') { choice.key = key?.trim() || (old.use === use ? old.key : ''); if (!choice.key) throw new PlainError('Enter the key first.'); if (/[^\x21-\x7e]/.test(choice.key)) throw new PlainError(KEY); }
    if (way.need === 'address') {
      const text = address?.trim() || (old.use === use ? old.address : '') || await this.#here(), url = URL.parse(/^https?:\/\//i.test(text ?? '') ? text : `http://${text}`);
      if (!text) throw new PlainError(`There is no SearXNG on ${machine(this.parts.name)} in its usual place. Enter its address.`);
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) throw new PlainError('That is not a web address. It looks like http://192.168.1.10:8080.');
      choice.address = addressOf(url);
    }
    const look = () => this.find('weather', undefined, new AbortController().signal, choice);
    await look().catch((error) => {
      if (!error.leads || error.leads.hostname !== URL.parse(choice.address)?.hostname) throw error;
      choice.address = addressOf(error.leads); // The same place by its other name.
      return look();
    });
    store.write('search.json', choice);
    this.#saved++;
  }

  /** The address of a SearXNG on this server, or ''. */
  async #here() {
    const signal = AbortSignal.timeout(USUAL_MS), looks = await Promise.allSettled(this.usual.map((address) => this.find('weather', undefined, signal, { use: 'searxng', address }).then(() => address)));
    return looks.find(({ status }) => status === 'fulfilled')?.value ?? '';
  }

  // ---- The first search ----

  /** Asks which search to use, once for all that wait. The job goes on by itself. @param {import('../tools/index.js').Here} here @returns {Promise<string|null>} what to tell the AI when there is none */
  async choose(here) {
    if (here.run.helper) return 'No search is chosen yet, and a helper cannot ask for one. Write in your result what should be searched for.';
    return this.#together(here, () => this.#ask(here));
  }
  async #together(here, work) {
    if (!this.#asking) return await (this.#asking = work().finally(() => { this.#asking = null; }));
    here.waiting(true);
    try { return await this.#asking; } catch { return NONE; } finally { here.waiting(false); }
  }
  /** The search did not answer. In the chat the person is asked once for each job whether to use another one, or to try the same one again.
   *  @param {import('../tools/index.js').Here} here @param {string} why @param {number} saved what `saved` was before @returns {Promise<string|null>} what to tell the AI, or null when it is worth another try */
  async again(here, why, saved) {
    const reason = why.replace(/(?: Try again later, or c| C)hoose another search[^.]*\.$/, '').replace(/,$/, '.').replace(/^\S+(?= did not answer\.$)/, begins(called(this.use))), no = `Not searched. ${reason}`;
    if (this.#saved !== saved) return null; // Another search was chosen in the meantime.
    if (here.run.job || (this.#asked.has(here.run) && !this.#asking)) return `${no} Say so in your answer, and do not make up what a search would have found. You can still read pages whose address you know.`;
    this.#asked.add(here.run);
    return this.#together(here, async () => (await this.#which(here, reason), this.#saved !== saved ? null : `${no} The person was asked and did not choose another search. Do not search again now. Say in your answer that the search did not work. You can still read pages whose address you know.`));
  }
  get saved() { return this.#saved; }
  async #ask(here) {
    if (this.seen && isDeepSeek(this.parts.store.model().baseUrl)) {
      const { answered, text } = await here.ask({ question: 'Search with your DeepSeek key?', detail: 'About USD 0.75 for 1,000 searches.', options: ['Use my key', 'Choose another', 'Not now'] });
      if (!answered || NO.test(text)) return NONE;
      if (/^(use my key|use it|yes)\b/i.test(text)) try { await this.#picked({ use: 'deepseek' }); return null; } catch (error) { if (!(error instanceof PlainError)) throw error; } // It did not answer as others wrote, so another one is chosen.
    }
    const { answered, text } = await this.#which(here);
    if (this.use) return null;
    if (answered && /^set up searxng/i.test(text)) return 'Not searched yet. The person wants you to set up their own SearXNG on this server first. Read the skill searxng and follow it. Then search again.';
    if (answered && NO.test(text)) return NONE;
    if (answered && /duck/i.test(text)) { await this.#picked({ use: 'duckduckgo' }); return null; }
    // An app without the page for it can only answer with words.
    return answered && /searx|brave/i.test(text) ? `Not searched. The person wants ${/brave/i.test(text) ? 'Brave, and its key' : 'SearXNG, and its address'} is missing. They enter it in the app under Connections in the menu, then Search.` : answered ? `${NONE} They wrote: "${text.slice(0, 200)}"` : NONE;
  }
  #which(here, detail) { return here.ask({ question: `How should ${here.store.agentName()} search?`, options: ['Your own SearXNG', 'Brave', 'DuckDuckGo', 'Not now'], pick: 'search', ...(detail && { detail }) }); }
  async #picked(choice) { await this.set(choice); this.parts.browser.changed(); }
}
const NO = /^(don['’]t|not? now|no)\b/i;
const NONE = 'Not searched. No search is chosen, and the person did not choose one now. You can still read pages whose address you know. Tell the person that they choose a search in the app under Connections in the menu, then Search.';

/** Most searches are free. The words go to somebody else, so what looks private and was never written in the chat is shown first. A key of this server never goes out.
 *  @param {{ words: string }} args @param {import('../tools/index.js').Here} here @returns {Promise<import('../allow.js').Rule>} */
async function wordsRule({ words }, here) {
  const { run, store, browser: { search } } = here, person = run.helper ?? run, plain = words.replace(/\s+/g, ' ').trim();
  const { abilities } = await import('../abilities.js'); // That list holds this tool, so it can only be asked for later.
  if ([...store.secrets(), ...abilities.flatMap((one) => one.secrets?.(here) ?? [])].some((secret) => secret && secret.length >= 6 && words.includes(secret))) return { level: 'refuse', text: 'Not searched. A key or a password of this server stands in these words.' };
  const kinds = privateIn(words, { said: [...person.said, ...person.request], known: person.pages.map(({ text }) => text), outside: Boolean(run.outside || run.roomOutside), now: here.clock.now() });
  if (!kinds.length) return { level: 'free' };
  const what = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}` : kinds[0];
  return { level: 'ask', same: plain, card: { about: 'web', title: 'Search for these words?', exact: plain, detail: `They go to ${search.use ? called(search.use) : 'the search that you choose next'}.`, warning: `They hold ${what}. You did not write that in this chat.` } };
}

/** @type {import('../tools/index.js').ToolBody} The person may first have to choose a search, and that time does not count. */
export const searchWeb = {
  name: 'search_web', verb: 'searching', changes: false, seconds: 60, where: 'web',
  title: ({ words }) => `Searching for ${words.length > 60 ? `${words.slice(0, 57).toWellFormed()}...` : words}`,
  rule: wordsRule,
  async run({ words, days }, here) {
    const { browser: { search }, run, signal } = here, whole = run.helper ?? run;
    if (!words.trim()) return { ok: false, text: 'Not searched. Write what to search for.' };
    if ((whole.searches = (whole.searches ?? 0) + 1) > SEARCHES) return { ok: false, text: `Not searched. This job has searched ${SEARCHES} times, and that is the most. Answer with what you have.` };
    const why = search.use ? null : await search.choose(here);
    if (why) return { ok: false, text: why };
    const find = () => { signal.throwIfAborted(); return search.find(words, days > 0 ? Math.min(days, 3650) : undefined, signal); };
    let found;
    for (let tries = 0; !found; tries++) {
      const { saved } = search;
      try { found = await find(); } catch (error) {
        if (signal.aborted || !(error instanceof PlainError)) throw error;
        const no = tries ? `Not searched. ${error.message}` : await search.again(here, error.message, saved);
        if (no) return { ok: false, text: no };
      }
    }
    const { name } = WAYS[search.use];
    if (!found.length) return { ok: true, text: `Nothing was found for "${words.slice(0, 200)}"${days > 0 ? ` in the last ${days} days` : ''}. Try other words, fewer of them, or another language.`, done: `Searched for ${words.slice(0, 80)}` };
    for (const { url } of found) { run.links.add(url.href); run.results.add(url.href); }
    here.browser.found(run, found.map(({ url }) => url.host));
    return {
      ok: true, text: found.map(({ title, url, text, day }, index) => `${index + 1}. ${title}\n${url.href}${text || day ? `\n${[day, text].filter(Boolean).join(': ')}` : ''}`).join('\n\n'), outside: `a search with ${name === 'Your own SearXNG' ? 'SearXNG' : name}`, seen: 'a web search', done: `Searched for ${words.slice(0, 80)}`,
      pages: found.map(({ title, url, text }) => ({ url: url.href, title, text: `${title}\n${text}`, how: 'found' })),
    };
  },
};
