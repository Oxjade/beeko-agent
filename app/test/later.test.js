// The smart home comes with a later version, see shared/later.js. The app as it goes out shows nothing of it, and the demo says so.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HOME_LATER, later } from '../../shared/later.js';
import { pass } from './still.js';
import { paper } from './paper.js';

paper();
const { createHub } = await import('../src/hub.js'), { Pretend } = await import('../src/demo.js');

test('it is off', () => assert.equal(later.smartHome, false));

// work-state.js draws a house beside every step at home, also for the home lab.
test('every page of the app that names it is behind the switch', () => {
  const where = readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((name) => name.endsWith('.js') && /Lights and home|'house'|Home Assistant/.test(readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')));
  assert.deepEqual(where.filter((name) => !['pages/house.js', 'pages/parts/lights.js', 'abilities.js', 'work-state.js'].includes(name) && !/later\.smartHome|coming\.smartHome/.test(readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8'))), []);
});

async function demo(t, scene = 'chat') {
  const hub = createHub({ lang: 'en' }), sent = []; let pretend;
  hub.connect((onLink, onMessage) => (pretend = new Pretend({ scene }, onLink, (message) => { sent.push(message); onMessage(message); })));
  t.after(() => pretend.close()); await pass(50);
  return { hub, sent, pretend };
}

test('the demo shows no home, no chat about it and no source of it', async (t) => {
  const { sent, pretend } = await demo(t, 'long');
  pretend.send({ type: 'getItself' }); pretend.send({ type: 'getChat', before: null }); await pass(3000);
  assert.equal(sent.find(({ settings }) => settings).settings.home, null);
  assert.doesNotMatch(JSON.stringify(sent), /hall light|homeassistant|"name":"home"/i);
  pretend.send({ type: 'setHome', url: 'http://homeassistant.local:8123', token: 'x' }); await pass(3000);
  assert.deepEqual([sent.at(-1).type, sent.at(-1).error], ['settingsError', HOME_LATER]);
});

test('who asks the demo for the lights or a door hears that it comes later, without a card', async (t) => {
  for (const words of ['Turn off the lights', 'Turn off the ground floor lights', 'Unlock the front door', 'Close the garage door', 'Turn the heating down']) {
    const { hub } = await demo(t); hub.say(words);
    for (let i = 0; i < 60 && (i < 5 || hub.state.busy); i++) await pass(200);
    assert.equal(hub.state.messages.at(-1).text, `I cannot do that yet. ${HOME_LATER}`, words); assert.deepEqual(hub.state.cards, []);
  }
});
