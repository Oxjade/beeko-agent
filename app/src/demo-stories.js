// What the made-up server can do, one story for each kind of request. The first one whose words fit is played.
import { HOME_LATER, later } from '../../shared/later.js';
import { spoken } from '../../shared/lines.js';
import { inClock } from './parts.js';
import { freeOn, health, nextTime, runningOn } from './demo-world.js';

const text = (words) => new TextEncoder().encode(words);
/** A real, small PDF, so opening it shows something. */
export function pdf(title, lines) {
  const clean = (words) => words.replace(/[()\\]/g, '\\$&');
  const body = `BT /F1 26 Tf 60 760 Td (${clean(title)}) Tj /F1 13 Tf 0 -44 Td 20 TL ${lines.map((line) => `(${clean(line)}) Tj T*`).join(' ')} ET`;
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>', `<</Length ${body.length}>>stream\n${body}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let whole = '%PDF-1.4\n';
  const places = parts.map((part, i) => { const at = whole.length; whole += `${i + 1} 0 obj${part}endobj\n`; return at; }), start = whole.length;
  return text(`${whole}xref\n0 6\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
}
/** A small painted plan of the network as a BMP, which every browser shows and which needs no canvas: the internet, the proxy, and three things behind it. */
export function diagram(w = 480, h = 320) {
  const size = 54 + w * h * 3, bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  bytes.set([66, 77]); view.setUint32(2, size, true); view.setUint32(10, 54, true); view.setUint32(14, 40, true); view.setInt32(18, w, true); view.setInt32(22, h, true); view.setUint16(26, 1, true); view.setUint16(28, 24, true);
  const ground = [18, 14, 30], face = [43, 35, 74], words = [196, 186, 232], colors = [[255, 164, 92], [139, 108, 255], [168, 74, 158], [168, 74, 158], [168, 74, 158]];
  const boxes = [[240, 52], [240, 154], [88, 262], [240, 262], [392, 262]], half = [58, 28], round = 12, lines = [[240, 80, 240, 126], [240, 182, 240, 234], [88, 208, 392, 208], [88, 208, 88, 234], [392, 208, 392, 234]];
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, t)));
  /** How far a point is outside a box with round corners. Below 0 it is inside. */
  const out = (x, y, [cx, cy], [a, b], r) => { const dx = Math.abs(x - cx) - a + r, dy = Math.abs(y - cy) - b + r; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r; };
  for (let row = 0; row < h; row++) for (let x = 0; x < w; x++) {
    const y = h - 1 - row;
    let color = ground;
    for (const [x1, y1, x2, y2] of lines) color = mix(color, [92, 78, 148], 1.4 - Math.hypot(x - Math.min(x2, Math.max(x1, x)), y - Math.min(y2, Math.max(y1, y))));
    boxes.forEach((box, i) => {
      const far = out(x, y, box, half, round);
      if (far > 1) return;
      color = mix(mix(color, face, 0.5 - far), colors[i], 1.6 - Math.abs(far + 1));
      color = mix(color, colors[i], 5.5 - Math.hypot(x - box[0] + 38, y - box[1]));
      for (const [dy, a] of [[-6, 28], [7, 19]]) color = mix(color, dy < 0 ? words : mix(face, words, 0.45), 0.5 - out(x, y, [box[0] - 22 + a, box[1] + dy], [a, 3], 3));
    });
    bytes.set([color[2], color[1], color[0]], 54 + (row * w + x) * 3);
  }
  return bytes;
}
/** What the cards of a real server say about "Always allow" for a file, and about a command that changes something. */
export const ALWAYS = (folder) => `With "Always allow" Beeko may also read everything in ~/${folder}. What it reads goes to ai.example to answer you.`;
export const CHANGES = (name) => `This can change how ${name} works: systemctl.`;
/** A command that waits for a yes. With a warning it is one that has to be held. */
const command = (exact, said, warning) => ({ about: 'command', title: 'Run a command on atlas?', exact, said, ...(warning && { serious: true, warning }) });
const BACKUP = 'backup.service', CAUSE = 'because the connection to the storage broke off', CHANGED = CHANGES('atlas');
/** Starts the backup of last night again, after the yes. */
function* startBackup(me) {
  let end = me.step('running', 'Restarting the backup');
  yield 1900;
  me.world.atlas.backup = true;
  end('done', `Restarted ${BACKUP}`);
  end = me.step('checking', 'Checking it');
  yield 1100;
  end('done', `${BACKUP} is active`);
}
const reportOf = ({ backup }) => pdf('Backup report', ['This is a made up file from the demo.', '', 'Started             02:10', 'Stopped            02:11', 'Errors               1, the connection to the storage broke off', 'Last complete    the day before, 3.1 GB', ...(backup ? ['', 'It was started again today.'] : [])]);

function* send(me, { looking, name, folder, type, bytes, found, sent }) {
  let end = me.step('searching', `Looking for "${looking}"`);
  yield 1900;
  end('done', `Found ${name}`);
  yield 260;
  const { yes, note } = yield { about: 'file', title: `Send ${name} to your phone?`, exact: `~/${folder}/${name}`, detail: `It goes only to your phone. ${ALWAYS(folder)}`, always: 'Always allow' };
  if (!yes) return yield* me.write(note ? 'All right, I will not send it. Thanks for telling me why.' : `All right. ${name} stays where it is, in ~/${folder}.`);
  end = me.step('sending', `Sending ${name}`);
  yield 1300;
  me.file(name, type, bytes);
  end('done', `Sent ${name}`);
  yield 200;
  yield* me.write(sent ?? `${found} It is in **~/${folder}**, and it is on its way to your phone.`);
}

/** The server looks at what was done, and then it is compared with the request, while the answer already stands there. */
function* compare(me, ...looked) {
  yield 300;
  me.check('open', 'Looking at what I did.', []);
  me.check('open', 'Comparing it with what you asked.', looked);
  yield 2600;
}
function* found(me, ...looked) { yield* compare(me, ...looked); me.check('done', 'I compared it with what you asked and found nothing missing.'); }

const stories = [
  // What comes later. The demo says the same as a real server.
  [/\b(lights?|lamps?|heating|thermostat|blinds?|unlock)\b|\b(open|close|lock)\b.*\b(door|garage|gate)\b/i, function* (me) { yield* me.write(`I cannot do that yet. ${HOME_LATER}`); }, () => !later.smartHome],
  [/\bunlock\b|\bopen\b.*\b(door|garage|gate)\b/i, function* (me, words) {
    const name = /garage/i.test(words) ? 'Garage door' : /back/i.test(words) ? 'Back door' : 'Front door', the = `The ${name.toLowerCase()}`, open = !/\bunlock\b/i.test(words);
    const { yes } = yield { about: 'home', serious: true, title: `${open ? 'Open' : 'Unlock'} ${name}?`, exact: `${open ? 'cover' : 'lock'}.${name.toLowerCase().replace(' ', '_')}`, detail: `It is ${open ? 'closed' : 'locked'} now.` };
    if (!yes) return yield* me.write(`All right. ${the} stays ${open ? 'closed' : 'locked'}.`);
    const end = me.step('running', `${open ? 'Opening' : 'Unlocking'} ${name}`, 'home'), now = open ? 'open' : 'unlocked';
    yield 1600;
    end('done', `${name} is ${now}`);
    yield* me.write(`${the} is ${now}. I ask every time before I do that.`);
    yield* found(me, `${name} is ${now}`);
  }, () => later.smartHome],
  // Asked for two things, and at first only one is done.
  [/write down|disk use/i, function* (me) {
    const { atlas } = me.world, free = freeOn(atlas);
    yield 500;
    let end = me.step('checking', 'Checking the disk');
    yield 1500;
    end('done', `${free} GB free`);
    const folder = me.use('demo-fact-5') ? 'reports' : 'Beeko'; // Where disk reports belong is something the visitor can take away.
    end = me.step('writing', 'Writing disk-use.txt');
    yield 1700;
    end('done', 'Wrote disk-use.txt');
    const answer = `The disk use is written down: ${atlas.size - free} of ${atlas.size} GB, with the five largest folders.\n\nIt is in \`~/${folder}/disk-use.txt\`${folder === 'reports' ? ', the folder for disk reports' : ''}.`;
    yield* me.write(answer);
    yield* compare(me, 'disk-use.txt is there, 1 KB');
    end = me.step('writing', 'Setting up "Disk check"', 'mind');
    yield 1300;
    const words = 'Monday at 07:00';
    me.addJob({ kind: 'task', name: 'Disk check', what: 'Check the disk and compare it with disk-use.txt. Write only when it grew by more than 5 GB.', words, next: nextTime(words, me.at()) });
    end('done', 'Saved the schedule');
    me.check('fixed', 'I found something missing and did it.', ['disk-use.txt is there, 1 KB', `"Disk check" is in your schedules: ${inClock(words)}`]);
    me.better(`${answer}\n\nI will check it every ${inClock(words)}.`);
  }],
  [/what do you (remember|know)/i, function* (me) {
    const { facts } = me.world;
    yield* me.write(facts.length ? `This is what I remember:\n\n${facts.map((fact) => `- ${fact.text}`).join('\n')}\n\nYou can change all of it under **Memory** in the menu.` : 'Nothing yet. Tell me something and I will keep it.');
  }],
  [/remember|don't forget|note that/i, function* (me, words) {
    const fact = words.replace(/^.*?(remember|forget|note)( that| to)?\s*/i, '').replace(/[.!]+$/, '') || 'Something you wanted me to keep';
    const end = me.step('writing', 'Saving a fact', 'mind');
    yield 700;
    me.remember(fact[0].toUpperCase() + fact.slice(1));
    end('done', 'Saved a fact');
    yield* me.write('I will remember that.');
  }],
  [/remind|every (day|morning|evening|week|hour|\w+day)|alarm/i, function* (me, words, aloud) {
    const reminder = /remind|alarm/i.test(words), every = words.match(/every (hour|\w+day|day|morning|evening|week)/i)?.[1].toLowerCase(), soon = words.match(/in (?:(\d+)|a|one) minutes?/i);
    const clock = words.match(/\b(?:at|um)\s+(?:(\d{1,2})(?::(\d\d))?\s*(am|pm)?|(\w+))/i), names = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
    const asked = reminder ? words.match(/\bto\s+(.+?)[.!?]*$/i)?.[1] : words.replace(/every (hour|\w+day|day|morning|evening|week)/i, '').replace(clock?.[0] ?? '', '').replace(/^[\s,]+|[\s,.!?]+$/g, '');
    const what = (asked || (reminder ? 'do what you had in mind' : 'check the server')).trim(), short = what.replace(/^(tell|send|show|give) me (?=\w)/i, ''), named = short[0].toUpperCase() + short.slice(1), report = !reminder && /^(tell|send|show|give) me\b/i.test(what), itself = !reminder && !report && /server|atlas|computer/i.test(what);
    let hour = clock?.[1] ? Number(clock[1]) + (/pm/i.test(clock[3] ?? '') && clock[1] < 12 ? 12 : 0) : names.indexOf(clock?.[4]?.toLowerCase());
    if (hour < 0) hour = every && every !== 'evening' ? 8 : 18;
    if (hour > 0 && hour < 8 && !/am/i.test(clock?.[3] ?? '') && (every === 'evening' || (reminder && every !== 'morning'))) hour += 12;
    const end = me.step('writing', `Setting up "${named}"`, 'mind');
    yield 900;
    const then = new Date(me.at() + (soon ? Number(soon[1] ?? 1) * 60_000 : 0));
    if (!soon) { then.setHours(hour % 24, Number(clock?.[2] ?? 0), 0, 0); if (+then <= me.at()) then.setDate(then.getDate() + 1); }
    const time = then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), today = then.getDate() === new Date(me.at()).getDate();
    const day = every === 'week' ? 'Monday' : /day$/.test(every ?? '') && every !== 'day' ? every[0].toUpperCase() + every.slice(1) : null;
    const plain = every === 'hour' ? 'Every hour' : every ? `${day ?? 'Every day'} at ${time}` : `Once, ${then.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} at ${time}`;
    const when = every === 'hour' ? 'every hour' : every ? `every ${day ?? 'day'} at ${inClock(time)}` : `${today ? 'today' : 'tomorrow'} at ${inClock(time)}`;
    me.addJob({ kind: reminder ? 'reminder' : itself ? 'watch' : 'task', name: named, what: reminder ? what : `${what[0].toUpperCase()}${what.slice(1)}.`, words: plain, next: every ? nextTime(plain, me.at()) : +then, ...(itself && { target: 'server' }) });
    end('done', reminder ? 'Saved the reminder' : 'Saved the schedule');
    yield* me.write(aloud && reminder && !every && clock?.[4] ? `I will remind you at ${clock[4].toLowerCase()}.` : reminder ? `I will remind you ${when} to ${what}.${soon ? ' Keep the app open, because this demo cannot ring on its own.' : ''}` : itself ? `I will check the server ${when} and write only when something is wrong.` : `I will ${what[0].toLowerCase()}${what.slice(1).replace(/\bme\b/g, 'you').replace(/\bmy\b/g, 'your').replace(/ today$/i, '')} ${when}.`);
    yield* found(me, `"${named}" is in your schedules: ${inClock(plain)}`);
  }],
  [/\bcert(ificate)?s?\b|\bcertbot\b|\btls\b/i, function* (me) {
    const { atlas } = me.world, others = 'The other two have time: git.example.org 61\u00A0days, wiki.example.org 74\u00A0days.';
    let end = me.step('checking', 'Checking 3 certificates');
    yield 1700;
    if (atlas.certificate > 13) { end('done', 'All 3 certificates have time'); return yield* me.write(`All three certificates have time. git.example.org expires in 61\u00A0days, wiki.example.org in 74\u00A0days and files.example.org in ${atlas.certificate}\u00A0days.`); }
    end('done', 'One expires in 9 days');
    yield* me.first('files.example.org expires in 9\u00A0days, and its renewal is overdue.');
    const { yes } = yield command('systemctl restart certbot.service', 'This runs certbot, which renews the certificate of files.example.org.', CHANGED);
    if (!yes) return yield* me.write(`I renewed nothing. **files.example.org** expires in 9\u00A0days.\n\n${others}`);
    end = me.step('running', 'Renewing the certificate');
    yield 2400;
    atlas.certificate = 90;
    end('done', 'Renewed files.example.org');
    end = me.step('checking', 'Checking it');
    yield 1100;
    end('done', 'It expires in 90 days');
    yield* me.write(`**files.example.org** is renewed and expires in 90\u00A0days.\n\n${others}`);
    yield* found(me, 'files.example.org expires in 90\u00A0days');
  }],
  [/(delete|erase|remove).*backups?/i, function* (me) {
    const { atlas } = me.world;
    if (atlas.backups < 52) return yield* me.write('The backups from 2023 are gone already. The ones from 2024 and later stay in `/srv/backup`.');
    const { yes } = yield command('rm /srv/backup/2023-*.tar.gz', 'This deletes the 14 backups from 2023, 19 GB. The newer ones stay.', 'This can delete files.');
    if (!yes) return yield* me.write('I kept them all.');
    const end = me.step('running', 'Deleting 14 files');
    yield 1500;
    atlas.backups -= 19;
    end('done', 'Deleted 14 files');
    yield* me.write('The 14 backups from 2023 are gone. That freed 19 GB.');
    yield* found(me, '/srv/backup has no files from 2023');
  }],
  [/\b(clean|cleanup|tidy|prune|unused|plan)\b|free up|(delete|remove).*images?/i, function* (me) {
    const { atlas } = me.world, use = () => `- Backups: ${atlas.backups} GB\n- Docker images: ${atlas.images} GB\n- System log: ${atlas.log} GB`;
    yield 600;
    const next = me.plan(['Measure the folders', 'Look up safe commands', 'Ask before removing', 'Check the disk again']);
    let end = me.step('checking', 'Checking the disk'), kept = false;
    yield 2200;
    end('done', `${freeOn(atlas)} of ${atlas.size} GB free`);
    for (const [name, size] of [['the backups', atlas.backups], ['Docker', atlas.images], ['the logs', atlas.log]]) { end = me.step('checking', `Measuring ${name}`); yield 1100; if (name === 'the backups') kept = me.use('demo-fact-3'); end('done', `${name[0].toUpperCase()}${name.slice(1)}: ${size} GB`); }
    next();
    end = me.step('reading', 'Reading docs.docker.com', 'web');
    yield 2400;
    end('done', 'Read docs.docker.com'); me.outside(); next();
    const nothing = `I removed nothing. ${freeOn(atlas)} of ${atlas.size} GB are free.\n\n${use()}`;
    if (atlas.images < 24) return yield* me.write(`There is nothing left to clean up. ${freeOn(atlas)} of ${atlas.size} GB are free.\n\n${use()}`);
    const { text: said, outcome } = yield { kind: 'question', title: `The disk is ${Math.round((1 - freeOn(atlas) / atlas.size) * 100)} percent full. What may I remove?`, options: ['Unused Docker images, 21 GB', 'Nothing'] };
    if (outcome === 'expired' || !/image|docker|21|yes|all|ok|first/i.test(said ?? '')) return yield* me.write(nothing);
    const { yes } = yield command('docker image prune --all --force', 'This removes the 17 images that no container uses.', 'This can delete files.');
    if (!yes) return yield* me.write(nothing);
    end = me.step('running', 'Removing unused images');
    yield 2300;
    atlas.images -= 21;
    end('done', 'Removed 17 images'); next();
    end = me.step('checking', 'Checking the disk');
    yield 1200;
    end('done', `${freeOn(atlas)} GB free`); next();
    yield* me.write(`atlas has ${freeOn(atlas)} GB free now, 21 GB more than before. 17 unused images are gone.${kept ? '\n\nThe backups from 2024 and later stay in `/srv/backup`.' : ''}`);
    yield* found(me, `/ has ${freeOn(atlas)} GB free`, 'Docker has 7 images left', `${runningOn(atlas)} containers are running`, '/srv/backup is unchanged');
  }],
  [/\b(change|edit|raise)\b|compose/i, function* (me) {
    let end = me.step('reading', 'Reading compose.yaml');
    yield 1100;
    end('done', 'Read compose.yaml');
    const { yes } = yield { about: 'file', title: 'Change compose.yaml?', exact: '~/apps/compose.yaml', change: { before: 'immich-ml:\n  mem_limit: 512m', after: 'immich-ml:\n  mem_limit: 1g', more: 0 }, detail: 'In ~/apps. A copy of the old one is kept for 30 days.' };
    if (!yes) return yield* me.write('I left it as it was.');
    end = me.step('writing', 'Writing compose.yaml');
    yield 1000;
    end('done', 'Changed compose.yaml');
    yield* me.write('compose.yaml gives immich-ml 1\u00A0GB now. It counts from the next `docker compose up`.');
    yield* found(me, 'compose.yaml is there, 2 KB');
  }],
  [/failed|\brestart\b.*\bbackups?\b|^(?!.*\brestart\b).*(\bservices?\b|postgres|database)/i, function* (me, words) {
    const { atlas } = me.world, database = /postgres|database/i.test(words) ? 'The database is running. ' : '';
    const end = me.step('checking', 'Checking 84 services');
    yield 1700;
    if (atlas.backup) { end('done', 'All 84 services are fine'); return yield* me.write(`${database}No failed services. All 84 are fine.`); }
    end('done', '1 of 84 services has failed');
    yield* me.first(`${database}${BACKUP} stopped at 02:10, ${CAUSE}. A restart should bring it back.`);
    const { yes } = yield command(`systemctl restart ${BACKUP}`, 'This starts the backup of last night again.', CHANGED);
    if (!yes) return yield* me.write('I did not restart it. The last complete backup is from the day before.');
    yield* startBackup(me);
    yield* me.write(`The backup is running again.\n\nI can check it every hour and write only when it stops.`);
    yield* found(me, `${BACKUP} is active`);
  }],
  [/\bcontainers?\b|docker/i, function* (me) {
    const { atlas } = me.world;
    let end = me.step('checking', 'Checking 6 containers');
    yield 1500;
    if (atlas.immich === 'running') { end('done', 'All 6 containers are running'); return yield* me.write('All 6 containers are running, and none restarted in the last hour.'); }
    end('done', '5 of 6 containers are running');
    if (atlas.immich === 'stopped') return yield* me.write('5 of 6 containers are running. immich-ml is stopped, as you wanted.');
    const { text: said, outcome } = yield { kind: 'question', title: 'immich-ml restarted 14 times in the last hour, because 512 MB of memory is too little. What should I do?', options: ['Raise its limit to 1 GB', 'Stop it', 'Leave it'] };
    const stop = /stop/i.test(said ?? ''), left = 'I changed nothing. immich-ml keeps restarting.';
    if (outcome === 'expired' || !/raise|limit|1 ?gb|more|yes|first|stop/i.test(said ?? '')) return yield* me.write(left);
    const { yes } = yield stop ? command('docker stop immich-ml', 'This stops the container.') : command('docker update --memory 1g --memory-swap 1g immich-ml', 'This gives the container 1 GB of memory.');
    if (!yes) return yield* me.write(left);
    end = me.step('running', stop ? 'Running docker stop' : 'Running docker update');
    yield 1700;
    atlas.immich = stop ? 'stopped' : 'running';
    end('done', stop ? 'Stopped immich-ml' : 'immich-ml has 1 GB');
    yield* me.write(stop ? 'immich-ml is stopped. The other five are running.' : 'immich-ml is running and has not restarted since.\n\nThe new limit is lost when the container is created again. To keep it, change `mem_limit` in compose.yaml.');
    yield* found(me, stop ? 'immich-ml is stopped' : 'immich-ml is running');
  }],
  [/update|upgrade|install|packages?\b/i, function* (me, words) {
    const { atlas } = me.world;
    const next = atlas.updates ? me.plan(['Look for updates', 'Install them', 'Check the services']) : () => {};
    let end = me.step('checking', 'Looking for updates');
    yield 2100;
    if (!atlas.updates) { end('done', 'No updates'); return yield* me.write(`Everything is up to date.${atlas.kernel ? ' The new kernel still needs a restart.' : ''}`); }
    end('done', '18 packages, 4 of them for security'); next();
    if (/\bring me\b/i.test(words)) yield* me.first('I need your yes for that. On your own server your phone would ring now, also when the app is closed. This demo cannot ring.');
    const { yes } = yield command('systemctl start --no-block beeko-update.service', 'This installs 18 updates, 4 of them for security.', CHANGED);
    if (!yes) return yield* me.write('I installed nothing. 18 updates are waiting, 4 of them for security.');
    end = me.step('running', 'Installing updates');
    yield 3200;
    atlas.updates = 0; atlas.kernel = true;
    end('done', 'Installed 18 updates'); next();
    end = me.step('checking', 'Checking the services');
    yield 1300;
    end('done', 'No new failed services'); next();
    yield* me.write('18 packages are up to date.\n\nThe new kernel needs a restart. I have not restarted atlas.');
    yield* found(me, 'beeko-update.service ended without an error', 'No new failed services');
  }],
  [/reboot|restart (atlas|it|(the |my )?(whole )?(server|machine|vps|computer))\b/i, function* (me) {
    const { atlas } = me.world;
    const { yes } = yield command('systemctl reboot', 'This restarts the whole server.', 'This can change how atlas works: systemctl and reboot.');
    if (!yes) return yield* me.write('I did not restart it.');
    yield* me.write('atlas is restarting. I am back in about a minute.');
    Object.assign(atlas, { since: me.at() + 9000, backup: true, kernel: false }); // Every service starts again with it.
    me.nap(9000);
  }],
  [/\brestart\b/i, function* (me, words) {
    const name = words.match(/\brestart\s+(?:the\s+|my\s+)?([a-z][\w@.-]*)/i)?.[1].toLowerCase().replace(/\.service$|[.-]+$/g, '');
    if (!name || /^(services?|a|one|something|that|this)$/.test(name)) return yield* me.write('Which service should I restart?');
    const unit = `${name}.service`, { yes } = yield command(`systemctl restart ${unit}`, `This restarts ${name}. Open connections are cut for a moment.`, CHANGED);
    if (!yes) return yield* me.write('I did not restart it.');
    let end = me.step('running', `Restarting ${name}`);
    yield 1500;
    end('done', `Restarted ${unit}`);
    end = me.step('checking', 'Checking it');
    yield 1000;
    end('done', `${unit} is active`);
    yield* me.write(`${name} is running again.`);
    yield* found(me, `${unit} is active`);
  }],
  [/backup.*report|report.*backup|\bpdf\b|document/i, function* (me) {
    yield* send(me, { looking: 'backup report', name: 'backup-report.pdf', folder: 'reports', type: 'application/pdf', found: 'I found it.', bytes: reportOf(me.world.atlas) });
  }],
  [/\blogs?\b/i, function* (me, words) {
    const name = words.match(/\b(nginx|gitea|wiki|redis|ssh|docker|caddy)\b/i)?.[1].toLowerCase(), unit = name ? `${name}.service` : BACKUP;
    const { yes } = yield command(`journalctl -u ${unit} -n 50 --no-pager`, `This reads the last 50 lines of the log of ${name ?? 'the backup'}.`);
    if (!yes) return yield* me.write('I did not read it.');
    const end = me.step('reading', 'Reading the log');
    yield 1400;
    end('done', 'Read 50 lines');
    yield* me.write(name ? `Nothing in the last 50 lines of ${name} is an error.` : 'The cause is in the line of 02:10: the connection to the storage broke off. Everything after it follows from that.');
  }],
  [/backup/i, function* (me) {
    const end = me.step('reading', 'Reading backup-report.pdf');
    yield 1300;
    end('done', 'Read backup-report.pdf');
    yield* me.write(me.world.atlas.backup ? 'It is running now. The one of last night stopped at 02:10, and it was started again.' : `The last backup did not finish. It stopped at 02:10, ${CAUSE}.\n\nThe one from the day before is complete, 3.1\u00A0GB. I can start it again.`);
  }],
  [/diagram|picture|image/i, function* (me) {
    yield* send(me, { looking: 'network diagram', name: 'network-diagram.bmp', folder: 'docs', type: 'image/bmp', bytes: diagram(), found: 'I found it.' });
  }],
  [/internet|wi-?fi|online|network|\bdns\b|speed/i, function* (me) {
    yield* me.first('I test the connection first.');
    let end = me.step('checking', 'Testing the network', 'web');
    yield 2300;
    end('done', 'Tested the network: 236 Mbit/s');
    yield* me.first('The line is fast. Now I look at DNS.');
    end = me.step('checking', 'Testing DNS', 'web');
    yield 1900;
    end('done', 'DNS answers in 1,840 ms');
    yield* me.write('Fault found: a slow DNS server.\n\n- **Gateway:** 1 ms\n- **Outside:** 11 ms\n- **Download:** 236 Mbit/s\n- **DNS:** 1,840 ms\n\nThe line is fine, but every new connection waits for a name. Another DNS server, such as 1.1.1.1, would help. I changed nothing.');
  }],
  [/light|lamp/i, function* (me, words) {
    const on = /\bon\b/i.test(words), word = on ? 'on' : 'off';
    let end = me.step('searching', 'Looking at the lights', 'home');
    yield 900;
    end('done', 'Found 3 lights');
    for (const name of ['Living room', 'Kitchen', 'Hall']) { end = me.step('running', `Turning ${word} ${name}`, 'home'); yield 620; end('done', `${name} is ${word}`); }
    const looked = ['Living room', 'Kitchen', 'Hall'].map((name) => `${name} is ${word}`);
    yield* me.write(`Done. The living room, the kitchen and the hall are ${word}.`);
    yield* found(me, ...looked);
  }, () => later.smartHome],
  [/disk|storage|\bspace\b/i, function* (me) {
    const { atlas } = me.world, end = me.step('checking', 'Measuring the disk'), full = atlas.images >= 24;
    yield 1700;
    end('done', `${freeOn(atlas)} of ${atlas.size} GB free`);
    yield* me.write(`${freeOn(atlas)} of ${atlas.size} GB are free. This is what takes the rest:\n\n- **Backups:** ${atlas.backups} GB\n- **Docker images:** ${atlas.images} GB${full ? ', of which 21 GB are unused' : ''}\n- **System log:** ${atlas.log} GB\n- **Everything else:** ${atlas.other} GB${full ? '\n\nWrite "Clean up the disk" and I will ask before I remove anything.' : ''}`);
  }],
  [/screen/i, function* (me) { yield* me.write('atlas has no screen, so there is no picture to take.'); }],
  [/https?:|www\.|\.(com|org|net)\b|website|web page|news/i, function* (me, words) {
    const site = words.match(/[\w-]+(\.[\w-]+)+/)?.[0] ?? 'example.org', end = me.step('reading', `Reading ${site}`, 'web');
    yield 1800;
    end('done', `Read ${site}`);
    me.outside();
    yield* me.write(`In this demo I do not open real pages. On your own server I would read it and sum it up here in a few lines, with the address: https://${site}/`);
  }],
  [/\berrors?\b/i, function* (me) {
    const end = me.step('running', 'Asking the AI service');
    yield 1500;
    end('failed', 'The AI service did not answer');
    return { status: 'error', error: 'The AI service did not answer. Try again in a minute.' };
  }],
  [/offline|sleep/i, function* (me) {
    yield* me.write('atlas goes offline for a few seconds now. Write something: it waits on your phone and is sent when atlas is back.');
    me.nap(9000);
  }],
  [/status|server|atlas|computer|\bmemory\b|\bload\b|uptime/i, function* (me) {
    const end = me.step('checking', 'Checking atlas');
    yield 1700;
    end('done', 'Checked atlas');
    yield* me.write(health(me.world.atlas, me.at()));
  }],
  [/^(hi|hello|hey|good (morning|evening))\b/i, function* (me) { yield* me.write('Hi. What do you need done?'); }],
  [/thank/i, function* (me) { yield* me.write('You are welcome.'); }],
];

function* unknown(me) {
  yield* me.write('This demo has fixed answers, and that is not one of them. On your own server, the AI you choose works it out.\n\nTry "Server status", "Update packages" or "Delete the old backups".');
}
/** How the server is, for the ear: every open problem, as in problemsOn(). */
function status({ backup, immich, certificate }) {
  const wrong = [!backup && 'backup', immich === 'restarting' && 'container', certificate < 14 && 'certificate'].filter(Boolean);
  return (wrong.length ? ['attention', ...wrong, ...(backup ? [] : ['ask'])] : ['well']).map(spoken).join(' ');
}
/** What it answers in a spoken conversation. These answers are written for the ear and stand in shared/lines.js, because each sentence is also a clip in Beeko's voice. */
const said = [
  [/\bstart (it|the backup)\b|^(yes|yeah|sure|okay|ok|go ahead)\b/i, function* (me) {
    if (me.world.atlas.backup) return yield* me.write(spoken('started'));
    yield 500;
    const { yes } = yield { ...command(`systemctl restart ${BACKUP}`, 'This starts the backup of last night again.', CHANGED), title: `Restart ${BACKUP}?` };
    if (!yes) return yield* me.write(spoken('no'));
    yield* startBackup(me);
    yield* me.write(spoken('started'));
  }],
  [/backup.*report|report.*backup/i, function* (me) { // Everything in ~/reports may be sent, as the page "Allowed" says.
    const end = me.step('sending', 'Sending backup-report.pdf');
    yield 1300;
    me.file('backup-report.pdf', 'application/pdf', reportOf(me.world.atlas));
    end('done', 'Sent backup-report.pdf');
    yield* me.write(spoken('report'));
  }],
  [/^(?!.*(remind|every|clean|delete|update|restart|reboot)).*(status|\bserver\b|\batlas\b)/i, function* (me) {
    const end = me.step('checking', 'Checking atlas');
    yield 1700;
    end('done', 'Checked atlas');
    yield* me.write(status(me.world.atlas));
  }],
  [/thank/i, function* (me) { yield* me.write(spoken('thanks')); }],
];
/** aloud: the words were spoken, so the answer is for the ear. @returns {(me: import('./demo.js').Pretend, words: string, aloud?: boolean) => Generator} */
export const storyFor = (words, aloud = false) => (aloud && said.find(([fits]) => fits.test(words))?.[1]) || stories.find(([fits, , now]) => fits.test(words) && (now?.() ?? true))?.[1] || unknown;
