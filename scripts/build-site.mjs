// Builds the website into site/dist, or into the folder you name. Every .html file in site/src is a page, with a script of
// its own if there is one (guide.html and guide.js; index.html has site.js). All pages share one stylesheet and the menu.
// The folder try holds the phone app, whose demo needs no server and no key.
import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colors, css, glow } from '../look/theme.js';
import { abilitiesHtml, comparedHtml } from '../site/src/abilities.js';
import { menuHtml } from '../site/src/menu.js';
import { buildApp } from './build-app.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'site', 'src'), out = process.argv[2] ? resolve(process.argv[2]) : join(root, 'site', 'dist'), fonts = join(root, 'node_modules', '@fontsource-variable');
const read = (...path) => readFileSync(join(root, ...path), 'utf8');
mkdirSync(join(out, 'fonts'), { recursive: true });

const brand = JSON.parse(read('brand.json')), today = JSON.parse(read('site', 'src', 'today.json'));
const list = (kind, title, items) => `<div class="${kind}"><h3>${title}</h3><ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul></div>`;
const say = (text, kind = '') => text ? `<p${kind && ` class="${kind}"`}>${text}</p>` : '';
// While today.json says at "start" that the code is not public, every page says so, none links to it, and none says that
// anyone can read it. Empty that line, and all of this changes. The project may only be called open source with a license.
const open = !today.start, demo = 'try/index.html?demo';
const soon = open ? '' : ' This does not work yet, because the code is not public.';
const first = say(today.start && `${today.start} Until then you can <a href="${demo}">try the demo</a>.`, 'first');
const stuck = open ? say(`Still stuck? Tell us on <a href="${brand.repo}">GitHub</a>.`) : '';
const checked = open ? 'Anyone can read its source code, but no outside expert has checked its security yet.' : 'No outside expert has checked its security yet.';
const rules = open ? ` <a href="${brand.repo}/blob/HEAD/hub/src/allow.js">Read the rules</a>.` : '';
const free = !open ? 'It is free.' : existsSync(join(root, 'LICENSE')) ? 'Free and open source.' : 'Free, and anyone can read its source code.';
const foot = `<footer><p>${brand.name} ${JSON.parse(read('package.json')).version.replace(/\.0$/, '')} is an early version of your own self-hosted agent. ${free}</p><nav aria-label="More"><a href="guide.html">Guide</a> <a href="guide.html#today">What works today</a>${open ? ` <a href="${brand.repo}">GitHub</a>` : ''}</nav></footer>`;
const values = { ...brand, foot, demo, soon, first, stuck, tokens: css(), start: say(today.start, 'first'), tried: today.tried, checked, rules, abilities: abilitiesHtml(), compared: comparedHtml(), today: `${say(today.note)}<div class="lists">${list('ready', 'Ready', today.now)}${list('untried', 'Not tried yet', today.untried)}${list('planned', 'Planned', today.next)}</div>` };
const fill = (text) => text.replace(/\{\{(\w+)\}\}/g, (whole, name) => {
  if (!(name in values)) throw new Error(`${whole} is not defined`);
  return values[name];
});
// What chats and X show when somebody shares a link to a page. They only take a full address, so it starts with "site" in
// brand.json: a new domain is changed there and nowhere else. The picture has to stay 1200 by 630, and small enough to send.
// X writes the title over the lower left of the picture, so it gets a short one that stays clear of Beeko's eyes.
const shared = {
  'index.html': { at: '', title: `${brand.name}: your own AI assistant`, short: brand.name, says: 'Text it a job from your phone. It does the work on your own server or PC, and asks you first before anything important. Free.' },
  'guide.html': { at: 'guide.html', title: `${brand.name} guide: install it, connect your phone, choose your AI`, short: `${brand.name} guide`, says: `How to run ${brand.name} on your own server or PC, and what works today.` },
};
function shareHtml(page) {
  if (!shared[page]) throw new Error(`${page} has no words for its link preview`);
  const { at, title, short, says } = shared[page], home = `${brand.site.replace(/\/$/, '')}/`, picture = `${home}preview.jpg`;
  const tags = { 'og:type': 'website', 'og:site_name': brand.name, 'og:url': home + at, 'og:title': title, 'og:description': says, 'og:image': picture, 'og:image:type': 'image/jpeg', 'og:image:width': 1200, 'og:image:height': 630, 'og:image:alt': `${brand.name}, a glass ball with two white eyes, looks up and asks: What do you need done?` };
  return [`<link rel="canonical" href="${home + at}">`, ...Object.entries(tags).map(([name, value]) => `<meta property="${name}" content="${value}">`), '<meta name="twitter:card" content="summary_large_image">', `<meta name="twitter:title" content="${short}">`, `<meta name="twitter:image" content="${picture}">`].join('\n');
}
const pages = readdirSync(src).filter((file) => file.endsWith('.html')), texts = {};
for (const page of pages) {
  values.menu = menuHtml({ ...brand, demo, open, page });
  values.share = shareHtml(page);
  writeFileSync(join(out, page), texts[page] = fill(fill(read('site', 'src', page))));
}
const app = join(out, 'try');
rmSync(app, { recursive: true, force: true });
for (const file of (await buildApp(app, { quiet: true })).files) rmSync(join(app, `${file}.gz`), { force: true });
// Every link inside the website has to arrive somewhere.
for (const page of pages) for (const [, file] of texts[page].matchAll(/href="(try\/[^"?]*)/g)) if (!existsSync(join(out, file))) throw new Error(`${page} links to ${file}, which does not exist`);
for (const page of pages) for (const [, file, id] of texts[page].matchAll(/href="([\w-]+\.html)?(?:#([\w-]+))?"/g)) {
  const there = texts[file ?? page];
  if (!there || (id && id !== 'top' && !there.includes(` id="${id}"`))) throw new Error(`${page} links to ${file ?? ''}${id ? '#' + id : ''}, which does not exist`);
}
const styles = ['site/src/menu.css', 'site/src/parts.css', 'site/src/guide.css', 'look/signs.css', 'look/steps.css', 'look/voice.css', 'app/src/app.css'].map((file) => read(...file.split('/')));
writeFileSync(join(out, 'site.css'), (await build({ stdin: { contents: [fill(read('site', 'src', 'site.css')), ...styles].join('\n'), loader: 'css', resolveDir: src }, bundle: true, minify: true, write: false, external: ['*.woff2', '*.svg'] })).outputFiles[0].text);
const scripts = ['site.js', ...pages.map((page) => page.replace('.html', '.js'))].map((file) => join(src, file)).filter((file) => existsSync(file));
const made = await build({ entryPoints: scripts, bundle: true, minify: true, format: 'esm', target: 'es2022', outdir: out, metafile: true, legalComments: 'none' });
for (const face of ['geist', 'geist-mono']) copyFileSync(join(fonts, face, 'files', `${face}-latin-wght-normal.woff2`), join(out, 'fonts', `${face}.woff2`));
copyFileSync(join(fonts, 'geist', 'LICENSE'), join(out, 'fonts', 'LICENSE.txt'));
copyFileSync(join(src, 'preview.jpg'), join(out, 'preview.jpg'));
writeFileSync(join(out, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1=".2" y1="0" x2=".8" y2="1">${glow.map((c, i) => `<stop offset="${i / (glow.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="64" height="64" rx="32" fill="url(#g)"/><g fill="${colors.text}"><rect x="19" y="22" width="9" height="19" rx="4.5"/><rect x="36" y="22" width="9" height="19" rx="4.5"/></g></svg>`);
console.log(`Website built in ${out} (${Object.entries(made.metafile.outputs).map(([file, { bytes }]) => `${basename(file)} ${Math.round(bytes / 1024)} KB`).join(', ')})`);
