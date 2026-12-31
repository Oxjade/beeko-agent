// The way in with a camera: refused, missing, pointed at a wrong code, and at the right one. Then choosing an AI.
// The camera is a canvas with a drawn code on it, so the app really has to read it.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

export const about = 'camera refused, missing, wrong code, right code, used code, AI choices';
export const options = { ready: false };

const require = createRequire(new URL('../../src/main.js', import.meta.url));
const QRCode = require('qrcode-terminal/vendor/QRCode'), Level = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
function rows(text) {
  const code = new QRCode(-1, Level.L);
  code.addData(text); code.make();
  return Array.from({ length: code.getModuleCount() }, (_, y) => Array.from({ length: code.getModuleCount() }, (_, x) => code.isDark(y, x)));
}

function pretendCamera() {
  if (!navigator.mediaDevices) return; // An empty page has none.
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
  canvas.width = 640; canvas.height = 480;
  let code = null;
  const draw = () => {
    pen.fillStyle = '#39363a'; pen.fillRect(0, 0, 640, 480);
    if (!code) return;
    const size = 320 / (code.length + 8);
    pen.save(); pen.translate(320, 240); pen.rotate(0.12); pen.translate(-160, -160);
    pen.fillStyle = '#e8e8ea'; pen.fillRect(0, 0, 320, 320);
    pen.fillStyle = '#111'; code.forEach((row, y) => row.forEach((dark, x) => dark && pen.fillRect((x + 4) * size, (y + 4) * size, size + 0.5, size + 0.5)));
    pen.restore();
  };
  setInterval(draw, 80);
  window.camera = { problem: 'NotAllowedError', show(next) { code = next; } };
  navigator.mediaDevices.getUserMedia = async () => { if (window.camera.problem) throw new DOMException('no', window.camera.problem); draw(); return canvas.captureStream(12); };
}

export default async function welcome(t) {
  const { page, ai } = t;
  await page.addInitScript(pretendCamera);
  await page.goto(t.origin);
  await t.text("I'm your own agent. I run on your server. You talk to me from here.").waitFor();
  assert.deepEqual(await t.covered(), []);
  await t.shot('welcome');
  await t.button('Connect my server').click();
  await t.at('connect');
  assert.deepEqual(await t.covered(), []);
  await t.shot('connect');

  await t.button('Scan the code').click();
  await t.text('I cannot see the code yet').waitFor();
  await t.shot('refused');
  await page.evaluate(() => { window.camera.problem = 'NotFoundError'; });
  await t.button('Try again').click();
  await t.text('I could not find a camera').waitFor();
  await t.button('Paste the link instead').click();
  await t.at('sheet');
  await page.goBack();
  await t.at('scan');

  await page.evaluate(() => { window.camera.problem = null; });
  await t.button('Try again').click();
  await t.text('Point the camera at', { exact: false }).waitFor();
  await page.evaluate((code) => window.camera.show(code), rows('https://example.org/menu'));
  await t.text('That code is not from Beeko.', { exact: false }).waitFor();
  assert.deepEqual(await t.covered(), []);
  await t.shot('wrong-code');
  const link = t.link();
  await page.evaluate((code) => window.camera.show(code), rows(link));
  await t.at('handshake');
  await t.text('Connected to', { exact: false }).last().waitFor();
  await t.shot('connected');
  await t.text('share a key', { exact: false }).click(); // A tap goes on at once.
  await t.at('ai');

  // One of the three opens at a time, and the others come back.
  await t.button('Self-hosted', { exact: false }).click();
  assert.equal(await t.field('Address of Ollama').inputValue(), 'http://localhost:11434');
  assert.equal(await page.getByLabel('Key', { exact: true }).count(), 0);
  await t.button('Choose another').click();
  await t.button('Another service', { exact: false }).click();
  // What is missing is said below its own field, and the server is not asked.
  await t.button('Check and save').click();
  await t.text('Write the address of the service.').waitFor();
  assert.equal(await t.field('AI service address').evaluate((node) => node === document.activeElement), true);
  await t.shot('no-address');
  await t.field('AI service address').fill(ai.url);
  await t.button('Check and save').click();
  await t.text('Write the name of the model.').waitFor();
  assert.equal(await t.field('Model').evaluate((node) => node === document.activeElement), true);
  assert.equal(await t.text('Write the address of the service.').count(), 0);
  await t.field('Model').fill('fake');
  await t.field('Key').fill('sk-bad');
  await t.button('Check and save').click();
  await t.text('did not accept that key', { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.type), 'password', 'the field with the mistake has the focus');
  await t.field('Key').fill('sk-good');
  await t.button('Check and save').click();
  await t.at('home');
  await t.shot('home');

  // The same page from the settings has a way back, and nothing lies over it.
  await t.button('Menu').click(); await t.at('menu');
  await t.button('Settings').click(); await t.at('settings');
  await t.here.getByRole('button', { name: /^fake/ }).click(); await t.at('ai');
  await page.waitForTimeout(900);
  assert.deepEqual(await t.covered(), []);
  await t.shot('ai-again');
  // Without the server no field is to blame, so it is said above the button.
  await t.button('DeepSeek', { exact: false }).click();
  await t.field('Model').fill('fake'); await t.field('Key').fill('sk-good');
  t.away();
  await t.button('Check and save').click();
  await t.here.getByRole('alert').filter({ hasText: /offline|connection/ }).waitFor();
  assert.equal(await t.field('Key').getAttribute('aria-invalid'), null);
  await t.shot('ai-away');
  t.back();
  await t.button('Back').click();
  await t.button('Back').click();
  await t.at('settings');

  // The same code a second time.
  await page.evaluate(() => { localStorage.clear(); });
  await page.goto('about:blank');
  await page.goto(link);
  await t.text('already used', { exact: false }).waitFor();
  await t.shot('used');
  await t.button('Scan a new code').click();
  await t.at('connect');
}
