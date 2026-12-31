// One line in the chat, on the first page and at work: Beeko is on a website right now, and you can look on. Or the browser waits for you.
// It stays as long as that is so, because a note that goes away by itself leaves nobody a way back.
import { el } from './dom.js';
import { reveal } from './pages/room.js';

/** What the line says, or null. live: the last message "browserLive". name: what Beeko is called. Pure. */
export function lineOf(live, name) {
  const at = live?.site ? ` at ${live.site}` : '';
  if (live?.state === 'works') return { title: `${name} is on ${live.site}`, text: live.why || 'You can look on.', go: 'Watch' };
  if (live?.state === 'asks') return { title: `The browser waits for you${at}`, text: live.why || 'It stays open for 5 minutes.', go: 'Open', waits: true };
  if (live?.state !== 'open') return null;
  return live.by ? { title: `${live.by} has the browser`, text: live.site ?? '' } : { title: `You have the browser${at}`, text: `${name} waits until you give it back.`, go: 'Open', waits: true };
}
/** Fills the seat. Gives the function that ends it. */
export function fill(app, seat) {
  const title = el('b'), text = el('small'), go = el('button.small', { type: 'button', onclick: () => app.go('live') }), line = el('p.news.at-site', { role: 'status' }, el('span', { dir: 'auto' }, title, text), go), room = reveal(line);
  seat.append(room.el);
  const off = app.hub.follow(({ last }) => last.browserLive, (live) => {
    const says = lineOf(live, app.name);
    if (says) {                                                        // What goes keeps its words until it is gone.
      title.textContent = says.title; text.textContent = says.text;
      go.hidden = !says.go; go.textContent = says.go ?? ''; go.classList.toggle('white', Boolean(says.waits));
    }
    room.show(says);
  });
  return () => { off(); room.end(); seat.replaceChildren(); };
}
