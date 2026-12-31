// What a card shows, and when a press on it counts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './still.js';

const { compare, direction, heart, read, remarks, requestOf, whole } = await import('../src/exact.js');
const { createGuard, createHold } = await import('../src/press.js');
const { actionOf, endingOf, iconOf, leadsTo, needsLock } = await import('../src/card-sheet.js');
const { createTimer } = await import('../src/cards.js');

const shown = (text) => read(text).lines.map((line) => (line.blank ? `[${line.blank} empty]` : line.pieces.map(({ kind, shown: words }) => (kind === 'text' ? words : `<${words}>`)).join(''))).join('\n');
const notes = (text) => [...read(text).notes].sort().join(' ');

test('nothing of the exact text gets lost', () => {
  const texts = ['', 'df -h', '\n', 'a\n\n\n\n\n\nb\n', 'x   ', '\ta\tb', `rm${' '.repeat(400)}-rf ~`, 'a\u202Eb\u2066c', '\u200b\u200b\u200b\u200b\u200b', 'Z\u0301\u0302\u0303\u0304\u0305lgo', 'cafe\u0301', '/home/אבג/דהו 1/x', 'сору', '日本（１）.pdf', '\ud83d ok', '👩‍👩‍👧 ❤️', '\\u{202e}', 'a\r\nb', '\u0000'];
  for (const text of texts) assert.equal(whole(read(text)), text, JSON.stringify(text));
  const signs = [...'ab -/\n\t \u202E\u200b\u0301אсｒ\u00a0'];
  let seed = 7;
  for (let round = 0; round < 300; round++) {
    const text = Array.from({ length: 40 }, () => signs[(seed = (seed * 16807) % 2147483647) % signs.length]).join('');
    assert.equal(whole(read(text)), text, JSON.stringify(text));
  }
  const start = process.cpuUsage();
  assert.equal(whole(read('ls -la '.repeat(3000))).length, 21_000);
  assert.ok(process.cpuUsage(start).user < 2_000_000, 'a very long text is read in good time');
});

test('what cannot be seen or looks like something else is marked', () => {
  assert.equal(shown('invoice\u202Efdp.exe'), 'invoice<\\u{202e}>fdp.exe');
  assert.equal(notes('invoice\u202Efdp.exe'), 'turns');
  assert.equal(shown('\\u{202e}x'), '<\\u{202e}>x', 'also when the server has already written it out');
  assert.equal(shown('a\u200bb'), 'a<\\u{200b}>b');
  assert.equal(shown(`ls${' '.repeat(40)}; rm x`), 'ls<40 spaces>; rm x');
  assert.equal(shown('    print(1)'), '    print(1)', 'ordinary indents stay');
  assert.equal(shown('echo a \nb'), 'echo a<1 space>\nb', 'a space at the end can be seen');
  assert.equal(shown('a\n\n\n\n\nb'), 'a\n[4 empty]\nb');
  assert.equal(shown('https://\u0430pple.com'), 'https://<\u0430>pple.com');
  assert.equal(notes('\uff52\uff4d -rf'), 'odd');
  assert.equal(shown('r\u0336m'), 'r<\\u{336}>m', 'a line through a letter');
});

test('in a command or an address, everything that only looks like ours is marked', () => {
  const lines = ['rm \u2013rf x', 'a \u2212x', 'rm \u2010rf', '\u2CA3ay', 'c\u2C9Fpy', '\u{1042C}', 'a \u01C0 b', 'a \u2223 b', '\u201Cx\u201D', 'a\u02BCb', 'a\u2032b', 'a\u02CBb', 'f\u0131le', '\u0251bc', '\u1D04opy', 'a\u3002b', '\u0585pen', '\u10E7', 'a\u05D5b', '\u0661\u0662', '\u1200', '\u146Fata', 'a\u0338b', 'x\u20E0', 'a\u{E0041}b', 'a\u00ADb', 'a\u{1D159}b', 'a\uFFFCb', 'cat file \u2026\u2026',
    '\uFF52\uFF4D -rf', '\u0441\u043E\u0440\u0443 x', 'rm \u4E00rf', 'cat \u65E5\u672C \uFF5C sh', 'echo \uFF02\u65E5\u672C; rm x \uFF02', 'rm \u0444\u0430\u0439\u043B \u2013rf', 'echo \u201C\u041F\u0440\u0438\u0432\u0435\u0442\u201D; rm x', 'https://evil.test\u2215a.good.com', 'https://\u0440\u0430ypal.com', 'https://good\uFF0Ecom'];
  for (const line of lines) {
    const found = read(line), marked = found.lines[0].pieces.filter(({ kind }) => !['text', 'turned'].includes(kind)).map(({ source }) => source).join('');
    const left = found.lines[0].pieces.filter(({ kind }) => ['text', 'turned'].includes(kind)).map(({ source }) => source).join('');
    assert.ok(marked, JSON.stringify(line));
    assert.doesNotMatch(left.replace(/[\u65E5\u672C\u0444\u0439\u043B\u041F\u0440\u0438\u0432\u0435\u0442\u0430]/g, ''), /[^\0-\x7F]/, JSON.stringify(line));
    assert.equal(whole(found), line);
  }
});

test('sentences of other languages are not covered with marks', () => {
  const lines = ['Привет, как дела? Всё хорошо — спасибо, и до завтра.', 'Отправь файл report.pdf Маше', 'открой ~/Документы/план и отчёт.txt', '今天天气很好，我们去公园吧。用pip安装A股', 'Καλημέρα, τι κάνεις; Όλα καλά, ο καφές είναι έτοιμος.', 'مرحبا، كيف حالك؟ الساعة ١٢.', 'שלום, מה שלומך? הכול טוב.', '파일을 여세요. PDF파일', 'ファイルを「開く」PDFファイル', 'เปิดไฟล์PDF', 'नमस्ते, आप कैसे हैं?', 'Đường Ưu tiên façade Łódź', '👩‍👩‍👧 ❤️ ok'];
  for (const line of lines) for (const prose of [false, true]) assert.deepEqual([...read(line, { prose }).notes], [], line);
  // In a sentence, a file name or a file, dashes and curly quotes are at home.
  for (const line of ['It’s “ready” – really … 5 € or 20 °C, m² and 5 µm', 'Budget – März 2026 (Kopie).pdf', 'Rent → 1,150', 'Kocaeli ışık']) assert.deepEqual([...read(line, { prose: true }).notes], [], line);
  assert.equal(notes('Budget – 2026.pdf'), 'odd');
  assert.deepEqual([...read('pаypal', { prose: true }).notes], ['odd'], 'a strange letter inside a word is marked everywhere');
  const start = process.cpuUsage();
  read('aа – '.repeat(20_000));
  assert.ok(process.cpuUsage(start).user < 3_000_000, 'a very long text is read in good time');
});

test('ordinary text of any language stays as it is', () => {
  for (const text of ['Отчёт 2024.pdf', '日本（１）.pdf', 'cafe\u0301 niño Straße', 'tar -czf x.tar.gz ~/a && ls | wc -l', '❤️ ok', 'Ελλάδα']) { assert.equal(shown(text), text); assert.equal(notes(text), ''); }
  assert.equal(shown('דוח 2024.pdf'), '<דוח> 2024.pdf', 'words from right to left stand on their own');
  assert.equal(notes('דוח 2024.pdf'), '');
  assert.equal(direction('Which one?'), 'ltr');
  assert.equal(direction('(1) איזה?'), 'rtl');
});

test('the remark is one plain sentence', () => {
  assert.equal(remarks(new Set(['gap'])), '');
  assert.equal(remarks(new Set(['odd'])), 'Look closely. This holds letters or signs that may not be what they look like. They are marked.');
  assert.equal(remarks(new Set(['turns', 'unseen', 'odd'])), 'Look closely. This holds signs that turn text around, signs that cannot be seen and letters or signs that may not be what they look like. They are marked.');
});

test('the name of a file and the place an address leads to stand out', () => {
  const part = (text, about) => { const at = heart(text, about); return at && text.slice(...at); };
  assert.equal(part('~/Documents/Money/Budget 2026.pdf', 'file'), 'Budget 2026.pdf');
  assert.equal(part('C:\\Users\\me\\a.txt', 'file'), 'a.txt');
  assert.equal(part('https://bank.com@evil.test/login?x=1', 'web'), 'bank.com@evil.test', 'all of it, so the trick shows');
  assert.equal(part('https://example.com/find/a.pdf', 'web'), 'example.com');
  assert.equal(part('rm ~/a', 'command'), null);
});

test('what leaves and what comes', () => {
  const rows = (before, after) => compare(before, after).map(({ how, text }) => `${{ out: '-', in: '+', same: ' ' }[how]}${text}`);
  assert.deepEqual(rows('Rent: 1,100\nInternet: 35', 'Rent: 1,150\nInternet: 35\nNew'), ['-Rent: 1,100', '+Rent: 1,150', ' Internet: 35', '+New']);
  assert.deepEqual(rows('', 'a\nb'), ['+a', '+b']);
  assert.deepEqual(rows('a', ''), ['-a']);
  assert.deepEqual(rows('a\nb\nc', 'a\nc'), [' a', '-b', ' c']);
});

/** A guard with a clock of its own, for a card that has arrived and was read. */
function card({ open = true } = {}) {
  let time = 100;
  const guard = createGuard({ clock: () => time });
  const tap = (yes = true) => { guard.down(yes); return guard.click(yes); };
  guard.block('coming');
  if (open) { guard.block('coming', false); guard.read = true; time += 0.5; }
  return { guard, tap, wait: (seconds) => { time += seconds; } };
}

test('a calm tap counts, and only once the card has arrived', () => {
  const { guard, tap, wait } = card({ open: false });
  assert.equal(tap(), false);
  wait(5);
  assert.equal(tap(), false, 'still on its way');
  guard.block('coming', false); guard.read = true;
  assert.equal(tap(), false, 'just arrived');
  wait(1.3);
  assert.equal(tap(), true);
});

test('a finger that was down before the card came allows nothing', () => {
  const { guard, wait } = card({ open: false });
  guard.down(true);
  guard.block('coming', false); guard.read = true;
  wait(3);
  assert.equal(guard.click(true), false);
});

test('tapping on and on allows nothing', () => {
  const { guard, tap, wait } = card({ open: false });
  guard.block('coming', false); guard.read = true;
  for (let i = 0; i < 40; i++) { assert.equal(tap(), false); wait(0.3); }
  wait(1);
  assert.equal(tap(), true, 'after a pause it counts');
});

test('who taps on and on at a calm pace allows nothing either', () => {
  // As the sheets do it: 0.35 seconds on its way, then this rest. Every moment at which the first tap can fall.
  for (const [what, calm] of [['a card', 0.9], ['a question about a link', 1.5]]) for (const pace of [0.3, 0.6, 0.71, 0.8, 0.9, 1]) for (let first = 0; first < pace; first += 0.05) {
    let time = 0, arrived = false;
    const guard = createGuard({ clock: () => time });
    guard.read = true; guard.block('coming');
    for (let at = first; at < 20; at += pace) {
      if (!arrived && at >= 0.35) { time = 0.35; guard.block('coming', false, calm); arrived = true; }
      time = at; guard.down(arrived); time += 0.05;
      assert.equal(guard.click(arrived), false, `${what}, one tap every ${pace} s, the first at ${first.toFixed(2)} s, said yes at ${at.toFixed(2)} s`);
    }
  }
});

test('whoever taps through a text once a second does not tap on into the yes', () => {
  const { guard, tap, wait } = card();
  guard.read = false; wait(1);
  assert.equal(tap(false), true, 'the button says "Show the rest"');
  guard.read = true; guard.stir(1.5); // What the sheet does when the button says "Run" now.
  for (let i = 0; i < 20; i++) { wait(1); assert.equal(tap(true), false); }
  wait(1.6);
  assert.equal(tap(true), true);
});


test('a double tap counts once', () => {
  const { guard, tap } = card();
  assert.equal(tap(), true);
  guard.block('sending'); // What the sheet does as soon as something was pressed.
  assert.equal(tap(), false);
});

test('a card that changes under the finger is not allowed', () => {
  const { guard, tap, wait } = card();
  guard.down(true);
  guard.stir();
  wait(2);
  assert.equal(guard.click(true), false);
  assert.equal(tap(), true, 'a new press on what is there now');
});

test('nothing is allowed before all of it was on the screen, but no always works', () => {
  const { guard, tap, wait } = card();
  guard.read = false;
  wait(1);
  assert.equal(tap(true), false);
  assert.equal(tap(false), true);
  guard.read = true;
  assert.equal(tap(true), false, 'the finger that scrolled does not go on into a yes');
  wait(1.3);
  assert.equal(tap(true), true);
});

test('a screen reader presses without a finger', () => {
  const { guard, wait } = card();
  assert.equal(guard.click(true), true);
  guard.block('away');
  wait(2);
  assert.equal(guard.click(true), false);
});

test('what was meant for something above the card does not answer it', () => {
  const { guard, tap, wait } = card(), hold = createHold(guard, { ondone: () => assert.fail('held to the end') });
  assert.equal(hold.begin(), true);
  guard.block('covered');
  hold.move(2);
  assert.equal(hold.held, false, 'the finger that held the button lets go');
  assert.equal(tap(true), false); assert.equal(tap(false), false);
  wait(5);
  guard.block('covered', false, 1.2);
  wait(1);
  assert.equal(tap(true), false, 'it has just come back');
  wait(2);
  assert.equal(tap(true), true);
});

test('a finger that slid off a button is forgotten', () => {
  const { guard, wait } = card();
  guard.stir();
  guard.down(true); // Too early, so it would not count.
  const { last } = guard;
  wait(3);
  assert.equal(guard.byHand, true);
  guard.forget(last);
  assert.equal(guard.byHand, false);
  assert.equal(guard.click(true), true, 'the next press of a screen reader counts');
});

test('holding takes a whole second, and letting go takes it back', () => {
  const { guard, wait } = card();
  let done = 0, lost = null;
  const hold = createHold(guard, { ondone: () => { done += 1; }, onlet: (at) => { lost = at; } });
  const pass = (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) hold.move(1 / 60); };
  assert.equal(hold.begin(), true);
  pass(0.9); hold.let();
  assert.equal(done, 0);
  assert.ok(lost > 0.85 && lost < 0.95);
  pass(2);
  assert.equal(hold.at, 0, 'the light runs back');
  hold.begin(); pass(1.1);
  assert.equal(done, 1);
  assert.equal(hold.begin(), false, 'once only');
  pass(1);
  assert.equal(done, 1);
  hold.again(); pass(2);
  assert.equal(hold.begin(), true, 'and again after something went wrong');
  pass(0.5); guard.stir(); pass(1);
  assert.equal(done, 1, 'it lets go when the card changes');
  assert.equal(hold.begin(), false);
  wait(1);
  assert.equal(hold.begin(), true);
});

test('the button says what will happen', () => {
  const says = (title, serious) => actionOf({ title, serious });
  assert.equal(says('Send Budget 2026.pdf to your phone?'), 'Send');
  assert.equal(says('Run a command on atlas?'), 'Run');
  assert.deepEqual(['Move 1 mail to Archive?', 'Move 2 mails to Archive?', 'Move 12 mails to Archive?', 'Move "2 mails" to Friday?'].map((title) => says(title)), ['Move', 'Move', 'Move', 'Move']);
  assert.equal(says('Run a command on atlas?', true), 'Hold to run');
  assert.equal(says('Unlock Front door?', true), 'Hold to unlock');
  assert.equal(says('Let Beeko read Budget.pdf?'), 'Allow');
  assert.equal(says('Close Garage?', true), 'Hold to allow');
  assert.deepEqual(['Accept the invitation to "Kick-off"?', 'Decline the invitation to "Kick-off"?', 'Put "Dentist" back into your calendar?'].map((title) => says(title)), ['Accept', 'Decline', 'Restore']);
  assert.equal(says('constructor'), 'Allow');
  assert.equal(iconOf({ kind: 'allow', about: 'home', title: 'Unlock Front door?' }), 'lock');
  assert.equal(iconOf({ kind: 'allow', title: 'Something new?' }), 'spark');
});

test('the phone checks who it is before a command and before anything serious', () => {
  assert.equal(needsLock({ kind: 'allow', about: 'command' }), true);
  assert.equal(needsLock({ kind: 'allow', about: 'home', serious: true }), true);
  assert.equal(needsLock({ kind: 'allow', about: 'file' }), false);
  assert.equal(needsLock({ kind: 'question' }), false);
});

test('a yes to taking over the browser opens it, whatever the card says it is about', () => {
  for (const about of ['browser', 'web', undefined]) assert.equal(leadsTo({ kind: 'allow', about, title: 'Take over the browser at shop.example?' }), 'live');
  assert.equal(leadsTo({ kind: 'question', title: 'Take over the browser at shop.example?' }), undefined, 'the title of a question was written by the AI');
  assert.equal(leadsTo({ kind: 'allow', about: 'browser', title: 'Let Beeko use shop.example in its browser?' }), undefined);
});

test('every way a card can end is told truthfully', () => {
  const allow = { kind: 'allow' }, question = { kind: 'question' };
  for (const outcome of ['once', 'always']) assert.deepEqual(endingOf(allow, outcome), ['Answered on another phone.', 'The answer was yes.']);
  assert.match(endingOf(allow, 'no')[1], /was no/); assert.deepEqual(endingOf(allow, 'change'), ['Changed on another phone.', 'It comes again with the new text.'], 'that is no yes');
  assert.match(endingOf(allow, 'expired', 'Momo').join(' '), /ran out. Nothing was done. Ask Momo again/);
  assert.equal(endingOf(question, 'expired', 'Momo')[1], 'Momo goes on without an answer.');
  assert.equal(endingOf(question, 'answered', 'Momo')[1], 'Momo goes on.');
  assert.match(endingOf(allow, 'closed')[0], /no longer needed/);
  assert.match(endingOf(allow, undefined)[0], /no longer waiting/, 'when the connection was away nobody knows how it ended');
});

test('the time that is left', () => {
  let page = 0, date = 1_000_000;
  const timer = createTimer({ clock: () => page, date: () => date }), item = { id: 'a', at: 5_000_000, expires: 5_600_000 };
  assert.equal(timer.left(item), null, 'the clock of the server is far ahead, so nothing is said');
  timer.live(item);
  assert.equal(timer.left(item), 600_000);
  page += 60; date += 60_000;
  assert.equal(timer.left(item), 540_000);
  date += 300_000; // The phone slept.
  assert.equal(timer.left(item), 240_000);
  timer.keep([]);
  assert.equal(timer.left(item), null);
});

test('the request to a service at home is folded only when the words of the card say all of it', () => {
  const base = { about: 'connection', title: 'Restart media (100) at Proxmox?', exact: 'Method: POST\nAddress: https://pve.test:8006/api2/json/nodes/pve/qemu/100/status/reboot' }, open = (more) => requestOf({ ...base, ...more })?.open;
  assert.equal(open({}), false);
  assert.equal(open({ title: 'Switch blocking off for 5 minutes at AdGuard Home?', exact: 'Method: POST\nAddress: https://dns.test/control/protection\nContent: {"enabled":false,"duration":300000}' }), false);
  for (const title of ['Send this to Portainer?', 'Open this address at Plug?', 'Delete this at Plug?']) assert.equal(open({ title }), true, title);
  assert.equal(open({ exact: `${base.exact}?force=1` }), true, 'what stands behind the question mark is in no title');
  assert.equal(open({ exact: `${base.exact}\nIn plain letters: /a b` }), true);
  assert.equal(open({ exact: `${base.exact}\nContent: {"command":"reboot"}` }), true, 'a content that the title does not name');
  assert.equal(open({ title: 'Switch blocking off at AdGuard Home?', exact: 'Method: POST\nAddress: https://dns.test/p\nContent: {"enabled":false,"other":1}' }), true);
  assert.equal(open({ exact: base.exact.replace('media', 'media').replace('pve.test', 'pv\u0435.test') }), true, 'a letter that only looks like another one');
  assert.equal(requestOf({ about: 'connection', title: 'Use "search" of Notes?', exact: 'query: rent' }), null, 'another card stays as it is'); assert.equal(requestOf({ ...base, about: 'web' }), null);
});
