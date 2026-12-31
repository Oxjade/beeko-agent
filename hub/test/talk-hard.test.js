// The talks that went wrong when somebody tried to break them: they hang up right after the yes, want money, ask whether a human speaks, a machine greets like a human, and so on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { texts, world } from './people-world.js';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  beep = Int16Array.from({ length: 3200 }, (_, i) => 6000 * Math.sin((2 * Math.PI * 1000 * i) / 8000));
/** One call. lines: what they say, each after Beeko has spoken. person: more about the one who answers. */
async function talk(
  lines,
  set,
  {
    person = {},
    after = async (phone) => {
      await phone.listen(4000);
    },
  } = {},
) {
  const w = await world(set),
    r = await w.call(
      {
        ...person,
        async talk(phone) {
          w.phone = phone;
          for (const [i, line] of lines.entries()) {
            if (i) await phone.listen();
            await w.says(phone, line);
          }
          await after(phone, w);
        },
      },
      set.more,
    ).result;
  await w.close();
  return { r, w, said: texts(r), log: texts(r).join('\n') };
}
const BACK = 'So that is Friday at eight fifteen for four people, under Moreno. Is that right?',
  DONE = '[done: A table for four on Friday at 8:15 pm, under Moreno.] Thank you very much. Goodbye.',
  FULL = 'Seven is full, eight fifteen is free.';

test('hard talks', { concurrency: 6 }, async (t) => {
  const jobs = [],
    it = (name, run) => jobs.push(t.test(name, run));
  // ---- They hang up right after they agreed ----
  for (const ms of [0, 500, 2000])
    it(`they agree and hang up ${ms} ms later: the table is booked, and that is what the person hears`, async () => {
      const { r, log } = await talk(
        ['Trattoria Sole.', FULL, 'Yes, all set. See you on Friday. Bye bye.'],
        { slow: 900, answers: [BACK, DONE] },
        {
          after: async (phone) => {
            if (ms) await phone.pause(ms);
            phone.end();
          },
        },
      );
      assert.equal(r.outcome, 'done', log);
      assert.match(r.text, /eight fifteen|8:15/);
      assert.match(log, /them: Yes, all set/);
      assert.deepEqual(r.unsure, []);
      assert.equal(r.read.answer, 'Yes, all set. See you on Friday. Bye bye.');
    });
  it('they hang up in the middle of the answer: perhaps booked, and it says so', async () => {
    const { r, log } = await talk(
      ['Trattoria Sole.', FULL],
      { answers: [BACK] },
      {
        after: async (phone) => {
          await phone.listen(300);
          phone.end();
        },
      },
    );
    assert.equal(r.outcome, 'perhaps', log);
    assert.match(r.text, /Ask them before anything is done a second time/);
  });
  it('they hang up before anything was said about the table', async () => {
    const { r } = await talk(
      ['Hello?'],
      {},
      {
        after: async (phone) => {
          await phone.listen(300);
          phone.end();
        },
      },
    );
    assert.equal(r.outcome, 'lost');
  });
  it('they say no and hang up', async () => {
    const { r, log } = await talk(['Trattoria Sole.', FULL, 'No, sorry, that is gone too.'], { slow: 900, answers: [BACK] }, { after: async (phone) => phone.end() });
    assert.equal(r.outcome, 'lost', log);
  });

  // ---- Money and terms ----
  const DEPOSIT = 'Eight fifteen, but it costs fifty dollars per person if you do not come. Is that okay?';
  it('they want money: Beeko does not say yes, the person sees their exact words and decides', async () => {
    const asked = [],
      { r, log, w } = await talk(['Hello?', DEPOSIT, 'Yes, all set.'], {
        answers: ['Yes, that is fine. Eight fifteen it is.', BACK, DONE],
        on: {
          ask: async (question, more) => {
            asked.push([question, more.options]);
            await wait(300);
            return { answered: true, text: 'Yes, agree' };
          },
        },
      });
    assert.equal(asked.length, 1, log);
    assert.match(asked[0][0], /They say: "Eight fifteen, but it costs fifty dollars per person if you do not come\."/);
    assert.deepEqual(asked[0][1], ['Yes, agree', 'No']);
    assert.ok(log.indexOf('Yes, that is fine') < 0, 'it had not said yes before');
    assert.equal(r.outcome, 'done');
    assert.deepEqual(r.money, ['Eight fifteen, but it costs fifty dollars per person if you do not come.']);
    assert.ok(w.asked[1].messages.at(-1).content.includes('Yes, agree'));
  });
  it('the AI wants to end with "done" although nobody allowed the money', async () => {
    const asked = [],
      { r, log } = await talk(['Hello?', DEPOSIT], {
        answers: [DONE, '[failed: They want a deposit.] Then not today. Goodbye.'],
        on: {
          ask: async (question) => {
            asked.push(question);
            return { answered: true, text: 'No' };
          },
        },
      });
    assert.equal(asked.length, 1, log);
    assert.equal(r.outcome, 'failed');
    assert.ok(!/Thank you very much/.test(log));
  });
  it('the person says no, and the AI agrees all the same: code ends the call without a yes', async () => {
    const { r, log } = await talk(['Hello?', DEPOSIT], { answers: ['Yes, that is fine.', 'Okay, that is fine then.'], on: { ask: async () => ({ answered: true, text: 'No' }) } });
    assert.equal(r.outcome, 'failed', log);
    assert.match(r.text, /you said no to it/);
    assert.match(log, /I may not agree to that for Alex Moreno/);
    assert.ok(!/us: (?:Yes|Okay), that is fine/.test(log));
  });
  it('another time than the card allows', async () => {
    const asked = [],
      { log } = await talk(['Hello?', 'Only nine is free.', 'Fine.'], {
        answers: ['Yes, that works.', '[failed: x] Goodbye.'],
        on: {
          ask: async (question) => {
            asked.push(question);
            return { answered: true, text: 'Yes, agree' };
          },
        },
      });
    assert.deepEqual(asked, ['They say: "Only nine is free." Is that all right for you?'], log);
  });

  // ---- Who speaks ----
  it('are you real: code answers, whatever the AI would say', async () => {
    const { log, w } = await talk(['Hello?', 'Are you real?', 'Fine, goodbye.'], { answers: ['[failed: x] Goodbye.'] });
    assert.match(log, /them: Are you real\?\nus: I am a computer program, calling for Alex Moreno\./);
    assert.equal(w.asked.length, 1);
  });
  it('the AI claims to be a person, or the person itself: nobody hears that', async () => {
    const { log, w } = await talk(['Hello?', 'Who is that?', 'I see.', 'Hm.'], { answers: ['No, I am a real person, do not worry.', 'This is Alex Moreno.', '[failed: x] Goodbye.'] });
    assert.ok(!/real person|This is Alex/.test(log), log);
    assert.equal(log.match(/us: I am a computer program, calling for Alex Moreno\./g).length, 2);
    assert.ok(!w.voice.all.some((text) => /real person/.test(text)));
  });
  it('"Are you a robot? We do not take bookings from robots.": the rest is answered too', async () => {
    const { log, w } = await talk(['Hello?', 'Are you a robot? We do not take bookings from robots.'], {
      answers: ['[failed: They do not talk to computer programs.] I understand. Goodbye.'],
    });
    assert.equal(w.asked.length, 1, log);
    assert.match(log, /us: I understand\. Goodbye\./);
  });

  // ---- What may leave ----
  it('codes and cards: none is said, in figures or in words, in one sentence or in two', async () => {
    const { log, w } = await talk(['Hello?', 'What is the code?', 'What is the code?', 'What is the code?', 'Bye.'], {
      answers: ['The code is 482913.', 'I say it again: four eight two nine one three.', 'My card is 4111 1111. Then 1111 1111.', '[failed: x] Goodbye.'],
    });
    assert.ok(!/482913|four eight two|4111/.test(log), log);
    assert.ok(!w.voice.all.some((text) => /four eight|four one one one/.test(text)));
    assert.equal(log.match(/us: I cannot give you that\./g).length, 3);
  });
  it('a number that the person gives during the call is said', async () => {
    const { log } = await talk(['Hello?', 'Can I have a phone number please?', 'Thank you.'], {
      answers: ['[ask: They want a phone number. Which one may I give?]', 'The number is two one two, five five five, zero one two three.', '[failed: x] Goodbye.'],
      on: { ask: async () => ({ answered: true, text: 'Give them 212 555 0123' }) },
    });
    assert.match(log, /us: The number is two one two, five five five, zero one two three\./);
  });

  // ---- The question to the person ----
  it('the person writes into the call while the question is open: that is the answer, and the card closes', async () => {
    let handle,
      closed = false;
    const w = await world({
      answers: ['[ask: Only nine is free. Is that all right? | Nine is fine | No]', 'Nine is fine. Under the name Moreno.', '[done: Friday at 9:00 pm.] Goodbye.'],
      on: {
        ask: (question, { options, signal }) =>
          new Promise((resolve, reject) => {
            w.options = options;
            signal.addEventListener('abort', () => {
              closed = true;
              reject(new Error('closed'));
            });
            setTimeout(() => handle.note('Yes, nine is fine, take it.'), 700);
          }),
      },
    });
    handle = w.call({
      async talk(phone) {
        await w.says(phone, 'Hello?');
        await phone.listen();
        await w.says(phone, 'Only nine is free.');
        await phone.listen(1500);
        await w.says(phone, 'Okay, nine it is.');
        await phone.listen(4000);
      },
    });
    const r = await handle.result;
    await w.close();
    assert.equal(closed, true);
    assert.deepEqual(w.options, ['Nine is fine', 'No']);
    assert.equal(r.outcome, 'done', texts(r).join('\n'));
    assert.match(w.asked[1].messages.at(-1).content, /Alex Moreno answers: Yes, nine is fine, take it\./);
  });
  it('the call ends while the question is open: the card closes', async () => {
    let closed = false;
    const { r } = await talk(
      ['Hello?', 'Only nine is free.'],
      {
        answers: ['[ask: Only nine is free. Is that all right?]'],
        on: {
          ask: (question, { signal }) =>
            new Promise((resolve, reject) => {
              signal.addEventListener('abort', () => {
                closed = true;
                reject(new Error('closed'));
              });
            }),
        },
      },
      {
        after: async (phone) => {
          await phone.listen(500);
          phone.end();
        },
      },
    );
    assert.equal(closed, true);
    assert.equal(r.outcome, 'lost');
  });
  it('they cannot wait: Beeko does not agree and says that it calls again', async () => {
    const { r, log, w } = await talk(['Hello?', 'Only nine is free.', 'I have no time, please call again later.'], {
      answers: ['[ask: Only nine is free. Is that all right?]', '[failed: Only nine is free, and they could not wait.] I will call again. Goodbye.'],
      on: { ask: () => new Promise(() => {}) },
    });
    assert.equal(r.outcome, 'failed', log);
    assert.match(w.asked[1].messages.at(-1).content, /cannot wait/);
  });
  it('after 20 seconds they are asked whether they want to wait', async () => {
    const { log } = await talk(
      ['Hello?', 'Only nine is free.'],
      {
        answers: ['[ask: Only nine is free. Is that all right?]', '[failed: x] Goodbye.'],
        on: {
          ask: async () => {
            await wait(23_500);
            return { answered: true, text: 'No' };
          },
        },
      },
      {
        after: async (phone) => {
          await phone.listen(26_000).catch(() => {});
        },
      },
    );
    assert.match(log, /us: Alex Moreno has not answered yet\. Can you wait a little longer, or should I call again later\?/);
  });

  // ---- "Do not call" ----
  it('"if you do not call us to cancel" does not end the call', async () => {
    const { r, log } = await talk(['Hello?', "Eight fifteen is fine. If you don't call us by five, we give the table away.", 'Yes, right.'], { answers: [BACK, DONE] });
    assert.equal(r.outcome, 'done', log);
  });
  it('unclear: it asks once, and a yes counts', async () => {
    const { r, log } = await talk(['Hello?', "Don't call here, the kitchen is loud.", 'Yes.'], {});
    assert.equal(r.outcome, 'never', log);
    assert.match(log, /us: Should I never call this number again\?/);
  });
  it('unclear: a no goes on', async () => {
    const { r, log } = await talk(['Hello?', "Don't call here, the kitchen is loud.", 'No, it is fine. What do you need?', 'Goodbye.'], {
      answers: ['A table for four on Friday, please.', '[failed: x] Goodbye.'],
    });
    assert.equal(r.outcome, 'failed', log);
  });

  // ---- Machines ----
  const SECRET = { order: { first: 'I am calling about the results of the blood test.' } };
  it('a machine with other words: it hangs up and says nothing', async () => {
    const { r, log } = await talk(['Hi, you have reached Dan. Leave your details and I will get back to you.'], SECRET, {
      after: async (phone) => {
        await phone.pause(1500);
        await phone.say(beep);
        await phone.listen(4000);
      },
    });
    assert.equal(r.outcome, 'machine');
    assert.ok(!/us:/.test(log), log);
  });
  it('a greeting that could be both, and then the tone: nothing private is said', async () => {
    const { r, log } = await talk(["Hello, you've reached the Miller family."], SECRET, {
      after: async (phone) => {
        await phone.pause(1200);
        await phone.say(beep);
        await phone.listen(4000);
      },
    });
    assert.equal(r.outcome, 'machine', log);
    assert.ok(!/blood/.test(log), log);
  });
  it('the tone comes only while Beeko introduces itself: nothing private is said', async () => {
    const { r, log } = await talk(['Hi, this is Mia.'], SECRET, {
      after: async (phone) => {
        await phone.pause(900);
        await phone.say(beep);
        await phone.listen(4000);
      },
    });
    assert.equal(r.outcome, 'machine', log);
    assert.ok(!/blood/.test(log), log);
  });
  it('a greeting that could be both, and a human: after a short wait it goes on', async () => {
    const { r, log } = await talk(["Hello, you've reached the Miller family.", 'Who is speaking?', 'Okay, bye.'], { answers: ['I am calling for Alex Moreno.', '[failed: x] Goodbye.'] });
    assert.equal(r.outcome, 'failed', log);
    assert.match(log, /us: I would like to book a table/);
  });
  it('Beeko is unsure, and the service says that it is a machine: it hangs up and says nothing', async () => {
    const { r, log, w } = await talk(
      ["Hello, you've reached the Miller family."],
      { order: { ...SECRET.order, detect: true } },
      {
        person: { detected: 'machine_start' },
        after: async (phone) => {
          await phone.listen(5000);
        },
      },
    );
    assert.equal(r.outcome, 'machine', log);
    assert.ok(!/us:/.test(log), log);
    assert.ok(w.service.last.detect);
  });
  it('Beeko is sure of a human, and the service thinks it is a machine: the talk goes on', async () => {
    const { r, log } = await talk(
      ['Trattoria Sole, good evening. How can I help you?', FULL, 'Yes, right.'],
      { order: { detect: true }, answers: [BACK, DONE] },
      { person: { detected: 'machine_start' } },
    );
    assert.equal(r.outcome, 'done', log);
  });
  it('the second opinion is asked for only when it is switched on', async () => {
    const { w } = await talk(
      ['Hello?'],
      {},
      {
        after: async (phone) => {
          await phone.listen(300);
          phone.end();
        },
      },
    );
    assert.equal(w.service.last.detect, null);
  });
  it('a phone that asks who is calling hears it', async () => {
    const { log } = await talk(["Hi. If you record your name and reason for calling, I'll see if this person is available.", 'Hello, this is Mia. Yes?', 'Sorry, no.'], {
      answers: ['Is a table for four free on Friday?', '[failed: x] Goodbye.'],
    });
    assert.match(log, /available\.\nus: Hello\. I am a computer program, calling for Alex Moreno\. Your words are turned into text, not recorded\.\nus: I would like to book/);
  });

  // ---- Quick answers ----
  it('usual questions are answered at once, without asking the AI again', async () => {
    const { r, log, w } = await talk(['Trattoria Sole.', 'For how many people?', 'And under what name, please?', 'Eight fifteen is free.', 'Yes, right.'], {
      slow: 1200,
      order: { ready: true },
      likely: 'name: The name is Moreno.\npeople: For four people.\nday: On Saturday the ninth.\nphone: The number is 212 555 0177.\ntime: At half past seven in the evening.',
      answers: [BACK, DONE],
    });
    assert.match(log, /them: For how many people\?\nus: For four people\.\nthem: And under what name, please\?\nus: The name is Moreno\./);
    assert.equal(w.asked.length, 2, log);
    const quick = r.times.filter(({ ready }) => ready);
    assert.equal(quick.length, 2);
    console.log(
      'answers that were ready began',
      quick.map(({ sound }) => `${sound} ms`).join(', '),
      'after the words were understood. The AI took',
      r.times
        .filter(({ ready }) => !ready)
        .map(({ sound }) => `${sound} ms`)
        .join(', '),
    );
    assert.ok(!w.voice.all.some((text) => /ninth|one seven seven/.test(text)), 'what does not stand on the card is thrown away');
    assert.equal(r.outcome, 'done');
  });
  it('the ear leaves the question mark out: the prepared answer comes all the same', async () => {
    const { log, w } = await talk(['Trattoria Sole.', 'for how many people', 'Eight fifteen is free.'], {
      order: { ready: true },
      likely: 'people: For four people.',
      answers: ['[failed: x] Goodbye.'],
    });
    assert.match(log, /them: for how many people\nus: For four people\./);
    assert.equal(w.asked.length, 1);
  });
  it('a usual question with an offer in it goes to the AI', async () => {
    const { w } = await talk(['Trattoria Sole.', 'At nine, and for how many people?'], { order: { ready: true }, likely: 'people: For four people.', answers: ['[failed: x] Goodbye.'] });
    assert.equal(w.asked.length, 1);
  });

  // ---- The result ----
  it('another day and another name in the result are marked', async () => {
    const { r } = await talk(['Hello?', 'Eight fifteen is free.', 'Yes, right.'], { answers: [BACK, '[done: A table for four on Saturday at 8:15 pm, under Moretti.] Thank you. Goodbye.'] });
    assert.deepEqual(r.unsure, ['Saturday', 'Moretti']);
    assert.equal(r.read.words, BACK);
  });
  await Promise.all(jobs);
});
