// Writes PARTS.txt: every part of Beeko that somebody else made, with its licence. The build puts it into the app, where it stands under Settings, "Parts by other people".
//   node scripts/notices.mjs     after a package was added, removed or updated. A test says when that was forgotten.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { needed } from '../server/packages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), read = (path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n').trim();
export const FILE = join(root, 'PARTS.txt');
/** The packages in the app. The test of the build says when one is missing here. */
export const IN_APP = ['three', 'jsqr', 'tweetnacl', '@fontsource-variable/geist', '@fontsource-variable/geist-mono', '@capacitor/core', '@capacitor/app', '@capacitor/haptics', '@capacitor/local-notifications'];

function packageAt(path) {
  const { name, version, license, homepage, repository } = JSON.parse(read(`${path}/package.json`)), from = String(repository?.url ?? repository ?? homepage ?? '').replace(/^git\+|\.git$/g, '').replace(/^(?:git|ssh):\/\/(?:git@)?/, 'https://').replace(/^(?:github:)?([\w-]+\/[\w.-]+)$/, 'https://github.com/$1');
  const files = readdirSync(join(root, path)).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file)).sort();
  if (!files.length) throw new Error(`${name} comes without a licence text. Add it by hand in scripts/notices.mjs.`);
  return { title: `${name} ${version}`, about: [license && `Licence: ${license}.`, from && `Its source: ${from}`, /^MPL/.test(license ?? '') && 'Beeko uses it unchanged. The source of this version is at that address.'].filter(Boolean).join('\n'), text: files.map((file) => read(`${path}/${file}`)).join('\n\n') };
}
const APACHE = 'Licence: Apache License 2.0. Its text stands above, under jsqr.';
/** What is no npm package here. The browser, the voice and the ear are only loaded onto a server when the person switches them on. */
const more = () => [
  { title: 'The human hand in the pictures', about: 'It comes from "generic-hand" in @webxr-input-profiles/assets 1.0.20.\nIts source: https://github.com/immersive-web/webxr-input-profiles', text: `MIT License\n\nCopyright (c) 2019 Amazon\n\n${MIT}` },
  { title: 'The table of phone numbers', about: `It was made from the public tables of libphonenumber, by Google, and holds only a part of them.\nIts source: https://github.com/google/libphonenumber\n${APACHE}` },
  { title: 'sherpa-onnx', about: `It runs the voice, and the ear in calls. Loaded when the voice is switched on.\nIts source: https://github.com/k2-fsa/sherpa-onnx\n${APACHE}` },
  { title: 'ONNX Runtime', about: 'It is a part of sherpa-onnx.\nIts source: https://github.com/microsoft/onnxruntime', text: `MIT License\n\nCopyright (c) Microsoft Corporation\n\n${MIT}` },
  { title: 'Supertonic 3, the voice', about: 'Loaded when the voice is switched on. Its code has the MIT licence, which lies beside it. The short clips of the voice in the app were made with it.\nIts source: https://github.com/supertone-inc/supertonic\nThe voice itself has this licence:', text: read('hub/src/voice/voice-license.txt') },
  { title: 'Moonshine tiny for English, the ear in calls', about: 'Loaded when calls are switched on. Licence: MIT for English. Its text lies beside it on the server.\nIts source: https://github.com/moonshine-ai/moonshine' },
  { title: 'Silero VAD, which notices pauses in calls', about: 'Loaded when calls are switched on.\nIts source: https://github.com/snakers4/silero-vad', text: read('hub/src/people/pauses-license.txt') },
  { title: 'Chrome Headless Shell', about: 'The browser on the server, by Google. Loaded when the browser is switched on. Its licence texts lie beside it on the server.\nIts source: https://chromium.googlesource.com/chromium/src' },
];
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** The whole text. */
export function notices() {
  const { packages } = JSON.parse(read('package-lock.json')), app = IN_APP.map((name) => `node_modules/${name}`), hub = needed(packages).filter((path) => !app.includes(path));
  const part = ({ title, about, text }) => [title, about, text].filter(Boolean).join('\n\n'), line = `\n\n${'-'.repeat(60)}\n\n`, chapter = (name, list) => [`${'='.repeat(60)}\n${name}\n${'='.repeat(60)}`, ...list.map(part)].join(line);
  return `Parts by other people

Beeko is built with the work of many others. Here is each part with its licence.
This list is only about their parts. Beeko itself has the MIT licence, which stands in the file LICENSE.

${chapter('In the app', app.map(packageAt))}

${chapter('On your server', hub.map(packageAt))}

${chapter('Pictures, tables, voice and calls', more())}
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { writeFileSync(FILE, notices()); console.log('PARTS.txt is written.'); }
