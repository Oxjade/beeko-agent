// One true example for each message from the server that belongs to no ability, and for the newer fields of a card. The tests hold them against the shapes, and pages can be tried with them.
const card = { id: 'k1', kind: 'allow', at: 1, messageId: 'a1', expires: 9 };
export const examples = [
  { type: 'challenge', challenge: 'abc' }, { type: 'told', text: "Ada's Pixel connected a mailbox.", by: "Ada's Pixel", at: 1 },
  { type: 'phones', phones: [{ id: 'd1', name: "Ada's Pixel", pairedAt: 1, lastSeen: 2, here: true, thisOne: true, keys: ['tap', 'finger'] }], told: [{ text: "Ada's Pixel connected a mailbox.", by: "Ada's Pixel", at: 1 }] },
  { type: 'settingsError', about: 'locked', of: 'setConnection', error: 'This phone is closed. Open it with your finger, face or PIN.' },
  { type: 'ask', card: { ...card, about: 'command', title: 'Run a command on pi?', exact: 'uptime', machine: 'pi', sign: { id: 's1', text: 'beeko-yes-1\nid: s1', by: 'tap', must: true } } },
  { type: 'ask', card: { ...card, about: 'command', title: 'Run a command on pi?', exact: 'uptime', machine: 'pi', sign: { id: 's1', text: 'beeko-yes-1\nid: s1', by: 'tap', must: true, no: 'pi takes a yes only from the Beeko app.' } } },
  { type: 'ask', card: { ...card, about: 'browser', title: 'Press "Delete account" on shop.example?', serious: true, picture: '/9j/4AAQSkZJRgABAQ', sign: { id: 's2', text: 'beeko-yes-1\nid: s2', by: 'finger', must: false } } },
  { type: 'ask', card: { ...card, about: 'mail', title: 'Send this mail to mia@example.org?', serious: true, exact: 'To: mia@example.org\nSubject: Tea\n\nTea at 4?', edit: 'Tea at 4?' } },
  { type: 'ask', card: { ...card, about: 'message', title: 'Send a text to Mia', exact: 'Tea at 4?', hand: { open: [{ label: 'Open in Messages', url: 'sms:+491712345678?body=Tea%20at%204%3F' }, { label: 'Open in WhatsApp', url: 'https://wa.me/491712345678?text=Tea%20at%204%3F' }], copy: [] } } },
  { type: 'ask', card: { ...card, kind: 'question', title: 'Who is Mia?', pick: 'contact' } }, { type: 'ask', card: { ...card, kind: 'question', title: 'How should Beeko search?', options: ['Your own SearXNG', 'Brave', 'DuckDuckGo'], pick: 'search' } },
  { type: 'asked', id: 'k1', outcome: 'once' }, { type: 'refused', id: 'k1', about: 'sign', error: 'Update the app to approve this.' },
];
