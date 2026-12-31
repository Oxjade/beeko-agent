// The spoken conversation of the demo from the first word to the last: only Beeko's own voice is heard, from the clips of the app, and the voice of the phone never.
// The browser is as strict as the one of an iPhone: a sound begins only in a tap, or in a sound element that was played in one.
import assert from 'node:assert/strict';

export const options = { strict: true };
export const about = 'demo: the spoken conversation to its end, a card by hand, a no, reading aloud only what has a clip, and the browser taken over in a conversation';

/** window.played: the clips that really began to play. window.refused: those the browser did not let play. window.phone: what the voice of the phone was asked to say. */
function listenIn() {
  window.played = []; window.refused = []; window.phone = [];
  const from = new Map(), make = URL.createObjectURL.bind(URL), get = window.fetch.bind(window);
  window.fetch = async (url, ...more) => { const answer = await get(url, ...more); if (/voices\/.*\.mp3$/.test(String(url))) { const blob = answer.blob.bind(answer); answer.blob = async () => { const mine = await blob(); from.set(mine, String(url).split('/').at(-1).slice(0, -4)); return mine; }; } return answer; };
  URL.createObjectURL = (blob) => { const url = make(blob); if (from.has(blob)) from.set(url, from.get(blob)); return url; };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...all) { const name = from.get(this.src), going = play.apply(this, all); const kinds = ['timeupdate', 'ended'], moves = () => { const mine = from.get(this.src) === name; if (mine && !this.currentTime) return; for (const kind of kinds) this.removeEventListener(kind, moves); if (mine) window.played.push(name); }; if (name) for (const kind of kinds) this.addEventListener(kind, moves); going.catch((error) => { if (name && error.name !== 'AbortError') window.refused.push(name); }); return going; };
  const speak = window.speechSynthesis?.speak?.bind(window.speechSynthesis); if (speak) window.speechSynthesis.speak = (words) => { if (words.text.trim()) window.phone.push(words.text); speak(words); };
}

export default async function demo(t) {
  const { page } = t, layer = page.locator('.voice-layer');
  await page.addInitScript(listenIn);
  const played = (name) => page.waitForFunction((wanted) => window.played.includes(wanted), name, { timeout: 60_000 });
  const card = async (yes) => { await t.at('sheet'); await t.text('Restart backup.service?').first().waitFor(); await played('beeko-confirm'); await played('beeko-demo-changes'); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); await t.shot(yes ? 'card' : 'card-again'); if (!yes) { await t.button("Deny").tap(); await t.button('Skip').waitFor(); await page.waitForTimeout(1200); return t.button('Skip').tap(); } const box = await t.button('Hold to restart').boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await played('beeko-demo-started'); await page.mouse.up(); };

  await t.demo('fresh', 'chat');
  await t.button('Talk', { exact: false }).last().tap();
  await played('beeko-demo-ask');
  await t.text('Atlas needs attention.', { exact: false }).first().waitFor();
  await t.shot('talk');
  await card(true);
  for (const name of ['demo-started', 'demo-report', 'demo-remind', 'demo-thanks']) await played(`beeko-${name}`);
  await page.waitForTimeout(1500);
  await layer.getByRole('button', { name: 'End', exact: true }).tap();
  await page.waitForFunction(() => !document.querySelector('.voice-layer'));
  await page.waitForTimeout(900);
  assert.equal(await page.locator('.sheet').count(), 0, 'nobody is asked for a voice that was just heard');
  await t.shot('chat');
  assert.deepEqual(await page.evaluate(() => [window.phone, window.refused]), [[], []]);
  const heard = (await page.evaluate(() => window.played)).filter((name) => name.startsWith('beeko-demo'));
  assert.deepEqual(heard, ['attention', 'backup', 'container', 'certificate', 'ask', 'changes', 'started', 'report', 'remind', 'thanks'].map((name) => `beeko-demo-${name}`));

  // A no. And an answer of the chat has no button for reading aloud, because it has no clip.
  await t.demo('status', 'chat');
  await t.text('1 failed service', { exact: false }).waitFor();
  await page.waitForTimeout(600);
  assert.equal(await t.here.getByRole('button', { name: 'Read this reply aloud' }).count(), 0);
  await page.reload(); await page.waitForFunction(() => window.ready); await page.waitForTimeout(500); // Reloaded, the app first walks back to the entry of its first place.
  await page.goto('about:blank');
  await t.demo('fresh', 'chat');
  await t.button('Talk', { exact: false }).last().tap();
  await played('beeko-demo-ask');
  await card(false);
  await played('beeko-demo-no-2');
  await t.text('All right. I left it as it was.', { exact: false }).first().waitFor();
  assert.deepEqual(await page.evaluate(() => window.phone), []);

  // Whoever takes over the browser types a password there, so the conversation is over before the page comes, and nothing listens.
  await t.demo('fresh', 'chat');
  await t.button('Talk', { exact: false }).last().tap(); await layer.waitFor();
  await t.say('Sign in at the garden shop');
  await t.text('Take over the browser at greenleaf.example?').waitFor(); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  await t.button('Open the browser').tap(); await t.at('live');
  assert.equal(await page.evaluate(() => window.beeko.talk.active), false); await page.waitForFunction(() => !document.querySelector('.voice-layer')); await page.waitForTimeout(600);
  assert.deepEqual(await t.covered(), []);
  await t.shot('taken-over');
  await t.button('Return control').tap(); await t.at('chat');
  assert.equal(await layer.count(), 0);
}
