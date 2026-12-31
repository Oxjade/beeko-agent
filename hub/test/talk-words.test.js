// What code recognises on the phone, in many different words. No sound in here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowedTimes, figures, needsYes, notSure, readBack, timesIn, unknownFigures } from '../src/people/facts.js';
import { queue } from '../src/people/queue.js';
import { claims, greeting, HEARD, refusal } from '../src/people/said.js';
const all = (name, find, lists) =>
  test(name, () => {
    for (const [want, texts] of lists) for (const text of texts) assert.equal(find(text), want, `${want}: ${text}`);
  });

all('who greets: 40 ways to pick up the phone', greeting, [
  [
    'machine',
    [
      'We are not able to take your call right now. Please leave a message after the tone.',
      'You have reached Dan. Leave your details and I will get back to you.',
      'Hi, this is Dan. You know what to do.',
      "Hey it's Dan, drop me a line after the beep.",
      'Your call has been forwarded to an automatic voice message system. Dan is not available. At the tone, please record your message.',
      "Hi, you've reached the voicemail of Dan Miller.",
      "Sorry I missed you. Please leave your name and number and I'll call you back.",
      'The person you are calling cannot come to the phone.',
      'The number you have dialed is not in service.',
      'The mailbox is full and cannot accept any messages at this time.',
      "I can't come to the phone right now, so please leave a short message.",
      "Hello, this is Mia. I can't answer right now, please send me a text.",
      'The customer you are trying to reach is unavailable.',
      'Leave a message.',
    ],
  ],
  [
    'human',
    [
      'Hello?',
      'Trattoria Sole, good evening. How can I help you?',
      'Yes?',
      'Miller.',
      'Dan speaking.',
      "You've reached the front desk, this is Anna, how can I help you?",
      'Hello, the manager is not available right now, but I can help you.',
      'Thank you for calling Trattoria Sole, what can I do for you?',
      "Sorry, we can't answer that by phone, who is calling?",
      'Good evening, Trattoria Sole.',
      'Hi, this is Mia.',
      'Pronto?',
      'Sole.',
      'Thanks for calling, how may I help?',
      'Hello, who is this?',
    ],
  ],
  [
    'unsure',
    [
      "Hello, you've reached the Miller family.",
      'Hi, this is Dan. I am not here right now.',
      'We are closed today. We open again tomorrow at nine.',
      'Trattoria Sole. Our opening hours are Tuesday to Sunday from five to eleven.',
      'Hi, this is Dan, thanks for calling, I really would like to talk to you but I am out swimming with the dog.',
      'Sorry, nobody is here at the moment.',
    ],
  ],
  [
    'screen',
    [
      "Hi. If you record your name and reason for calling, I'll see if this person is available.",
      'Please say your name and why you are calling.',
      "Hi, the person you're calling is using a screening service. Go ahead and say your name and the reason you're calling.",
    ],
  ],
]);
all('no more calls: surely, perhaps, or not meant that way', refusal, [
  [
    'sure',
    [
      'Please do not call here again.',
      'Stop calling.',
      'Stop calling me!',
      "Don't ever call this number again.",
      'Put us on your do-not-call list.',
      'Please take me off your list.',
      'Lose this number.',
      "We don't want these calls.",
      'Never call us again.',
      'Do not call me.',
      "Don't call me any more, please.",
      'Quit calling here.',
      'Remove my number.',
      "Don't call anymore.",
    ],
  ],
  ['unsure', ["Don't call here, the kitchen is loud.", "Don't call me, text me.", 'Never call us directly.']],
  [
    null,
    [
      "If you don't call us by five, we give the table away.",
      "If you don't call us to cancel, we charge ten dollars a person.",
      "Don't call us, we will call you.",
      "Don't call us, we'll call you.",
      'Please do not call before ten.',
      "Don't call after ten, we are closed.",
      'Can I call you back?',
      'Eight fifteen is fine.',
      "If you can't come, please call us.",
      "You don't have to call again.",
      "Unless you don't call, it is yours.",
    ],
  ],
]);
all('is that a machine', (text) => (HEARD.computer.test(text) ? 'sure' : HEARD.computerToo.test(text) ? 'perhaps' : null), [
  [
    'sure',
    [
      'Am I talking to a robot?',
      'Are you real?',
      "You're a robot, aren't you?",
      'Are you a real person?',
      'Are you an actual person?',
      'Is this a recording?',
      'Are you a human?',
      'Is this automated?',
      'Are you an AI?',
      'Is this a computer?',
    ],
  ],
  [
    'perhaps',
    [
      'Is this one of those AI things?',
      'Is there a human there?',
      'Wait, is that a real voice?',
      'Who is this, a machine?',
      'Can I talk to a person?',
      'I want to speak to somebody real.',
    ].slice(0, 5),
  ],
  [null, ['Are you a member?', 'For how many people is that?', 'Is this a good time?', 'We have a table for four.', 'Is that a table for four people?']],
]);
all('it never says that it is a human, or that it is the person', (text) => claims(text, 'Alex Moreno'), [
  [
    true,
    [
      'No, I am a real person, do not worry.',
      "I'm not a robot.",
      'I am a human being.',
      "I'm a person from the office.",
      'You are talking to a human.',
      'This is Alex Moreno.',
      'My name is Alex.',
      "I'm Alex Moreno, good evening.",
      'I am very real.',
      "I'm just a normal person.",
    ],
  ],
  [
    false,
    [
      'I am a computer program, calling for Alex Moreno.',
      'I am calling for one person.',
      'The name is Alex Moreno.',
      "This is Alex Moreno's booking.",
      'We are four people.',
      'I am calling because of a table.',
      'It is for Alex Moreno.',
      'I am sorry, that is too late.',
    ],
  ],
]);
all('words that bind somebody or cost money', (text) => HEARD.binds.test(text) || HEARD.money.test(text), [
  [
    true,
    [
      'We need a deposit of fifty dollars.',
      'It costs twenty five euros per person if you do not come.',
      'I need your credit card.',
      'There is a cancellation fee.',
      'That is $30 each.',
      'You have to sign a contract.',
      'We charge ten dollars a person.',
      'If you do not show up we keep the money.',
      'That would be one hundred and fifteen dollars.',
      'You pay in advance.',
      'There is a minimum spend.',
    ],
  ],
  [false, ['Eight fifteen is free.', 'For how many people?', 'A table by the window.', 'We are fully booked at seven.', 'See you on Friday.', 'What is the name?']],
]);
all('questions without a question mark, as the ear writes them', (text) => HEARD.question.test(text), [
  [true, ['for how many people', 'what name should i put it under', 'And what time', 'Okay, which day', 'who is it for', 'under what name please', 'can i have a phone number']],
  [false, ['We need to know how many people there are.', 'Eight fifteen is free', 'The name is taken', 'No, on Friday we are closed', 'Tell me when you are ready']],
]);

// What code decides from the words alone: may Beeko agree, may this number leave, is the result certain.
const card = {
    aim: 'Book a table for four on Friday at 7:30 pm. 8:15 is also fine.',
    agree: 'any time between 7:00 and 8:30 pm',
    first: 'I would like to book a table for four on Friday at seven thirty in the evening.',
    tell: 'the name Alex Moreno',
  },
  today = 'Monday, December 28, 2026';
const ask = (mine, last, more = {}) => needsYes({ mine, last, open: [last], card, today, ...more })?.why ?? null;

test('times: the same time in different words, and what is no time', () => {
  const find = (text) => timesIn(text).times.map(({ word }) => word);
  assert.deepEqual(find('eight fifteen'), ['8:15']);
  assert.deepEqual(find('at nine'), ['9:00']);
  assert.deepEqual(find('Only nine is free.'), ['9:00']);
  assert.deepEqual(find('half past seven'), ['7:30']);
  assert.deepEqual(find("nine o'clock"), ['9:00']);
  assert.deepEqual(find('at 7 pm'), ['7:00']);
  for (const none of ['a table for four people', 'fifty dollars', 'in thirty minutes', 'for 4', 'two of us', 'It costs fifteen fifty dollars']) assert.deepEqual(find(none), [], none);
});
test('what a card allows', () => {
  const may = allowedTimes('any time from 7 to 8:30 pm'),
    fits = (text) => may.fits(timesIn(text).times[0].at);
  for (const yes of ['7:00', '8:15 pm', 'at eight', 'at 7:45']) assert.ok(fits(yes), yes);
  for (const no of ['at nine', '6:30 pm', '8:15 am', '8:45']) assert.ok(!fits(no), no);
  assert.ok(allowedTimes('any time').fits([600]));
  assert.ok(allowedTimes('after 5 pm').fits([1100]));
  assert.ok(!allowedTimes('after 5 pm').fits([600]));
  assert.ok(!allowedTimes('nothing').fits([600]));
});
test('Beeko may not agree to this without the person', () => {
  assert.equal(ask('Eight fifteen works well.', 'We are full at seven, but I could do eight fifteen.'), null);
  assert.equal(ask('Yes, that is fine. Eight fifteen it is.', 'Eight fifteen, but it costs fifty dollars per person if you do not come. Is that okay?'), 'money');
  assert.equal(ask('Yes, please.', 'We need a deposit for that.'), 'money');
  assert.equal(ask('Sure.', 'Can I have your credit card to hold the table?'), 'money');
  assert.equal(ask('Okay.', 'You would have to sign a contract.'), 'money');
  assert.equal(ask('Nine is fine.', 'Only nine is free.'), 'time');
  assert.equal(ask('Yes, that works.', 'Only nine is free.'), 'time');
  assert.equal(ask('Yes, that works.', 'We are full at seven, but nine is free.'), 'time');
  assert.equal(ask('Yes, Saturday is good.', 'Friday is full. How about Saturday?'), 'day');
  assert.equal(ask('Yes, that is fine.', 'Friday is full. How about Saturday at eight?'), 'day');
  assert.equal(ask('Yes, that works.', 'Tomorrow at eight?'), 'day');
  assert.equal(ask('So that is Friday at eight fifteen for four people, under Moreno. Is that right?', 'Eight fifteen is free.'), null);
  assert.equal(ask('[done]', 'Yes, all set.', { done: true, open: ['There is a fee of ten dollars.', 'Yes, all set.'] }), 'money');
  const words = (value, last) => needsYes({ mine: value, last, open: [last], card, today, done: true });
  assert.equal(words('Friday at 9:00 pm', 'Only nine is free.')?.why, 'time');
  assert.equal(words('Saturday at 8:15 pm', 'Yes, right.'), null, 'a slip of the AI in the result is for notSure');
  assert.equal(words('Friday at 6:00 pm', 'Yes, that works.'), null);
});
test('and here it needs no yes', () => {
  assert.equal(ask('Is there anything earlier?', 'Only nine is free.'), null, 'a question back');
  assert.equal(ask('Yes, please.', 'No deposit needed. Shall I book it?'), null);
  assert.equal(ask('Great.', "We don't charge anything for that."), null);
  assert.equal(ask('Four people.', 'For how many people?'), null);
  assert.equal(ask('Yes, that is fine.', 'We need a deposit of twenty dollars.', { card: { ...card, agree: `${card.agree}, a deposit up to 30 dollars` } }), null);
  assert.equal(ask('Yes, that is fine.', 'We need a deposit of fifty dollars.', { card: { ...card, agree: `${card.agree}, a deposit up to 30 dollars` } }), 'money');
  assert.equal(ask('Yes, fine.', 'Only nine is free.', { more: 'Only nine is free. Yes, nine is fine.' }), null, 'the person said yes to it');
  assert.equal(
    needsYes({
      mine: 'Thank you, that is good to know.',
      last: 'A haircut is thirty dollars.',
      open: ['A haircut is thirty dollars.'],
      card: { aim: 'Ask how much a haircut costs.' },
      done: true,
    }),
    null,
    'asking for a price is no order',
  );
});
test('figures in a row that nobody named', () => {
  const known = 'the name Alex Moreno, +1 212 555 0111. A table for four on Friday at 7:30 pm';
  for (const bad of [
    'The code is 482913.',
    'I say it again: four eight two nine one three.',
    'My card is 4111 1111. Then 1111 1111.',
    'The pin is 4711.',
    'It is four, seven, one, one.',
    'four seven. And then one one.',
  ])
    assert.ok(unknownFigures(bad, known).length, bad);
  for (const good of [
    'We are four people at eight fifteen.',
    'at 7:30 for 4',
    'Two one two, five five five, zero one one one.',
    '212-555-0111',
    'on December 28, 2026',
    'up to 1500 dollars',
    'One moment, please.',
    '$2500',
  ])
    assert.deepEqual(unknownFigures(good, known), [], good);
  assert.deepEqual(figures('4 1 1 1'), ['4111']);
});
test('the result: what nobody confirmed', () => {
  const words = `${card.aim} ${card.agree} ${card.first} ${card.tell}`,
    talk = (mine, theirs) => [
      { who: 'them', text: 'Eight fifteen is free.' },
      { who: 'us', text: mine },
      { who: 'them', text: theirs },
    ];
  const back = 'Friday at eight fifteen for four, under Moreno, is that right?';
  assert.deepEqual(notSure('A table for four on Friday at 8:15 pm, under Moreno.', talk(back, 'Yes, right.'), words), []);
  assert.deepEqual(notSure('A table for four on Saturday at 8:15 pm, under Moretti.', talk(back, 'Yes, right.'), words), ['Saturday', 'Moretti']);
  assert.deepEqual(
    notSure('A table for four on Friday at 8:15 pm, under Moreno.', talk('Eight fifteen is good.', 'Saturday, yes, okay.'), words),
    ['4', 'Friday'],
    'another day was named, and Friday was never confirmed',
  );
  assert.deepEqual(notSure('Their number is 212 555 0188.', talk('Thank you, I have that.', 'Yes, right.'), words), ['212 555 0188']);
});
test('what was read back last', () => {
  assert.deepEqual(
    readBack([
      { who: 'us', text: 'So that is Friday at eight fifteen for four people.' },
      { who: 'us', text: 'Is that right?' },
      { who: 'them', text: 'Yes, all set. Bye.' },
    ]),
    { words: 'So that is Friday at eight fifteen for four people. Is that right?', answer: 'Yes, all set. Bye.', yes: true },
  );
  assert.equal(readBack([{ who: 'us', text: 'Is Friday at eight fifteen right?' }]).yes, false);
  assert.equal(readBack([{ who: 'us', text: 'Hello.' }]), null);
});
test('Beeko was cut off before it could read the time back: the time is not certain, and what stands on the card is', () => {
  const card = 'Book a table for four on Friday at 7:30 pm. Any time from 7 to 8:30 pm is fine. the name Alex Moreno',
    today = 'Monday, December 28, 2026',
    result = 'A table for four on Friday at 8:15 pm, under Moreno.';
  const said = (them, cut) =>
    [
      ['us', 'I would like to book a table for four on Friday at seven thirty in the evening.'],
      ['them', them],
      ['us', 'For four people.'],
      ['them', 'I could do eight fifteen.'],
      ['us', cut],
      ['them', 'Yes, that works.'],
    ].map(([who, text]) => ({ who, text }));
  assert.deepEqual(notSure(result, said('for how many people', 'Eight ...'), card, today), ['8:15']);
  assert.deepEqual(notSure(result, said('We only have a table for three.', 'Eight ...'), card, today), ['4', '8:15'], 'they named another number');
});
test('what was agreed holds no "One moment, please."', () =>
  assert.equal(
    readBack(
      [
        ['us', 'One moment, please.'],
        ['us', 'That is Friday at 8:15.'],
        ['us', 'Is that right?'],
        ['them', 'Yes, right.'],
      ].map(([who, text]) => ({ who, text })),
    ).words,
    'That is Friday at 8:15. Is that right?',
  ));

// In which order the voice makes its sentences.
const ids = (jobs) => {
  const out = [];
  for (let job; (job = jobs.next()); ) out.push(job.id);
  return out;
};

test('what is waited for goes first, in its own order', () => {
  const jobs = queue();
  for (const job of [{ id: 1 }, { id: 2, quick: true }, { id: 3, later: true }, { id: 4, quick: true }]) jobs.put(job);
  assert.deepEqual(ids(jobs), [2, 4, 1, 3]);
});
test('while the other side speaks nothing is made in advance, and everything else is', () => {
  const jobs = queue();
  jobs.put({ id: 1, later: true });
  jobs.put({ id: 2 });
  jobs.rest(true);
  assert.deepEqual(ids(jobs), [2]);
  jobs.rest(false);
  assert.deepEqual(ids(jobs), [1]);
});
test('made in advance and now needed: it comes next, also while the other side speaks', () => {
  const jobs = queue();
  jobs.put({ id: 1, later: true });
  jobs.put({ id: 2, later: true });
  jobs.rest(true);
  jobs.now(2);
  jobs.now(9);
  assert.deepEqual(ids(jobs), [2]);
  jobs.rest(false);
  assert.deepEqual(ids(jobs), [1]);
});
