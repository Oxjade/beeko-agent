// What the website, the guide and the README say: a server first, the words the project chose, and only commands that exist.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { abilities, compared } from '../src/abilities.js';
import { history, script } from '../src/talk.js';

const root = fileURLToPath(new URL('../../', import.meta.url)), read = (path) => readFileSync(join(root, path), 'utf8');
const folder = mkdtempSync(join(tmpdir(), 'beeko-site-'));
after(() => rmSync(folder, { recursive: true, force: true }));
execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(root, 'scripts/build-site.mjs'), folder], { cwd: root });
const page = (name) => readFileSync(join(folder, name), 'utf8');

const signs = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&nbsp;': ' ', '&#39;': "'" };
/** What a person reads, or hears from a screen reader, one piece on each line. */
function said(html) {
  html = html.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const heard = [...html.matchAll(/\s(?:aria-label|alt|title|content|data-label)="([^"]*)"/g)].map(([, text]) => text);
  return [html.replace(/<wbr>|<\/?(?:b|a|em|code|span)\b[^>]*>/g, '').replace(/<[^>]+>/g, '\n'), ...heard].join('\n').replace(/&[a-z#\d]+;/g, (sign) => signs[sign] ?? sign);
}
const front = page('index.html'), guide = page('guide.html'), readme = read('README.md');
const phones = [...read('site/src/phones.js').matchAll(/(?:title|detail|note|yes|text|caption|say): '([^']*)'/g)].map(([, text]) => text).join('\n');
const everything = { front: said(front), guide: said(guide), README: readme, phones, talk: [...history, ...script].map(({ text }) => text).join('\n') };

test('no text falls back to the old words', () => {
  const old = /\bcomputers?\b|wi-?fi|\blaptops?\b|\brent invoice\b|\binvoices?\b|\bphotos?\b|studio pc|\bpretend\b|storage server|backup\.service|simulated server|strong server|\bcertificates? (?:that )?ends?\b/i;
  const loud = /\b(?:just|simply|easy|easily|seamless\w*|effortless\w*)\b|[—–·→←]|\p{Extended_Pictographic}/iu;
  for (const [name, text] of Object.entries(everything)) for (const line of text.split('\n')) {
    assert.doesNotMatch(line, old, `${name} says: ${line.trim()}`);
    assert.doesNotMatch(line, loud, `${name} says: ${line.trim()}`);
    if (name !== 'README') assert.doesNotMatch(line, /[a-z]!/i, `${name} shouts: ${line.trim()}`);
  }
});

test('a VPS comes first, then a home server, then a PC', () => {
  const shelf = front.slice(front.indexOf('class="shelf"'), front.indexOf('id="get"'));
  assert.deepEqual([...shelf.matchAll(/data-thing="(\w+)"/g)].map(([, thing]) => thing), ['cloud', 'server', 'laptop']);
  assert.deepEqual([...shelf.matchAll(/<h3>([^<]*)/g)].map(([, text]) => text), ['A VPS', 'A home server', 'Your own PC']);
  for (const text of [everything.front, everything.guide, readme]) {
    const [vps, home, pc] = ['VPS', 'home server', 'own PC'].map((word) => text.indexOf(word));
    assert.ok(vps >= 0 && vps < home && home < pc, `${vps} ${home} ${pc}`);
  }
});

test('the service for the weather is named where the guide and the README say what leaves the server', () => {
  const host = /https:\/\/api\.([\w.-]+)\//.exec(read('hub/src/itself/weather.js'))[1], line = (text, start) => text.split('\n').find((one) => one.startsWith(start)) ?? '';
  for (const text of [line(readme, 'Your chats, settings and keys stay on your server.'), line(everything.guide.replace(/\n +/g, '\n'), 'They see a visit when')]) { assert.ok(text.includes(host), text); assert.match(text, /name of the town/); }
});

test('the list beside the guide names its parts in their order', () => {
  const list = guide.slice(guide.indexOf('class="toc'), guide.indexOf('</nav>', guide.indexOf('class="toc')));
  const parts = [...guide.matchAll(/<section id="([^"]*)">[\s\S]*?<h2>([^<]*)/g)].map(([, id, name]) => `${id} ${name}`);
  assert.deepEqual([...list.matchAll(/href="#([^"]*)">([^<]*)/g)].map(([, id, name]) => `${id} ${name}`), parts);
  assert.equal(parts.findIndex((part) => part.startsWith('first ')), 5, 'six parts lead to the first message');
});

const plainGuide = everything.guide, both = `${plainGuide}\n${readme}`;
const all = (text, pattern) => [...new Set([...text.matchAll(pattern)].map(([, found]) => found))].sort();

test('the guide and the README give the same commands', () => {
  for (const line of ['npm ci', 'npm run build', 'sudo sh server/install.sh --url https://beeko.example.com', 'sudo sh server/install.sh --address 100.101.102.103', 'docker compose up -d', 'sudo beeko pair', 'sudo beeko remove <id>', 'sudo beeko prompt'])
    for (const text of [plainGuide, readme]) assert.ok(text.includes(line), line);
  const block = (text, start) => text.slice(text.indexOf(start), text.indexOf('\n}', text.indexOf(start)) + 2).replace(/\n+/g, '\n');
  for (const start of ['beeko.example.com {', 'location / {']) assert.equal(block(plainGuide, start), block(readme, start));
  const commands = /\bbeeko (pair|phones|remove|status|start|check|prompt|devices|code|browser|join|trust)\b/g;
  assert.deepEqual(all(plainGuide, commands), all(readme, commands));
});

test('the front page and the README say the same about what it can do', () => {
  for (const { say } of abilities) assert.ok(readme.includes(`"${say}"`), `The README lacks: ${say}`);
  const lines = readme.split('\n'), rows = lines.slice(lines.indexOf('| | Beeko | Claude Duet | OpenClaw |') + 2);
  assert.deepEqual(rows.slice(0, rows.indexOf('')), compared.map(({ what, is }) => `| ${[what, ...is].join(' | ')} |`));
});

test('the website and the README name the same things that nobody has tried', () => {
  const { untried, next } = JSON.parse(read('site/src/today.json')), start = readme.indexOf('\nNot tried yet:\n\n');
  assert.ok(start > 0);
  assert.deepEqual(readme.slice(start + 17).split('\n\n')[0].split('\n'), untried.map((item) => `- ${item}`), 'one list, in site/src/today.json and under Tests in the README');
  for (const about of [/person at the screen/, /real OpenClaw/, /browser of a real phone/, /Ringing on a real phone/, /Twilio/]) assert.ok(untried.some((item) => about.test(item)), String(about));
  assert.ok(next.some((item) => /^Talking to Beeko in the apps/.test(item)));
});

test('a promise stands beside its limits', () => {
  const { people } = Object.fromEntries(abilities.map((one) => [one.id, one.gets]));
  for (const text of [people, everything.front, plainGuide, readme]) { assert.match(text, /does not call (?:numbers in )?Canada/); assert.match(text, /mobile phones in the United States/); }
  for (const text of [plainGuide, readme]) { assert.match(text, /needs a service that wakes apps: Google.s, .* such as \[?ntfy/); assert.doesNotMatch(text, /rings without HTTPS/); }
  assert.match(readme, /Only for the calendar can you allow it for always/);
  assert.match(readme, /\*\*Talking\*\*, in the browser over HTTPS[^\n]*In the apps for Android and iPhone this is planned\./);
});

const machines = existsSync(join(root, 'hub/src/machines/join.js')) ? [] : ['join', 'trust']; // They come with the other machines.

test('the code is fetched from the address in brand.json', () => {
  const { repo, slug } = JSON.parse(read('brand.json'));
  for (const text of [plainGuide, readme]) assert.ok(text.includes(`git clone ${repo} ${slug}`));
});

test('git clone is the one way to get it: there is no file to download, and none is named', () => {
  const get = front.slice(front.indexOf('id="get"'), front.indexOf('id="security"'));
  for (const line of ['git clone', 'npm install', 'npm start']) assert.ok(get.includes(line), line);
  for (const [name, text] of Object.entries({ front, guide, readme })) {
    assert.doesNotMatch(text, /\.(?:exe|deb|rpm|dmg|msi|apk|ipa)\b|AppImage|\/releases\b|\binstallers?\b/i, name);
    assert.doesNotMatch(text, /<a\b[^>]*\sdownload\b/i, name);
  }
});

test('every npm script that is named exists', () => {
  const { scripts } = JSON.parse(read('package.json')), late = [...machines, ...(existsSync(join(root, 'hub/src/cli.js')) ? [] : ['pair', 'phones', 'remove', 'status'])]; // They come with the command beeko.
  for (const name of all(both, /npm run ([\w:]+)/g)) assert.ok(scripts[name] || late.includes(name), `npm run ${name}`);
});

/** Skips while the other half of the work is not in this folder. */
const needs = (path) => ({ skip: existsSync(join(root, path)) ? false : `${path} is not here yet` });

test('every command of beeko that is named exists', needs('hub/src/cli.js'), () => {
  const help = execFileSync(process.execPath, [join(root, 'hub/src/cli.js'), 'help'], { encoding: 'utf8' });
  for (const name of all(both, /(?:sudo|exec beeko) beeko (\w+)/g)) if (!machines.includes(name)) assert.match(help, new RegExp(`^beeko ${name}\\b`, 'm'));
});

test('every option of server/install.sh that is named exists', needs('server/install.sh'), () => {
  const other = ['hub/src/cli.js', 'hub/src/machines/join.js'].filter((path) => existsSync(join(root, path))).map(read).join('\n');
  const script = read('server/install.sh') + other, others = ['--build', '--bg', '--version', '--test', ...(machines.length ? ['--look', '--leave', '--machine'] : [])];
  for (const name of all(both, /(?<![\w-])(--[a-z][a-z-]*)/g)) if (!others.includes(name)) assert.ok(script.includes(name), name);
});

test('every setting that is named is read', needs('hub/src/way.js'), () => {
  const code = ['start.js', 'store.js', 'name.js', 'way.js', 'doors.js'].filter((name) => existsSync(join(root, 'hub/src', name))).map((name) => read(`hub/src/${name}`)).join('\n');
  for (const name of all(both, /\b(BEEKO_[A-Z]+)\b/g)) assert.ok(code.includes(name), name);
});
