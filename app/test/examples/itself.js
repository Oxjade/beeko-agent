// One true example for each message from the server about what Beeko does by itself. The tests hold them against the shapes, and pages can be tried with them.
export const examples = [
  { type: 'itself', every: 2, brief: '08:00', sources: [{ name: 'server', on: true }, { name: 'mail', on: true, problem: 'The password was not accepted.' }], quietNews: false, wake: false, muted: [{ id: 'disk-root', text: 'The disk of atlas' }], spent: 1200 },
  { type: 'message', message: { id: 'b1', role: 'assistant', text: 'Good morning.', at: 1, why: 'The morning brief is on for 08:00.', brief: { day: 'Thursday, 24 December', lines: [{ text: 'Lena asks where you meet on Sunday.', from: 'mail', open: { mail: 'm1/1.1.INBOX' } }, { text: 'nginx has failed', from: 'server', warn: true }, { text: 'Waiting for your yes: 1 mail.', from: 'wait', open: { card: 'c1' } }], rest: [{ text: '17:00 Call with Lena at 18:00', from: 'calendar', open: { event: '2026-12-24T17:00.0123456789abcdef' } }, { text: 'The internet was there all night', from: 'internet' }], spoken: 'One mail needs an answer, and nginx has failed.' } } },
  { type: 'message', message: { id: 'b2', role: 'assistant', text: 'The disk of atlas is 92 percent full.', at: 2, why: 'The disk of atlas is 92 percent full.', mute: 'disk-root', problem: true } },
  { type: 'message', message: { id: 'b3', role: 'assistant', text: 'Sam asks whether you can still take the 10:00 train (sam@new.test).', at: 3, why: 'A mail came in.', mute: 'mail-sam', outside: true, opens: [{ mail: 'm1/2.1.INBOX', who: 'Sam Reed' }] } },
  {
    type: 'jobs', upcoming: [], jobs: [{
      id: 'o1', kind: 'task', name: 'nginx', what: 'Restart nginx.', words: 'When nginx fails', on: true, running: false, next: null,
      order: { when: 'When nginx.service fails', does: 'Restart nginx.', may: ['Restart nginx.service'], asks: 'It asks you before everything else.', tells: 'Tells you each time it is done.', missing: 'sudo sh server/install.sh --may "restart nginx.service"', runs: [{ at: 1, text: 'Restarted nginx.service' }] },
    }, {
      id: 'o2', kind: 'task', name: 'certificate', what: 'Renew it.', words: 'When a certificate ends in 14 days or less', on: false, running: false, next: null,
      order: { when: 'When a certificate ends in 14 days or less', does: 'Renew it.', may: ['Start certbot.service'], asks: 'It asks you before everything else.', tells: 'Tells you each time it is done.', ends: 'Ended on Thursday 31 December 2026.', since: 1, over: true, runs: [{ at: 1, text: 'Started certbot.service. The certificate of files.example.org still ends in 9 days', why: 'the certificate of files.example.org had 9 days left', bad: true }] },
    }],
  },
];
