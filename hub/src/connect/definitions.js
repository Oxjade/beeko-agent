// What the model sees of mail, calendar, contacts and connected services.
import { list, text, tool, whole, yes } from '../tools/define.js';

export const definitions = [
  tool('calendar_change', 'Add, change or remove something in the person\'s calendar, or answer an invitation. Get id and day from calendar_list first. The person allows it on their phone.', {
    action: text('What to do. restore puts back what was removed.', { enum: ['add', 'change', 'remove', 'answer', 'restore'] }),
    id: text('For all but add: the id from calendar_list. For restore: the id that remove gave.'),
    day: text('For a repeating event: the day from calendar_list, to change only that one. With " and after" behind it: that one and all after it. Leave out: all of them.'),
    title: text('What it is called.'),
    start: text('The person\'s local time: 2026-12-24T15:00. For a whole day: 2026-12-24.'),
    end: text('The same way. For a whole day: the day after the last one.'),
    where: text('The place.'),
    notes: text('More about it.'),
    repeat: text('For add: an iCalendar rule, such as FREQ=WEEKLY;BYDAY=MO.'),
    remind: whole('Reminder on their devices, minutes before it starts. -1: none.'),
    people: list('For add and change: whom to invite. A mail address, or a name in the contacts.'),
    says: text('For answer.', { enum: ['yes', 'maybe', 'no'] }),
    calendar: text('For add: the name of the calendar. Default: the first one.'),
  }, ['action']),
  tool('calendar_list', 'See what is in the person\'s calendars between two days, and when they are free.', {
    from: text('First day, such as 2026-12-24.'),
    to: text('Last day. Default: the same day.'),
    words: text('Only events with these words.'),
  }, ['from']),
  tool('connection_find', 'Find tools of the person\'s connected services by what they do. Gives their names, what they need and how to call them with connection_use.', {
    words: text('What you want to do, in 1 to 4 English words. Leave out to list all names.'),
  }),
  tool('connection_use', 'Use one tool that connection_find gave you.', {
    tool: text('Its full name, such as notes/create_note.'),
    input: { type: 'object', description: 'What the tool needs, by the names of its fields.' },
  }, ['tool', 'input']),
  tool('contacts_find', 'Look up mail addresses, phone numbers and birthdays in the person\'s contacts.', { words: text('A name, an address or a number.') }, ['words']),
  tool('contacts_add', 'Save somebody in the person\'s contacts, or add an address or a number to somebody who is there. It changes and removes nothing.', {
    name: text('For somebody new: the whole name.'), id: text('For somebody who is there: the id from contacts_find.'),
    mails: list('Mail addresses.'), phones: list('Phone numbers, best with the country in front.'), work: text('Company.'),
  }, []),
  tool('mail_find', 'List or search the person\'s mail, newest first. Gives id, date, sender and subject of up to 20, and says what is a newsletter or automatic.', {
    words: text('Words in the mail.'),
    from: text('Part of the sender\'s name or address.'),
    since: text('First day, such as 2026-12-24.'),
    unread: yes('Only mail that was not read yet.'),
    folder: text('inbox, sent, drafts, archive, spam, trash or the name of a folder. Default inbox.'),
  }),
  tool('mail_move', 'Move mail, or mark it as read. Moving asks the person once for all ids of a call. The trash is the most that can happen to a mail.', {
    ids: list('Ids from mail_find, up to 50.'),
    to: text('read, unread, archive, trash, spam, inbox or the name of a folder.'),
  }, ['ids', 'to']),
  tool('mail_read', 'Read one mail.', {
    id: text('The id from mail_find.'),
    save: yes('Also save its attachments in ~/Beeko.'),
  }, ['id']),
  tool('mail_write', 'Write a mail. With send true it goes out after the person allows it on their phone. Without send it only becomes a draft. They see the whole mail there, so do not show it in the chat first.', {
    to: list('Mail addresses.'),
    subject: text('The subject.'),
    text: text('The mail, ready to send, in the person\'s name and in the language of the receiver.'),
    copy: list('Addresses that get a copy.'),
    answers: text('The id of the mail this answers.'),
    files: list('Paths of files to attach.'),
    send: yes('true when the person wants it sent. They still allow it on their phone. Default: only a draft.'),
  }, ['to', 'subject', 'text']),
];
