// Builds the phone app into app/dist, which the hub serves and the iPhone and Android apps carry inside.
//   node scripts/build-app.mjs              builds
//   node scripts/build-app.mjs <folder>     builds a private copy there
//   node scripts/build-app.mjs --if-needed  does nothing when the last build is newer than the source
//   node scripts/build-app.mjs --watch      builds again after every change
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { later } from '../shared/later.js';
import { colors, css, glow } from '../look/theme.js';
import { drawIcon } from './icon.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), src = join(root, 'app', 'src'), fonts = join(root, 'node_modules', '@fontsource-variable');
const TODAY = join(root, 'site', 'src', 'today.json');
/** Whether everybody can get the code. The website has one line for it, and the app says the same. Who builds without the website, as Docker does, has the code. */
const isFree = () => !existsSync(TODAY) || !JSON.parse(readFileSync(TODAY, 'utf8')).start;
const SOURCES = ['app/src', 'app/package.json', 'shared', 'look', 'brand.json', 'site/src/today.json', 'scripts/build-app.mjs', 'scripts/icon.mjs', 'package-lock.json', 'PARTS.txt'].map((path) => join(root, path));

/** What a paired phone loads in a quiet moment after its start, see `quiet` in app/src/main.js. Nobody waits for it, but every phone pays for it. */
const QUIET = ['talk.js', 'card-sheet.js', 'push.js', 'sign.js', 'welcome-link.js'];
/** Shaders come as text, so nothing else makes them smaller: their indentation and remarks go. Saves 2 KB of the first load.
 *  So do the warnings of three.js for people who write code with it, another 1 KB. Its errors stay: the tests of the app look for them.
 *  Only texts marked with glsl, because everything else could be code.
 *  Every picture here has shaders of its own, so the ones that three.js brings for its ready materials go as well, another 24 KB. It adds the two in KEPT to every shader itself. */
const KEPT = ['colorspace_pars_fragment', 'tonemapping_pars_fragment'], PIECE = /^((?:var|const) ([\w$]+) = )"(?:[^"\\]|\\.)*";$/gm;
const shaders = { name: 'shaders', setup: (builder) => builder.onLoad({ filter: /[\\/](three|look)[\\/].*\.js$/ }, async ({ path }) => {
  const code = (await readFile(path, 'utf8')).replace(/\\n(\\t|\\n| )+/g, '\\n').replace(PIECE, (all, start, name) => (/[\\/]three\.module\.js$/.test(path) && !KEPT.includes(name) ? `${start}'';` : all)).replace(/^\s*(warn|warnOnce)\( .*\);$/gm, ';');
  return { loader: 'js', contents: /[\\/]look[\\/]/.test(path) ? code.replace(/\/\* glsl \*\/\s*`[^`]*`/g, (text) => text.replace(/(^|\s)\/\/[^\n]*/g, '').replace(/\n\s+/g, '\n')) : code };
}) };
/** The app shows what the program that builds it has switched on, so a trial of what comes later needs no other file. See hub/test/smart-home.js. */
const coming = { name: 'later', setup: (builder) => builder.onLoad({ filter: /[\\/]shared[\\/]later\.js$/ }, async ({ path }) => ({ loader: 'js', contents: (await readFile(path, 'utf8')).replace('smartHome: false', `smartHome: ${later.smartHome}`) })) };
const pack = (data) => gzipSync(data, { level: 9 }); // It is made once and loaded by every phone.

function newest(path) {
  if (!existsSync(path)) return 0;
  const info = statSync(path);
  return info.isDirectory() ? Math.max(0, ...readdirSync(path).filter((name) => name !== 'node_modules').map((name) => newest(join(path, name)))) : info.mtimeMs;
}

/** Everything in "parts" carries a hash of its content in its name, so a browser may keep it for ever. index.html names the present ones. */
export async function buildApp(out = join(root, 'app', 'dist'), { quiet = false, minify = true } = {}) {
  const started = performance.now(), { build } = await import('esbuild');
  const brand = JSON.parse(await readFile(join(root, 'brand.json'), 'utf8'));
  const own = (await readdir(src)).filter((name) => name.endsWith('.css') && !['app.css', 'pages.css'].includes(name)).sort();
  const styles = ['look/signs.css', 'look/steps.css', 'look/voice.css', ...['app.css', 'pages.css', ...own].map((name) => `app/src/${name}`)];
  const sheet = [css(), ...['geist', 'geist-mono'].map((face, i) => `@font-face{font-family:${['Geist', '"Geist Mono"'][i]};font-weight:100 900;font-display:swap;src:url(${join(fonts, face, 'files', `${face}-latin-wght-normal.woff2`)}) format("woff2")}`), ...styles.map((path) => `@import ${JSON.stringify(join(root, path))};`)];
  const shared = { bundle: true, minify, write: false, outdir: out, target: ['es2022', 'safari16.4', 'chrome110'], metafile: true, legalComments: 'none', logLevel: 'silent' };
  const [code, look, worker] = await Promise.all([
    build({ ...shared, plugins: [shaders, coming], define: { __THREE_DEVTOOLS__: 'undefined', __FREE__: String(isFree()) }, entryPoints: { main: join(src, 'main.js') }, format: 'esm', splitting: true, entryNames: 'parts/[name]-[hash]', chunkNames: 'parts/[name]-[hash]' }),
    build({ ...shared, stdin: { contents: sheet.sort((a, b) => Number(b.startsWith('@import')) - Number(a.startsWith('@import'))).join('\n'), loader: 'css', resolveDir: src }, entryNames: 'parts/style-[hash]', assetNames: 'parts/[name]-[hash]', loader: { '.woff2': 'file' } }),
    build({ ...shared, entryPoints: { worker: join(src, 'worker.js') }, format: 'iife', entryNames: '[name]' }), // For notifications. It must always have the same name.
  ]);
  const files = [...code.outputFiles, ...look.outputFiles, ...worker.outputFiles].map((file) => ({ name: relative(out, file.path).replaceAll('\\', '/'), data: Buffer.from(file.contents) }));
  const name = (test) => files.find((file) => test.test(file.name)).name;
  const script = name(/^parts\/main-.*\.js$/), style = name(/^parts\/style-.*\.css$/);
  const inner = Object.entries(code.metafile.outputs).find(([path]) => resolve(path).endsWith(script.replaceAll('/', process.platform === 'win32' ? '\\' : '/')))[1];
  const first = inner.imports.filter((item) => item.kind === 'import-statement').map((item) => relative(out, resolve(item.path)).replaceAll('\\', '/'));
  const outputs = new Map(Object.entries(code.metafile.outputs).map(([path, one]) => [relative(out, resolve(path)).replaceAll('\\', '/'), one])), after = new Set();
  const take = (path) => { if (path === script || first.includes(path) || after.has(path)) return; after.add(path); for (const item of outputs.get(path).imports) if (item.kind === 'import-statement') take(relative(out, resolve(item.path)).replaceAll('\\', '/')); };
  for (const one of QUIET) take([...outputs].find(([, { entryPoint }]) => entryPoint && resolve(entryPoint) === join(src, one))?.[0] ?? script);
  const values = { name: brand.name, black: colors.black, script, style, preload: first.map((path) => `<link rel="modulepreload" href="${path}">`).join('\n') };
  const page = (await readFile(join(src, 'index.html'), 'utf8')).replace(/\{\{(\w+)\}\}/g, (whole, key) => { if (!(key in values)) throw new Error(`${whole} is not defined`); return values[key]; });
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1=".2" y1="0" x2=".8" y2="1">${glow.map((c, i) => `<stop offset="${i / (glow.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="64" height="64" rx="32" fill="url(#g)"/><g fill="${colors.text}"><rect x="19" y="22" width="9" height="19" rx="4.5"/><rect x="36" y="22" width="9" height="19" rx="4.5"/></g></svg>`;
  const manifest = { name: brand.name, short_name: brand.name, start_url: './', display: 'standalone', orientation: 'any', background_color: colors.black, theme_color: colors.black, icons: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }, { src: 'icon-180.png', sizes: '180x180', type: 'image/png' }] };
  for (const one of await readdir(join(src, 'voices'))) files.push({ name: `voices/${one}`, data: await readFile(join(src, 'voices', one)) }); // How each voice sounds, a few seconds.
  files.push({ name: 'icon.svg', data: Buffer.from(icon) }, { name: 'icon-180.png', data: drawIcon(180) }, { name: 'icon-512.png', data: drawIcon(512) }, { name: 'badge-96.png', data: drawIcon(96, { badge: true }) }, { name: 'app.webmanifest', data: Buffer.from(JSON.stringify(manifest)) }, { name: 'licenses.txt', data: Buffer.from(await readFile(join(root, 'PARTS.txt'), 'utf8')) }, { name: 'index.html', data: Buffer.from(page) });

  for (const folder of ['parts', 'voices']) await mkdir(join(out, folder), { recursive: true });
  for (const file of files) { // index.html comes last, so a phone that loads in the middle of a build gets a whole app.
    await writeFile(join(out, file.name), file.data);
    if (/\.(js|css|html|svg|webmanifest|txt)$/.test(file.name)) await writeFile(join(out, `${file.name}.gz`), pack(file.data));
  }
  const keep = new Set(files.flatMap((file) => [file.name, `${file.name}.gz`]));
  for (const old of await readdir(join(out, 'parts'))) if (!keep.has(`parts/${old}`)) await rm(join(out, 'parts', old));
  const small = (names) => Math.round(files.filter((file) => names.includes(file.name)).reduce((sum, file) => sum + pack(file.data).length, 0) / 1024);
  const all = files.filter((file) => file.name.endsWith('.js'));
  if (!quiet) console.log(`The app is built in ${relative(process.cwd(), out) || '.'} in ${((performance.now() - started) / 1000).toFixed(1)} s. First load: ${small([script, ...first])} KB of script and ${small([style])} KB of style, compressed. In a quiet moment after it: ${small([...after])} KB in ${after.size} parts. ${all.length - 1 - first.length - after.size} more parts load when they are needed.`);
  return { files: files.map((file) => file.name), script, style, first, firstLoad: small([script, ...first]), after: [...after], afterLoad: small([...after]), packages: [...new Set(Object.keys(code.metafile.inputs).flatMap((path) => /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1] ?? []))] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const flags = process.argv.slice(2), folder = flags.find((flag) => !flag.startsWith('--')), out = folder ? resolve(folder) : join(root, 'app', 'dist');
  const built = join(out, 'index.html');
  const run = () => buildApp(out).catch((error) => { console.error((error.errors ?? [error]).map((item) => (item.location ? `${item.location.file}:${item.location.line}: ` : '') + (item.text ?? item.message)).join('\n')); return null; });
  if (flags.includes('--if-needed') && existsSync(built) && Math.max(...SOURCES.map(newest)) <= statSync(built).mtimeMs) process.exit(0);
  if (!(await run()) && !flags.includes('--watch')) process.exit(1);
  if (flags.includes('--watch')) {
    let last = Math.max(...SOURCES.map(newest));
    setInterval(async () => { const now = Math.max(...SOURCES.map(newest)); if (now > last) { last = now; await run(); } }, 400);
    console.log('Watching. Press Ctrl+C to stop.');
  }
}
