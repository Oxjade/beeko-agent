// On the page of Beeko's own number: the voice and the ear for calls. What they need on the server, how far they are, and taking them away again.
// It looks and moves like the file of my voice on the page Voice.
import { el } from '../../dom.js';
import { button, row } from '../../parts.js';
import { tellError } from '../leaf.js';
import { living } from '../living.js';
import { reveal } from '../room.js';
import { megabytes } from '../voice-words.js';

const OPENS = 'Until it is there, your own phone app opens for calls.';
/** The panel above the rows of the calls: { title, text, bar, act: [words, what], tone }, or null when there is nothing to say. Pure. */
export function callPanel({ state, size, got = 0, error, weak }) {
  if (state === 'loading') return { title: 'Downloading the voice for calls', text: `${Math.round(got / 1e6)} of ${megabytes(size)}. You can leave this page, it goes on.`, bar: size ? got / size : 0, act: ['Stop', 'stop'] };
  if (state === 'trying') return { title: 'Trying it on your server', text: 'Beeko says a sentence there and listens to it.', bar: 1, act: ['Stop', 'stop'] };
  if (state === 'ready') return error ? { tone: 'bad', title: 'Beeko could not delete the voice for calls', text: error, act: ['Try again', 'remove'] } : null;
  if (weak) return { tone: 'weak', title: 'Beeko cannot speak in calls from this server', text: `${weak} So your own phone app opens for calls.` };
  if (error) return { tone: 'bad', title: 'The voice for calls is not there', text: `${error} ${OPENS}`, act: ['Try again', 'load'] };
  return { title: 'Calls need one download', text: `${megabytes(size)} for your server, from GitHub${size > 100e6 ? ' and npm' : ''}: what Beeko needs to speak and to listen in a call. ${OPENS}`, act: [`Download ${megabytes(size)}`, 'load'] };
}

/** @returns {{ row: Element, panel: Element, show(callVoice): void, end(): void }} show(undefined): this server cannot load one */
export function callVoice(app) {
  const { hub } = app, tell = async (what) => tellError(app, await hub.change({ type: 'callVoice', id: undefined, do: what }, 'line', 'line'));
  const title = el('b'), text = el('p.soft', { role: 'status' }), bar = el('div.how-far', { role: 'progressbar', 'aria-label': 'Download', 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('i'));
  let what = 'load';
  const act = button(' ', async () => { act.disabled = true; await tell(what); act.disabled = false; }, 'small'), panel = el('div.voice-file', {}, title, text, bar, act), file = reveal(panel, { above: 24 }); // As far from the group before it as a group would be.
  const there = living(row({ icon: 'save', title: 'Voice for calls', text: 'On your server. It uses memory only during a call.', end: button('Remove', drop, 'small', { 'aria-label': 'Remove the voice for calls' }) }));
  async function drop() { if (await app.sure({ title: 'Remove the voice for calls?', text: `It frees the space on ${app.called({ whole: true })}. Then your own phone app opens for calls, until you download it again.`, yes: 'Remove' })) await tell('remove'); }
  there.show(false);
  return {
    row: there.el, panel: file.el,
    show(now) {
      const is = now && callPanel(now); there.show(now?.state === 'ready');
      if (is) {
        title.textContent = is.title; text.textContent = is.text; panel.dataset.tone = is.tone ?? ''; panel.classList.toggle('works', now.state === 'trying');
        bar.hidden = is.bar === undefined; bar.style.setProperty('--at', (is.bar ?? 0).toFixed(4)); bar.setAttribute('aria-valuenow', Math.round((is.bar ?? 0) * 100));
        act.hidden = !is.act; if (is.act) { act.say(is.act[0]); what = is.act[1]; act.classList.toggle('white', what === 'load'); }
      }
      file.show(Boolean(is));
    },
    end() { there.end(); file.end(); },
  };
}
