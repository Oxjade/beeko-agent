// What the model sees of each tool. The order never changes, because the service charges far less for a start it has seen before.
// allowEmpty is only for checkArgs; toolSchemas() takes it out.

const text = (description, more) => ({ type: 'string', description, ...more });
const list = (description) => ({ type: 'array', items: { type: 'string' }, description });
const whole = (description) => ({ type: 'integer', description });
const tool = (name, description, properties = {}, required = []) => ({ name, description, parameters: { type: 'object', properties, required } });

export const definitions = [
  tool('ask_person', 'Ask the person one short question on their phone and wait for the answer. Never for permission.', {
    question: text('One question, under 200 characters.'),
    options: list('2 to 4 short answers to tap. Leave out for a free answer.'),
  }, ['question']),
  tool('check_internet', 'Test the network of this server and say where the fault is: gateway, DNS, the outside, download speed. Takes up to 20 seconds.'),
  tool('computer_status', 'See how this server is doing: disk, memory, load, uptime, failed services, containers, updates, pending restart, certificates that expire soon, busiest programs. It only looks.'),
  tool('find_files', 'Find files on this server by name, type, age or size. It does not look inside them.', {
    words: text('Words from the file name. Leave out to list by type or date only.'),
    folder: text('Where to look, for example /srv/backup. Default: the whole home folder.'),
    type: text('Kind of file.', { enum: ['any', 'document', 'spreadsheet', 'picture', 'video', 'audio', 'archive', 'folder'] }),
    days: whole('Only files changed in this many days.'),
    sort: text('Order of the results. Default newest.', { enum: ['newest', 'biggest'] }),
  }),
  tool('home_list', 'List lights, plugs, heating, locks, sensors and other devices in the home, with their state right now.', {
    words: text('A room or device name. Leave out for a short overview.'),
  }),
  tool('home_set', 'Change one device in the home. Get the exact device id from home_list first.', {
    device: text('The device id, for example light.kitchen.'),
    action: text('What to do.', { enum: ['on', 'off', 'set', 'open', 'close', 'stop', 'lock', 'unlock', 'start', 'play', 'pause'] }),
    value: text('For set only: brightness in percent, temperature in degrees, volume in percent, or a colour name.'),
  }, ['device', 'action']),
  tool('open_item', 'Open an app, a file, a folder or a web address on the screen of this PC. The person does not see that screen on their phone.', {
    what: text('An app name such as Firefox, a path, or a full web address.'),
  }, ['what']),
  tool('plan', 'Show the person the steps of a bigger task. Send the whole list every time a step changes.', {
    steps: list('Up to 10 steps. Start each one with [ ] to do, [>] doing now, [x] done or [!] blocked. Example: "[x] Check the disk"'),
  }, ['steps']),
  tool('read_file', 'Read a text file, or the text of a PDF or Word file.', {
    path: text('Full path, or a path that starts with ~/'),
    from_line: whole('Line to start at. Default 1.'),
    lines: whole('How many lines. Default 400.'),
  }, ['path']),
  tool('read_page', 'Read a web page or web data as plain text. It cannot sign in, click or fill in forms.', {
    url: text('Full address that starts with https://'),
    from: whole('Character to continue from when the last answer was cut.'),
  }, ['url']),
  tool('read_skill', 'Read the instructions of a skill from the skills list.', { name: text('The exact skill name.') }, ['name']),
  tool('recall', 'Search what you know: saved memory, daily notes and older messages with the person.', {
    words: text('2 to 5 key words, also other words for the same thing.'),
    around: text('The id of an earlier result, to read the messages around it.'),
  }),
  tool('remember', 'Save one lasting fact about the person, or forget one. No passwords, task progress or guesses.', {
    action: text('What to do.', { enum: ['save', 'forget'] }),
    text: text('For save: one short sentence with names and dates written out.'),
    kind: text('For save: preference for how they like things, fact for everything else.', { enum: ['fact', 'preference'] }),
    when: list('For save: 2 to 4 words or short phrases that should bring this fact back later.'),
    id: text('For forget: the fact\'s id. For save: the id of an old fact this one replaces.'),
  }, ['action']),
  tool('run_command', 'Run one command on this server and get its output. Prefer the other tools when they can do the job.', {
    why: text('What this does, in plain words for the person. Under 100 characters.'),
    command: text('The exact command.'),
    folder: text('Folder to run it in. Default: the home folder.'),
  }, ['why', 'command']),
  tool('schedule', 'Set a reminder, a task or a watch, list them, or remove one. They look and tell: "every Friday tell me which updates wait". To change something without asking each time, such as "every Friday sort the receipts" or "when nginx fails, restart it", use order from the drawer orders. To change one, remove it and add it again.', {
    action: text('What to do.', { enum: ['add', 'list', 'remove'] }),
    kind: text('reminder sends your exact words. task has you look and report each time. watch tells when a page, a file or this server changes or has a problem.', { enum: ['reminder', 'task', 'watch'] }),
    name: text('A short name.'),
    what: text('For reminder: the words to send. For task: complete instructions. For watch: what to look for, not needed for server.'),
    at: text('The person\'s local time. Once: 2026-12-25 09:00. Repeating: 09:00'),
    days: list('For repeating: mon, tue, wed, thu, fri, sat, sun, or every day.'),
    every_minutes: whole('For watch, instead of at: how often to look. At least 15.'),
    target: text('For watch: the web address, the file path, or server.'),
    id: text('For remove: the id from list.'),
  }, ['action']),
  tool('send_file', 'Send a file from this server to the person\'s phone.', {
    path: text('Full path, or a path that starts with ~/'),
  }, ['path']),
  tool('take_screenshot', 'Take a picture of the screen of this PC and send it to the person\'s phone.', {
    look: { type: 'boolean', description: 'Set to true only when you need to see the picture yourself.' },
  }),
  tool('write_file', 'Create a text file, or change one. New files go in ~/Beeko unless the person names another place.', {
    path: text('Full path, or a path that starts with ~/'),
    text: text('The new text.', { allowEmpty: true }),
    find: text('To change part of a file: the exact passage to replace. Leave out to write the whole file.'),
  }, ['path', 'text']),
];

/** Only in scheduled runs, after all the others. */
export const reportDefinition = tool('report', 'End this scheduled run with its result.', {
  outcome: text('done: message is sent to the person. nothing_new: nothing is sent. blocked: say in message what you tried and what you need.', { enum: ['done', 'nothing_new', 'blocked'] }),
  message: text('The result, as the person will read it.', { allowEmpty: true }),
}, ['outcome']);
