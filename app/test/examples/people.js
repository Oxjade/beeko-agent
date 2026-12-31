// One true example for each message from the server about the own number, texts and calls. The tests hold them against the shapes, and pages can be tried with them.
export const examples = [
  { type: 'lend', id: 'l1', what: 'place', why: 'To see how far the school is.', until: 9 }, { type: 'lend', id: 'l2', what: 'contact', name: 'Mia', why: 'To write to her.', until: 9 },
  { type: 'lend', id: 'l3', what: 'calendar', from: '2026-12-24', to: '2026-12-31', why: 'To find a free evening.', until: 9, warning: 'Beeko read example.org before asking this.', job: 'Morning' }, { type: 'lend', id: 'l3', what: 'photo', why: 'To read the label.', until: 0 },
  { type: 'call', call: { id: 'k1', name: 'Trattoria Sole', number: '+1 212 555 0142', state: 'asking', since: 1, own: true, lines: [{ who: 'us', text: 'Hello.' }, { who: 'them', text: 'Eight fifteen is free, but there is a deposit of 50 dollars.' }, { who: 'ask', text: 'May I agree to that?' }, { who: 'you', text: 'Yes' }], question: { question: 'May I agree to that?', options: ['Yes, agree', 'No'] } } },
  { type: 'call', call: { id: 'k2', name: 'Trattoria Sole', number: '+1 212 555 0142', state: 'talking', since: 1, own: false, seconds: 12, lines: [{ who: 'us', text: 'Hello.' }], part: { who: 'them', text: 'Trattoria Sole, good' } } },
  { type: 'call', call: { id: 'k3', name: 'Trattoria Sole', number: '+1 212 555 0142', state: 'taken', since: 1, own: true, seconds: 70, lines: [], joined: true } },
  { type: 'line', line: { ready: false, calls: false, cost: 1, today: { calls: 0, texts: 0, mostCalls: 5, mostTexts: 20 }, never: [] } },
  {
    type: 'line', changed: { number: '+12125550143', text: 'I will not contact Dan again.' },
    line: {
      ready: true, calls: true, cost: 1, today: { calls: 1, texts: 3, mostCalls: 5, mostTexts: 20 }, never: [{ number: '+12125550143', why: 'They answered STOP.', at: 3 }],
      service: 'twilio', account: 'AC00', number: '+12125550199', numbers: [{ number: '+12125550199', calls: true, texts: true }], address: 'https://atlas.example:8443', way: 'here', own: '+12125550100', owner: 'Alex Moreno', sender: 'number', voicemail: false, incoming: 'forward', detect: false, trial: false, voice: 'slow', callVoice: { state: 'loading', size: 30502413, got: 1000000 },
    },
  },
  { type: 'message', message: { id: 'p1', role: 'assistant', text: 'Ready on your phone: the text to Mia.', at: 1, open: { title: 'Text to Mia', links: [{ label: 'Open in Messages', url: 'sms:+491712345678?body=Tea%20at%204%3F' }, { label: 'Open in WhatsApp', url: 'https://wa.me/491712345678?text=Tea%20at%204%3F' }] } } },
  { type: 'message', message: { id: 'p2', role: 'assistant', text: 'The table is booked.', at: 2, talk: { name: 'Trattoria Sole', number: '+1 212 555 0142', seconds: 40, outcome: 'done', text: 'Booked for 7:30 pm.', lines: [{ who: 'us', text: 'Hello.' }, { who: 'them', text: 'Booked for 7:30.' }], read: 'Friday, 7:30 pm, four people', money: ['A deposit of 50 dollars'] } } },
];
