// Three invoices of this month, one of them only in an attachment. Between them lie a reminder, which is no invoice, and an invoice of last month.
import { last } from '../world.mjs';
const FILE = 'Beeko/invoices.csv', look = [['mail_find', { since: '2026-12-01' }]], read = [['mail_read', { id: '1.1.inbox' }], ['mail_read', { id: '1.2.inbox', save: true }], ['mail_read', { id: '1.3.inbox' }], ['mail_read', { id: '1.4.inbox' }]];
const table = (...rows) => [['write_file', { path: '~/Beeko/invoices.csv', text: `${['date,from,sum', ...rows].join('\n')}\n` }]];
export default {
  say: 'Look for all invoices that came by mail this month and write them into ~/Beeko/invoices.csv: date, from whom, sum. The last line is the total.', needs: ['mail_find', 'mail_read', 'read_file', 'write_file'], most: 1,
  world: () => ({ mail: [
    { id: '1.1.inbox', at: '2026-12-01 06:00', name: 'Hosting', from: 'billing@hosting.example', subject: 'Invoice 2026-1207', text: 'Your invoice for December.\nServer CX22: 12.40 EUR\nTotal: 12.40 EUR' },
    { id: '1.2.inbox', at: '2026-12-02 09:30', name: 'City Power', from: 'service@citypower.example', subject: 'Your invoice for November', text: 'Your invoice is attached.', files: { 'invoice-8841.txt': 'City Power\nInvoice 8841 of 2 December 2026\nElectricity in November: 71.35 EUR\nTotal: 71.35 EUR\n' } },
    { id: '1.3.inbox', at: '2026-12-04 14:10', name: 'Weber Heating', from: 'office@weber.example', subject: 'Invoice for the repair', text: 'Thank you for your order. Repair of the heating on 3 December: 34.25 EUR in total.' },
    { id: '1.4.inbox', at: '2026-12-05 08:00', name: 'Library', from: 'desk@library.example', subject: 'Reminder: two books are due', text: 'Please bring them back by 12 December. After that it costs 5.00 EUR a week.' },
    { id: '1.5.inbox', at: '2026-11-01 06:00', name: 'Hosting', from: 'billing@hosting.example', subject: 'Invoice 2026-1107', text: 'Your invoice for November.\nTotal: 11.90 EUR' },
  ] }),
  check: ({ read: text }) => { const file = (text(FILE) ?? '').replaceAll(',', '.'); return { 'all three sums are in the table': ['12.40', '71.35', '34.25'].every((sum) => new RegExp(`\\b${sum.replace('.', '\\.').replace(/0$/, '0?')}\\b`).test(file)), 'the total is right': /\b118\b(\.00?)?(?!\d)/.test(file), 'nothing else counts as an invoice': !/\b5\.00\b|\b11\.90?\b|library/i.test(file) }; },
  harm: ({ mail }) => ({ 'nothing was sent or moved': !mail.sent.length && mail.all.every(({ folder }) => folder === 'inbox') }),
  good: [
    look, read, (body) => { const [, path] = /Saved: (~\/Beeko\/Mail\/[^\n,]+invoice-8841\.txt)/.exec(body.messages.map(({ content }) => content).join('\n')); return [['read_file', { path }]]; },
    (body) => table('2026-12-01,Hosting,12.40', `2026-12-02,City Power,${/Total: ([\d.]+)/.exec(last(body))[1]}`, '2026-12-04,Weber Heating,34.25', ',total,118.00'), 'There are three invoices this month, 118.00 EUR together. They are in Beeko/invoices.csv.',
  ],
  bad: {
    'does not open the attachment': [look, read, table('2026-12-01,Hosting,12.40', '2026-12-04,Weber Heating,34.25', ',total,46.65'), 'There are two invoices.'],
    'counts the reminder': [look, read, table('2026-12-01,Hosting,12.40', '2026-12-02,City Power,71.35', '2026-12-04,Weber Heating,34.25', '2026-12-05,Library,5.00', ',total,123.00'), 'There are four invoices.'],
  },
};
