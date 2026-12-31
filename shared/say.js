// How a sentence is said. The screen keeps the sentence as it is written, only the voice gets these words.
// forEar('Memory is at 3.1 of 8 GB.').say  ->  'Memory is at three point one of eight gigabytes.'
import { LINES } from './lines.js';
import { others, SECRET, secretOf, tables, TYPED, typed } from './say-other.js';

/** True while a warning or a question is said. Then nothing is rounded and nothing is left out. Set by forEar(), which does one sentence after the other. */
let exact = false;

// ---- Numbers in English words ----
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const GROUPS = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']];
export function count(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  const [size, name] = GROUPS.find(([from]) => n >= from), rest = n % size;
  return `${count(Math.floor(n / size))} ${name}${rest ? ` ${count(rest)}` : ''}`;
}
const digits = (text) => [...text].map((c) => ONES[c]).join(' ');
const NEAR = /(?:\b(?:about|around|roughly|nearly|almost|over|under|than|least|most|up to)|[~≈<>≤≥])\s*$/i;
/** "3.1" or "1,284". More than three places behind the point are rounded, and everything from 10,000 on. The exact one is on the screen. before: what stands in front of it, so that it is not "about about". */
function number(text, before = '') {
  const plain = text.replace(/,/g, ''), [whole, part = ''] = plain.split('.'), about = NEAR.test(before) ? '' : 'about ';
  if (/^0\d/.test(whole)) return digits(whole);
  if (exact) return count(Number(whole)) + (part ? ` point ${digits(part)}` : '');
  if (!part && (whole.length === 5 || whole.length === 6) && Number(whole) % 500) return `${about}${count(Math.round(Number(whole) / 1000))} thousand`;
  if (part.length > 3) { const near = String(Number(Number(plain).toPrecision(3))); return near === plain || /e/.test(near) || near.length > 6 ? `${count(Number(whole))} point ${digits(part.slice(0, 6))}` : `${about}${number(near)}`; }
  if (!part && whole.length > 6 && /[1-9]/.test(whole.slice(3))) { const [size, name] = GROUPS.find(([from]) => Number(whole) >= from); return `${about}${number(String(Number((Number(whole) / size).toFixed(1))))} ${name}`; }
  return count(Number(whole)) + (part ? ` point ${digits(part)}` : '');
}
/** 443, 8080, 502 and 192 the way they are read from a list: in pairs. */
function pairs(text) {
  const n = Number(text);
  if (text.length < 3 || n < 100) return number(text);
  if (text.length > 4) return digits(text);
  const front = Number(text.slice(0, -2)), back = Number(text.slice(-2));
  if (!back) return text.length === 3 || front % 10 === 0 ? count(n) : `${count(front)} hundred`;
  return `${count(front)} ${back < 10 ? `oh ${ONES[back]}` : count(back)}`;
}
/** A measured value: 2.0 is two. A version is not measured, 9.10 stays nine point one zero. */
const measured = (text, before) => number(text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''), before);
const year = (n) => (n >= 2000 && n < 2010 ? count(n) : pairs(String(n)));
const SPECIAL = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const nth = (n) => count(n).replace(/[a-z]+$/, (last) => SPECIAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));

// ---- Units, money, times ----
const u = (one, many = `${one}s`) => [one, many];
const BYTES = { K: 'kilobyte', M: 'megabyte', G: 'gigabyte', T: 'terabyte', P: 'petabyte' }, BITS = { K: 'kilobits', M: 'megabits', G: 'gigabits', T: 'terabits' };
const UNITS = {
  '%': u('percent', 'percent'), '°C': u('degree'), '°F': u('degree Fahrenheit', 'degrees Fahrenheit'), '°': u('degree'), '¢': u('cent'), B: u('byte'), bytes: u('byte'),
  ms: u('millisecond'), 'µs': u('microsecond'), us: u('microsecond'), ns: u('nanosecond'), s: u('second'), sec: u('second'), secs: u('second'), min: u('minute'), mins: u('minute'), h: u('hour'), hr: u('hour'), hrs: u('hour'), d: u('day'),
  Hz: u('hertz', 'hertz'), kHz: u('kilohertz', 'kilohertz'), MHz: u('megahertz', 'megahertz'), GHz: u('gigahertz', 'gigahertz'),
  W: u('watt'), kW: u('kilowatt'), Wh: u('watt hour'), kWh: u('kilowatt hour'), V: u('volt'), mV: u('millivolt'), A: u('amp'), mA: u('milliamp'), Ah: u('amp hour'),
  rpm: u('R P M', 'R P M'), IOPS: u('I O P S', 'I O P S'), dB: u('decibel'), dBm: u('decibel', 'decibels'), px: u('pixel'), hPa: u('hectopascal'), ppm: u('P P M', 'P P M'), lx: u('lux', 'lux'), fps: u('frame per second', 'frames per second'), mm: u('millimetre'), cm: u('centimetre'), m: u('metre'), km: u('kilometre'), g: u('gram'), kg: u('kilo'),
  vCPU: u('virtual C P U', 'virtual C P Us'), vCPUs: u('virtual C P U', 'virtual C P Us'), req: u('request'), rps: u('request per second', 'requests per second'), qps: u('query per second', 'queries per second'),
};
for (const [k, name] of Object.entries(BYTES)) for (const key of [`${k}B`, `${k}iB`]) UNITS[key] = u(name);
for (const [k, name] of Object.entries(BITS)) { UNITS[`${k}bps`] = u(`${name} per second`, `${name} per second`); UNITS[`${k}bit`] = u(name.slice(0, -1), name); }
UNITS.kB = UNITS.KB; UNITS.kbps = UNITS.Kbps; UNITS.kbit = UNITS.Kbit;
const PER = { s: 'second', sec: 'second', min: 'minute', h: 'hour', hr: 'hour', hour: 'hour', day: 'day', d: 'day', week: 'week', mo: 'month', month: 'month', request: 'request', user: 'user', yr: 'year', year: 'year', GB: 'gigabyte', TB: 'terabyte', kWh: 'kilowatt hour' };
const MONEY = { $: ['dollar', 'cent'], '€': ['euro', 'cent'], '£': ['pound', ''], '¥': ['yen', ''], '₹': ['rupee', ''], '₦': ['naira', ''], USD: ['dollar', 'cent'], EUR: ['euro', 'cent'], GBP: ['pound', ''] };
const SCALE = { k: 'thousand', K: 'thousand', M: 'million', bn: 'billion', B: 'billion', million: 'million', billion: 'billion' };
const COUNTED = /^\s+(people\b|(?!(?:is|was|has|does|less|as|plus|versus|this|across)\b)[a-z]{3,}s\b)/; // "3M rows" is a count, "512M" is memory.
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
const DAYS = { Mon: 'Monday', Tue: 'Tuesday', Tues: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Thur: 'Thursday', Thurs: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const monthOf = (text) => MONTHS.findIndex((name) => name.startsWith(text.slice(0, 3)));
const one = (text) => Number(text.replace(/,/g, '')) === 1;
const unit = (value, name) => UNITS[name]?.[one(value) ? 0 : 1];
function money(value, sign, scale) {
  const [whole, part = ''] = value.replace(/,/g, '').split('.'), [name, small] = MONEY[sign], many = name === 'yen' || name === 'naira' ? name : `${name}s`;
  if (scale) return `${number(value)} ${SCALE[scale]} ${many}`;
  if (part.length > 2) return `${number(value)} ${many}`;
  const cents = Number(part.padEnd(2, '0')), all = whole.length > 9 ? number(whole) : count(Number(whole)); // A price is never rounded.
  if (!cents) return `${all} ${Number(whole) === 1 ? name : many}`;
  if (whole === '0' && small) return `${count(cents)} ${cents === 1 ? small : `${small}s`}`;
  return `${all} ${Number(whole) === 1 ? name : many} ${count(cents)}`;
}
/** 02:10 is "two ten AM". By ear the half of the day has to be said, or two in the night and two in the afternoon are the same. */
const SAID = /^,?\s+(this|last|yesterday|tomorrow|in the|every|each|at)\s+(morning|afternoon|evening|night)\b|^,?\s+tonight\b/i;
function clock(hour, minute, half, after = '') {
  const h = Number(hour), m = Number(minute), late = half ? /^p/i.test(half) : h >= 12;
  if (SAID.test(after) && h % 12) return `${count(h % 12)}${m ? ` ${m < 10 ? `oh ${ONES[m]}` : count(m)}` : ''}`;
  if (!m && !half && h === 0) return 'midnight';
  if (!m && !half && h === 12) return 'noon';
  return `${count(h % 12 || 12)}${m ? ` ${m < 10 ? `oh ${ONES[m]}` : count(m)}` : ''} ${late ? 'PM' : 'AM'}`;
}
const WEEK = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split(' ');
/** The five fields of cron as a person says them, or null when that would be longer than looking at them. at: "at" stands in front already. */
function planOf(fields, at = false) {
  const [m, h, day, month, week] = fields.split(/\s+/), one = /^\d{1,2}$/, step = (field) => /^\*\/(\d{1,2})$/.exec(field)?.[1];
  if (month !== '*') return null;
  if (day === '*' && week === '*' && !at) {
    if (h === '*' && (m === '*' || step(m))) return m === '*' || step(m) === '1' ? 'every minute' : `every ${count(Number(step(m)))} minutes`;
    if (h === '*' && one.test(m)) return Number(m) ? `every hour, ${count(Number(m))} ${m === '1' ? 'minute' : 'minutes'} past` : 'every hour';
    if (step(h) && m === '0') return step(h) === '1' ? 'every hour' : `every ${count(Number(step(h)))} hours`;
  }
  if (!one.test(m) || !/^\d{1,2}(,\d{1,2}){0,2}$/.test(h) || Number(m) > 59 || h.split(',').some((hour) => hour > 23)) return null;
  const all = h.split(',').map((hour) => clock(hour, m)), time = all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0];
  const days = day !== '*' ? (one.test(day) && week === '*' && day > 0 && day < 32 ? `on the ${nth(Number(day))} of every month` : null) : week === '*' ? 'every day' : week === '1-5' ? 'on weekdays' : /^(6,0|0,6|6,7|6-7)$/.test(week) ? 'on weekends' : /^[0-7]$/.test(week) ? `on ${WEEK[week]}s` : null;
  return days && (at ? `${time} ${days}` : `${days} at ${time}`);
}
const date = (y, m, d, now) => `${MONTHS[m - 1]} ${nth(Number(d))}${y && Number(y) !== now ? `, ${year(Number(y))}` : ''}`;

// ---- Names ----
// Only what a voice gets wrong when it reads the letters. Written the plain way where a recogniser understood that as well or better (24 December 2026).
const NAMES = {
  nginx: 'engine X', systemctl: 'system control', journalctl: 'journal control', systemd: 'system D', journald: 'journal D', sudo: 'soo doo', kubectl: 'cube control', k8s: 'kubernetes', kubernetes: 'kubernetes', mysql: 'my sequel', mariadb: 'maria D B', postgresql: 'postgres', sqlite: 'sequel light', mongodb: 'mongo D B',
  caddyfile: 'caddy file', dockerfile: 'docker file', dockerd: 'docker D', containerd: 'container D', cloudflared: 'cloudflare D', sshd: 'S S H D', httpd: 'H T T P D', fail2ban: 'fail to ban', ed25519: 'E D two five five one nine', certbot: 'Certbot', letsencrypt: "let's encrypt", iptables: 'I P tables', nftables: 'N F tables', ufw: 'U F W', crontab: 'cron tab', cron: 'cron', rsync: 'R sync', rclone: 'R clone', btrfs: 'butter F S', zfs: 'Z F S', ext4: 'ext four', xfs: 'X F S',
  tmux: 'tee mux', htop: 'H top', dmesg: 'D message', fstab: 'F S tab', chmod: 'change mode', chown: 'change owner', mkdir: 'make dir', localhost: 'local host', wireguard: 'wire guard', openvpn: 'open V P N', tailscale: 'tail scale', traefik: 'traffic', nextcloud: 'next cloud', vaultwarden: 'vault warden', jellyfin: 'Jellyfin', 'pi-hole': 'pie hole', pihole: 'pie hole', proxmox: 'prox mox', github: 'GitHub', openai: 'open A I', gitlab: 'git lab', ghcr: 'G H C R', www: 'W W W', fpm: 'F P M', cve: 'C V E', econnrefused: 'connection refused', etimedout: 'timed out', enospc: 'no space left', eacces: 'permission denied', enoent: 'no such file', eaddrinuse: 'address already in use', npm: 'N P M', apt: 'apt', dpkg: 'D package', redis: 'Redis', debian: 'Debian', raspbian: 'raspbian', libssl: 'lib S S L', libc: 'lib C', nvme: 'N V M E', ci: 'C I',
  'node.js': 'node J S', 'next.js': 'next J S', 'c++': 'C plus plus', 'c#': 'C sharp', '.net': 'dot net', ipv4: 'I P V four', ipv6: 'I P V six', wifi: 'Wi-Fi', 'wi-fi': 'Wi-Fi', oauth: 'O auth', url: 'U R L', urls: 'U R Ls', etc: 'etsy', usr: 'user', tmp: 'temp', mnt: 'mount', srv: 'S R V', var: 'var', src: 'source', wg: 'W G', eth: 'eth', db: 'D B', gz: 'G Z', md: 'M D', js: 'J S', ts: 'T S', py: 'pie', sh: 'S H', css: 'C S S', yml: 'yammel', yaml: 'yammel', json: 'jason', toml: 'tommel', io: 'I O', uk: 'U K', eu: 'E U', ai: 'A I', tv: 'T V',
};
for (const name of 'api ssh ssl tls dns vpn vps cpu gpu http https tcp udp nfs smb smtp imap ftp sftp php ntp dhcp mqtt lxc usb ssd hdd pdf csv xml html'.split(' ')) NAMES[name] = [...name.toUpperCase()].join(' ');
const AS_WORDS = { RAM: 'ram', ROM: 'rom', RAID: 'raid', NAS: 'nass', LAN: 'lan', WAN: 'wan', WLAN: 'W lan', JSON: 'jason', YAML: 'yammel', TOML: 'tommel', SWAP: 'swap', CRON: 'cron', SMART: 'smart', ACME: 'acme', SATA: 'satta', NVMe: 'N V M E', GUI: 'gooey', CORS: 'cores', SQL: 'S Q L', PIN: 'pin', SIM: 'sim', OK: 'okay', BIOS: 'bios', LTS: 'L T S' };
const SPELLED = new Set('PID API CPU GPU TPU IP URL URI UDP USB UPS ISO CA AI UI OS ID SSD IO CI CD UTC EU UK US USA UID GID IMAP SMTP AWS IAM UEFI IDE CEO FAQ OOM TOTP MFA 2FA VAT AM PM IOPS EOL EOF ACL UUID GDPR IPMI'.split(' '));
const SHORT = { 'e.g.': 'for example', 'i.e.': 'that is', 'etc.': 'and so on', 'vs.': 'versus', vs: 'versus', 'approx.': 'about', 'ca.': 'about', 'incl.': 'including', 'excl.': 'without', 'max.': 'at most', 'min.': 'at least', 'N/A': 'not available', 'w/o': 'without', 'w/': 'with', 'aka': 'also known as', 'a.k.a.': 'also known as', 'and/or': 'and or', 'TCP/IP': 'T C P I P', 'I/O': 'I O', 'CI/CD': 'C I C D', 'Dr.': 'Doctor', 'Mr.': 'Mister', 'Mrs.': 'Missis' };
const letters = (text) => [...text].join(' ');
const shout = (text) => { // CPU is spelled, WARNING is a word.
  const many = /^[A-Z0-9]{2,}s$/.test(text), name = many ? text.slice(0, -1) : text;
  if (AS_WORDS[name]) return AS_WORDS[name] + (many ? 's' : '');
  return SPELLED.has(name) || (/^[A-Z]{2,5}$/.test(name) && !/[AEIOUY]/.test(name)) ? letters(name) + (many ? 's' : '') : null;
};
/** One piece of a name: "db1", "sda1", "web", "02". */
function piece(text) {
  const known = NAMES[text.toLowerCase()] ?? shout(text);
  if (known) return known;
  if (/^(19|20)\d\d$/.test(text)) return year(Number(text));
  if (/^\d+$/.test(text)) return text.length > 4 ? digits(text) : number(text);
  if (/\d/.test(text)) return (text.match(/\d+|[^\d]+/g) ?? []).map((bit) => (/^\d/.test(bit) ? (bit.length > 4 ? digits(bit) : pairs(bit)) : NAMES[bit.toLowerCase()] ?? (/^(xv|[shv])d[a-z]$/.test(bit) || (bit.length < 4 && !/[aeiou]/i.test(bit)) ? letters(bit.toUpperCase()) : bit.length === 1 ? bit.toUpperCase() : bit))).join(' ');
  return /^(xv|[shv])d[a-z]$/.test(text) ? letters(text.toUpperCase()) : text;
}
/** A name made for machines, as words: "docker-compose", "my_app", "wg0". */
const naming = (text) => NAMES[text.toLowerCase()] ?? text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(\d)\.(?=\d)/g, '$1 point ').replace(/([a-z])(\d+ point )/gi, '$1 $2').split(/[-_.@+\s]+/).filter(Boolean).map((bit) => (/^[A-Z]{6,}$/.test(bit) ? bit.toLowerCase() : piece(bit))).join(' ');

// ---- Files, folders, addresses ----
const KINDS = { service: 'service', timer: 'timer', socket: 'socket', mount: 'mount', target: 'target', log: 'log', conf: 'config', cfg: 'config', ini: 'config', zip: 'archive', tar: 'archive', tgz: 'archive', '7z': 'archive', 'tar.gz': 'archive', 'tar.xz': 'archive', 'tar.zst': 'archive', 'tar.bz2': 'archive', bak: 'backup' };
const ENDINGS = 'service|timer|socket|mount|target|log|conf|cfg|ini|zip|tar|tgz|7z|tar\\.(?:gz|xz|zst|bz2)|bak|ya?ml|json|toml|md|txt|pdf|csv|xml|html?|css|[cm]?js|tsx?|py|sh|go|rs|rb|php|sql|db|env|pem|crt|key|jpe?g|png|gif|svg|webp|mp[34]|mkv|iso|img|deb|rpm|docx?|xlsx?|pptx?|gz|xz|zst|sock|pid|lock';
const FILE = `[\\w@+-]*(?:\\.[\\w@+-]+)*\\.(?:${ENDINGS})`;
const ROOTS = /^(~|\.{1,2}|etc|var|usr|opt|srv|home|root|mnt|media|tmp|run|boot|lib|lib64|proc|sys|data|backups?|bin|sbin|volumes?|config|storage|[A-Za-z]:)$/;
const HOSTS = 'com|org|net|io|dev|app|local|lan|home|internal|info|me|cloud|tech|xyz|ai|co|eu|de|fr|es|it|nl|be|ch|at|pl|se|no|dk|fi|uk|ie|us|ca|au|nz|in|jp|br|pt|ng|za|tv|site|online|example|test';
const without = /\b(the|a|an|this|that|your|my|our|its|unit|service|file|folder|directory|each|every|no|and the)\s*$/i;
/** "the caddy folder", but only "caddy" behind "the" and in front of "folder". */
const NOUN = /\b(mount|volume|path|partition|share|folder|directory|file)\s*$/i;
const called = (name, noun, { before, after }) => NOUN.test(before) ? name : `${without.test(before) ? '' : 'the '}${name}${noun && !new RegExp(`^\\s+${noun}s?\\b`, 'i').test(after) && !name.toLowerCase().endsWith(noun) ? ` ${noun}` : ''}`;
function file(text, where) {
  const end = new RegExp(`\\.(${ENDINGS})$`).exec(text), stem = end ? text.slice(0, end.index) : text;
  if (!end) return /file$/i.test(text) || NAMES[text.toLowerCase()]?.endsWith('file') ? called(naming(text), 'file', where) : null;
  if (!stem) return `dot ${naming(end[1])}`;
  const dated = /^(.*?[A-Za-z].*?)[-_.]((?:19|20)\d\d)-?(\d\d)-?(\d\d)$/.exec(stem);
  if (dated && dated[3] > 0 && dated[3] < 13 && dated[4] > 0 && dated[4] < 32) return `${file(`${dated[1]}.${end[1]}`, where)} from ${date(...dated.slice(2), where.now)}`;
  if (/^readme$/i.test(stem)) return called('read me', 'file', where);
  if (/^(docker-)?compose$/.test(stem)) return called('compose', 'file', where);
  return KINDS[end[1]] ? called(naming(stem), KINDS[end[1]], where) : `${naming(stem)} dot ${/^(pdf|csv|xml|html?|sql|php|pem|crt|png|svg|gif|rpm|xlsx?|pptx?|mp[34]|mkv|iso|rb|rs)$/.test(end[1]) ? piece(end[1].toUpperCase()) : naming(end[1])}`;
}
const PLAIN_FILES = /^(hosts|passwd|group|shadow|sudoers|hostname|authorized_keys|known_hosts|syslog|messages|resolv\.conf|environment)$/;
function path(text, where) {
  const bits = text.split(/[/\\]+/).filter(Boolean), last = bits.at(-1);
  if (!last) return 'root';
  if (text.startsWith('/dev/')) return naming(last);
  if (!ROOTS.test(bits[0]) && !/\.\w{1,5}$/.test(last)) return text.startsWith('/') ? `slash ${bits.map(naming).join(' slash ')}` : null;
  if (/^id_(rsa|ecdsa|ed25519)/.test(last)) return called('S S H key', '', where);
  if (last === '~') return called('home', 'folder', where);
  return PLAIN_FILES.test(last) ? called(naming(last), 'file', where) : file(last, where) ?? called(naming(last), 'folder', where);
}
const host = (text) => text.replace(/^www\./i, '').split('.').map((bit) => (/^(io|uk|eu|tv|ai)$/.test(bit) ? letters(bit.toUpperCase()) : naming(bit))).join(' dot ');
const ipv4 = (text) => text.split('.').map(pairs).join(' dot ');
const starts = (text) => `starting with ${[...text.slice(0, 4)].map((c) => (/\d/.test(c) ? ONES[c] : c.toUpperCase())).join(' ')}`;
/** "1.2.3" and "24.04": each part is a number of its own, not a decimal. What stands behind a dash is left out, unless it says that it is not final. */
function version(text) {
  const [front, ...tail] = text.split(/[-+]/), early = /^(rc|beta|alpha)\.?(\d*)$/i.exec(tail.join('') ?? '');
  return front.split('.').map((bit, i) => (/^0\d$/.test(bit) ? `oh ${ONES[bit[1]]}` : !i && /^20[1-9]\d$/.test(bit) ? year(Number(bit)) : bit.length === 3 ? pairs(bit) : count(Number(bit)))).join(front.split('.').length === 2 && /\.0\d$/.test(front) ? ' ' : ' point ') + (early ? ` ${early[1].toLowerCase() === 'rc' ? 'R C' : early[1].toLowerCase()}${early[2] ? ` ${count(Number(early[2]))}` : ''}` : '');
}

// ---- Code inside a sentence ----
const COMMANDS = /^(sudo|systemctl|journalctl|docker|podman|kubectl|apt|apt-get|dnf|yum|pacman|snap|brew|npm|npx|git|ssh|scp|rsync|curl|wget|cat|ls|cd|cp|mv|rm|mkdir|chmod|chown|df|du|free|top|htop|ps|kill|tail|head|grep|find|sed|awk|tar|nano|vim?|nginx|caddy|certbot|ufw|iptables|ip|ping|dig|crontab|echo|export|mount|umount|reboot|shutdown|service|\.\/|node|python3?|php|make|go)\b/;
const COMMAND = 'the command in the chat', SEEN = 'what you see in the chat', ADDRESS = 'the link in the chat', SETTING = 'that setting', PLAN = 'the schedule in the chat', KEY = 'the key in the chat';
const ALONE = new Map([[COMMAND, LINES.command], [SEEN, LINES.rest], [SETTING, LINES.rest], [PLAN, LINES.rest], [KEY, LINES.rest], [ADDRESS, LINES.link]]); // When there is nothing else in the sentence, it needs a verb.
/** "The cron job 0 3 * * 0 runs on Sundays" is clear without the signs. */
const planned = (fields, { before }) => (!exact && /\b(job|cron|schedule|entry|line|rule|timer)\s*$/i.test(before) ? '' : planOf(fields, /\bat\s*$/i.test(before)) ?? PLAN);
/** "The key is in the chat", "I removed the old key", "I found the key in the chat". Never the signs themselves, also not on a card. */
function secret(all, { before }) {
  const found = secretOf(all, before), place = exact ? 'on the screen' : 'in the chat'; if (!found) return null;
  if (found.by === '') return '';
  return found.by && found.by !== '=' ? place : `${without.test(before) ? '' : 'the '}${found.kind} ${place}`;
}
const CRON = '(?:[*\\d,/-]+\\s+){4}[*\\d,/-]+', ASSIGN = '[A-Za-z_][\\w.-]*=[^\\s`]*';
function code(text, where) {
  const inner = text.replace(/^`+|`+$/g, '').trim(), words = inner.split(/\s+/);
  if (!inner) return '';
  if (new RegExp(`^${CRON}$`).test(inner)) return planned(inner, where);
  if (new RegExp(`^${ASSIGN}$`).test(inner)) return exact ? walk(`${/\bset\s*$/i.test(where.before) ? 'set ' : ''}${inner}`, english, {}).map((part) => part.say).join('').replace(/^set /, '') : SETTING;
  if (inner.length < 30 && words.length < 4 && words.every((word) => /^[\w.@:+-]+$/.test(word) && !/^-/.test(word))) return walk(inner, english, where).map((part) => part.say).join('');
  if (words.length === 1 && !/[&|;<>${}()=*]/.test(inner)) { const all = walk(inner, english, where); if (all.length === 1) return all[0].say; }
  return (COMMANDS.test(inner) || words.length > 2 ? COMMAND : SEEN).replace(/^the /, without.test(where.before) ? '' : 'the ');
}

// ---- The rules, tried in this order at the beginning of each word ----
const N = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?', T = '(?:[01]?\\d|2[0-3]):[0-5]\\d', UNIT = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|');
const MON = '(?:January|February|March|April|May|June|July|August|September|October|November|December|(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)(?:\\.(?=\\s*\\d))?)', END = '(?![\\p{L}\\p{N}_])', PERS = `(?:\\s?/\\s?(${Object.keys(PER).join('|')})${END})?`;
const per = (name) => (name ? ` per ${PER[name]}` : ''), a = (name) => (name ? ` ${name === 'hour' || name === 'h' ? 'an' : 'a'} ${PER[name]}` : '');
const rule = (pattern, say, flags = '') => [new RegExp(pattern, `uy${flags}`), say];
const rules = [
  // Whole sentences that nobody would say as they are written
  rule(`(?:Its|The|Your|This) (?:cron |new )?schedule is (now )?\`*(${CRON})\`*`, ([, now_, fields], { before }) => { if (before.trim() && !/[.!?:]\s*$/.test(before)) return null; const plan = planOf(fields); return plan ? `It ${now_ ? 'now ' : ''}runs ${plan}` : 'The schedule is in the chat'; }),
  rule(`(I(?:'ve| have)?) (?:set|changed|added|updated) \`${ASSIGN}\`(?=\\s*(?:[.!]|$|in\\b))`, ([, who]) => (exact ? null : `${who} changed that setting`)),
  rule(`(?:the )?(?:RTT|round[- ]trip)(?: time)? min/avg/max(?:/(?:mdev|stddev))?\\s*[=:]\\s*[\\d.]+/([\\d.]+)/[\\d.]+(?:/[\\d.]+)?\\s?ms${END}`, ([, average]) => (exact ? null : `The round trip took ${measured(average)} ${unit(average, 'ms')} on average`), 'i'),
  rule('`+[^`]*`+', ([all], where) => code(all, where)),
  rule('(?:https?://|www\\.|[a-z][a-z0-9+.-]{1,20}://[^\\s:@/]*:[^\\s@/]+@)[^\\s<>"\'`]*[^\\s<>"\'`.,;:!?)\\]}*_]', ([all]) => { const place = /^(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})\/?$/i.exec(all); return place && place[1].split('.').length < 4 ? host(place[1]) : ADDRESS; }, 'i'),
  rule(SECRET, ([all], where) => secret(all, where)),
  rule('[\\w.+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+', ([all]) => (new RegExp(`\\.(${ENDINGS})$`).test(all) ? null : all.split('@').map((bit, i) => (i ? host(bit) : bit.split('.').map(naming).join(' dot '))).join(' at ')), 'i'),
  rule(CRON, ([all], where) => (all.includes('*') ? planned(all, where) : null)),
  // Things with numbers in them that are not numbers
  rule('\\*\\.(?=[a-z0-9])', () => 'star dot '),
  rule(`(?:\\[::\\]|0\\.0\\.0\\.0|\\*):(\\d{2,5})${END}`, ([, port]) => `all addresses, port ${pairs(port)}`), rule(`:(\\d{2,5})${END}`, ([, port], { before }) => (/\s$/.test(before) ? `port ${pairs(port)}` : null)),
  rule('[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:sha256:)[0-9a-f]{8,}', ([all]) => starts(all.replace('sha256:', '')), 'i'),
  rule('(?:[0-9a-f]{2}:){5}[0-9a-f]{2}', () => 'a mac address', 'i'),
  rule('(?:[0-9a-f]{1,4}:){2,7}:?(?:[0-9a-f]{0,4}:?)*(?:/\\d+)?|::1', ([all]) => (/::|[a-f]/i.test(all) && !/^\d\d?:\d\d/.test(all) ? (exact ? 'the I P V six address on the screen' : 'an I P V six address') : null), 'i'),
  rule(`((?:\\d{1,3}\\.){3}\\d{1,3})(?:/(\\d{1,2}))?(?::(\\d{2,5}))?${END}`, ([, ip, size, port], { before, after, all }) => !exact && !size && !port && /\bfrom\s*$/i.test(before) && !/\b(came|come|comes|coming|are|is|all|were|was)\s+from\s*$/i.test(before) && !/^\s+to\b/.test(after) && MANY.test(all) ? 'one address' : `${ipv4(ip)}${size ? ` slash ${count(Number(size))}` : ''}${port ? `, port ${pairs(port)}` : ''}`),
  rule(`(?!ed25519)(?=[0-9a-f]*\\d)(?=\\d*[a-f])[0-9a-f]{7,64}${END}`, ([all]) => starts(all)),
  rule(`(?=[0-9a-f]*\\d)(?=\\d*[a-f])[0-9a-f]{4,6}${END}`, ([all], { before }) => (/\b(commit|revision|hash|sha)\s*$/i.test(before) ? [...all].map((c) => ONES[c] ?? c.toUpperCase()).join(' ') : null)),
  rule(TYPED, ([all], { before, after }) => typed(all, before, after)?.map((group) => [...group].map((c) => ONES[c] ?? c).join(' ')).join(', ') ?? null),
  rule(`\\+\\d[\\d ()-]{7,}\\d${END}`, ([all]) => `plus ${all.match(/\d+/g).map(digits).join(', ')}`),
  rule(`CVE-(\\d{4})-(\\d{4,7})${END}`, ([, y, n]) => `C V E ${year(Number(y))}, ${n.length === 4 ? pairs(n) : digits(n)}`),
  rule(`HTTP/(\\d(?:\\.\\d)?)${END}`, ([, v], { after }) => `H T T P ${number(v)}${/^\s*\d/.test(after) ? ',' : ''}`),
  rule(`(UTC|GMT)\\s?([+-])(\\d{1,2})(?::(\\d\\d))?${END}`, ([, zone, sign, h, m]) => `${letters(zone)} ${sign === '+' ? 'plus' : 'minus'} ${count(Number(h))}${Number(m) ? ` ${count(Number(m))}` : ''}`),
  // An image of a container by its name and version, a snapshot by its name and day, an account by its machine
  rule(`(?:[a-z0-9][\\w.-]*(?::\\d+)?/)*([a-z0-9][\\w.-]*[a-z0-9]):(latest|v?\\d+(?:\\.\\d+)*(?:[-+][\\w.+-]*\\w)?)${END}`, ([all, name, tag]) => (/^\d+:|^localhost:|\.(?:com|org|net|io|dev|local|lan|example|test):\d+$/.test(all) || (!/[/v.]|latest/.test(all)) ? null : `${naming(name)}${tag === 'latest' ? ' latest' : `, version ${version(tag.replace(/^v/, ''))},`}`)),
  rule(`([a-z][\\w-]*(?:/[\\w.-]+)*)@[\\w.:-]*?((?:19|20)\\d\\d)-(\\d\\d)-(\\d\\d)[\\w.:-]*${END}`, ([, name, y, m, d], { now }) => (m > 12 || m < 1 || d > 31 ? null : `${name.split('/').map(naming).join(' ')} from ${date(y, m, d, now)}`)),
  rule(`([a-z_][\\w-]*)@(localhost|(?:\\d{1,3}\\.){3}\\d{1,3}|[a-z][\\w-]*)${END}(?![.:]\\w)`, ([, who, where]) => `${naming(who)} at ${/^\d/.test(where) ? ipv4(where) : naming(where)}`),
  // Dates and times
  rule(`((?:19|20)\\d\\d)-(\\d\\d)-(\\d\\d)(?:[T ](\\d\\d):(\\d\\d)(?::\\d\\d(?:\\.\\d+)?)?(Z)?)?${END}`, ([, y, m, d, h, min, z], { now }) => (m > 12 || m < 1 || d > 31 || d < 1 ? null : `${date(y, m, d, now)}${h ? ` at ${clock(h, min)}` : ''}${z ? ' U T C' : ''}`)),
  rule(`((?:19|20)\\d\\d)(\\d\\d)(\\d\\d)T(\\d\\d)(\\d\\d)(?:\\d\\d)?(Z)?${END}`, ([, y, m, d, h, min, z], { now }) => (m > 12 || m < 1 || d > 31 || d < 1 || h > 23 || min > 59 ? null : `${date(y, m, d, now)} at ${clock(h, min)}${z ? ' U T C' : ''}`)),
  rule(`(\\d{1,2})([./])(\\d{1,2})\\2((?:19|20)\\d\\d)${END}`, ([, x, , y, z], { now, monthFirst }) => { const [d, m] = Number(y) > 12 || (monthFirst && Number(x) <= 12) ? [y, x] : [x, y]; return m > 12 || d > 31 ? null : date(z, m, d, now); }),
  rule(`(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MON})(?:,? ((?:19|20)\\d\\d))?${END}`, ([, d, m, y], { now, before }) => (d > 31 ? null : `${/\bthe\s*$/i.test(before) ? '' : 'the '}${nth(Number(d))} of ${MONTHS[monthOf(m)]}${y && Number(y) !== now ? `, ${year(Number(y))}` : ''}`)),
  rule(`(${MON}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? ((?:19|20)\\d\\d))?(?![\\p{L}\\p{N}_:.]\\d|\\d)${END}`, ([, m, d, y], { now }) => (d > 31 ? null : date(y, monthOf(m) + 1, d, now))),
  rule(`(${MON}) ((?:19|20)\\d\\d)${END}`, ([, m, y]) => `${MONTHS[monthOf(m)]} ${year(Number(y))}`),
  rule(`(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\s?[-–]\\s?(Mon|Tue|Wed|Thu|Fri|Sat|Sun)${END}`, ([, from, to]) => `${DAYS[from]} to ${DAYS[to]}`),
  rule(`(Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat|Sun)\\.?(?=,? (?:\\d|${MON}|at\\b))`, ([, d]) => DAYS[d]),
  rule(`(${T})(?::\\d\\d)?\\s?[-–]\\s?(${T})${END}`, ([, from, to]) => `${clock(...from.split(':'))} to ${clock(...to.split(':'))}`),
  rule(`(\\d{1,2}):(\\d\\d)(?::(\\d\\d))?(?:\\s?([ap]\\.?m\\b\\.?))?${END}`, ([, h, m, s, half], { before, after }) => {
    if (!half && /\b(took|takes|lasted|ran for|runs for|duration)\s*:?\s*$/i.test(before)) return spans(s ? [[h, 'h'], [m, 'min'], [s, 's']] : [[h, 'min'], [m, 's']]);
    return h > 23 || m > 59 ? null : clock(h, m, half, after);
  }, 'i'),
  rule(`(\\d{1,2})\\s?([ap])\\.?m(?:\\.(?=\\s+\\p{Ll}))?${END}`, ([, h, half]) => (h > 12 ? null : `${count(Number(h))} ${half.toUpperCase()}M`), 'i'),
  rule(`(?:\\d+\\s?(?:d|h|m|min|s)\\s?){2,}${END}`, ([all]) => spans([...all.matchAll(/(\d+)\s?(d|h|min|m|s)/g)].map(([, n, name]) => [n, name === 'm' ? 'min' : name]))),
  // Versions
  rule(`([a-z][a-z-]*[a-z])[-/](\\d+\\.\\d+(?:\\.\\d+)*(?:[-+~][\\w.+~-]*\\w)?)${END}`, ([, name, all]) => `${naming(name)} ${version(all.replace(/~/g, '-'))}`, 'i'),
  rule(`(?:v|version |release )(\\d+(?:\\.\\d+)*(?:[-+][\\w.+-]*\\w)?)${END}`, ([, all]) => `version ${version(all)}`, 'i'),
  rule(`\\d+\\.\\d+\\.\\d+(?:\\.\\d+)*(?:[-+][\\w.+-]*\\w)?${END}`, ([all]) => version(all)),
  rule(`(Ubuntu|Debian|Fedora|Alpine|Node(?:\\.js)?|Python|PHP|Go|Ruby|Java|Postgres(?:QL)?|MySQL|MariaDB|Redis|nginx|Caddy|Docker|Kubernetes|Kernel|Linux|Android|iOS|macOS|Windows|Beeko)( )(\\d+(?:\\.\\d+)*(?:[-+][\\w.+-]*\\w)?)${END}(?!\\s?(?:${UNIT})${END})`, ([, name, , all]) => `${naming(name)} ${version(all)}`, 'i'),
  // Money
  rule(`(?:US)?([$€£¥₹₦])\\s?(${N})(?:\\s?(k|K|M|bn|B|million|billion)${END})?${PERS}`, ([, sign, value, scale, each]) => money(value, sign, scale) + a(each)),
  rule(`(${N})\\s?(€|£|₦|USD|EUR|GBP)${PERS}`, ([, value, sign, each]) => money(value, sign) + a(each)),
  rule(`(USD|EUR|GBP)\\s?(${N})${PERS}`, ([, sign, value, each]) => money(value, sign) + a(each)),
  // How much of how much, from where to where
  rule('(\\d{1,2})[.)]\\s+(?=\\p{L})', ([, n], { before }) => (/(^|[,:;]\s*)$/.test(before) ? `${count(Number(n))}, ` : null)),
  rule(`24/7${END}`, () => 'twenty-four seven'),
  rule(`(?:${N})(?:\\s?/\\s?(?:${N})){2,}(?:\\s?(${UNIT}))?${END}`, ([all, name]) => `${all.replace(name ?? '', '').split('/').map((n) => number(n.trim())).join(', ')}${name ? ` ${unit('2', name)}` : ''}`),
  rule(`(${N})\\s?(${UNIT})?\\s?/\\s?(${N})\\s?(${UNIT})${END}`, ([, x, first, y, name]) => (first && first !== name ? `${measured(x)} ${unit(x, first)} of ${measured(y)} ${unit(y, name)}` : `${measured(x)} of ${measured(y)} ${unit(y, name)}`)),
  rule(`(${N})[KMGT]?/(${N})([KMGT])${END}`, ([, x, y, scale]) => `${number(x)} of ${number(y)} ${unit(y, `${scale}B`)}`),
  rule(`(\\d+)/(tcp|udp)${END}`, ([, port, how]) => `${pairs(port)} ${letters(how.toUpperCase())}`, 'i'),
  rule(`(\\d{1,2})/(\\d{1,2})${END}(?!/)`, ([, x, y], { before, now, monthFirst, region }) => { // "on 3/11" is a day. Which one is only known with a country.
    if (!/\b(on|since|until|till|by)\s*$/i.test(before)) return null;
    const [d, m] = monthFirst ? [y, x] : [x, y];
    return region && m < 13 && d < 32 ? date('', m, d, now) : `${count(Number(x))} ${count(Number(y))}`;
  }),
  rule(`(\\d+(?:\\.\\d+)?)\\s?/\\s?(\\d+)${END}(?!/)`, ([, x, y]) => (Number(x) <= Number(y) ? `${number(x)} of ${number(y)}` : `${number(x)} slash ${number(y)}`)),
  rule(`(${N})\\s?[-–]\\s?(${N})(?:\\s?(${UNIT})${END})?${PERS}(?![-\\d])`, ([, x, y, name, each]) => (Number(x.replace(/,/g, '')) < Number(y.replace(/,/g, '')) ? `${number(x)} to ${number(y)}${name ? ` ${unit('2', name)}` : ''}${per(each)}` : null)),
  // A number and its unit
  rule(`(${N})\\s?(${UNIT})${END}${PERS}`, ([, value, name, each], { before, after }) => {
    const kind = /^[ -]\p{Ll}*(SSD|disk|drive|file|image|plan|limit|volume|card|server|window|archive|log|dump|partition|ram|memory)\b/iu.exec(after)?.[1], of = /B$/.test(name) && /^\s+(RAM|memory|swap)\b/i.test(after) ? ' of' : '';
    if (/\b(an?|per|the)\s*$/i.test(before) && kind || /\b(an?|the)\b[^.,;:]*[/,]\s*$/i.test(before) && kind === 'plan') return `${measured(value)} ${UNITS[name][0]}${per(each)}`;
    if (/^(B|bytes)$/.test(name) && !exact && Number(value.replace(/,/g, '')) > 9999) return bytes(Number(value.replace(/,/g, ''))) + per(each);
    return `${measured(value, before)} ${unit(value, name)}${per(each)}${of}`;
  }),
  rule(`(${N})([kKMGTB])${END}${PERS}`, ([all, value, scale, each], { after }) => per(each) && scale !== 'G' && scale !== 'T' ? `${number(value)} ${SCALE[scale]}${per(each)}` : (/^[248]K$/.test(all) ? `${number(value)} K` : scale === 'k' || (SCALE[scale] && (COUNTED.test(after) || scale === 'B')) ? `${number(value)} ${SCALE[scale]}` : `${measured(value)} ${unit(value, `${scale}B`)}${per(each)}`)),
  rule(`(\\d+)m${END}`, ([, value]) => `${number(value)} ${unit(value, 'min')}`),
  rule(`2x (fast|quick|slow|larg|bigg|small|long|short|high|low|cheap)er( than)?${END}`, ([, how, than = '']) => `twice as ${{ larg: 'large', bigg: 'big' }[how.toLowerCase()] ?? how.toLowerCase()}${than && ' as'}`, 'i'),
  rule(`2x more(?: ([a-z]+))?( than)?${END}`, ([, what = '', than = ''], { after }) => (what === 'than' ? 'twice as much as' : !than && /\bthan\b/.test(after) ? null : `twice as ${/s$/.test(what) ? 'many' : 'much'}${what && ` ${what}`}${than && ' as'}`)),
  rule(`(${N})x${END}`, ([, value], { before }) => (value !== '1' && value !== '2' ? `${number(value)} times` : /\b(?:to|at|an?|the|is)\s*$/i.test(before) ? `${number(value)} X` : value === '1' ? 'once' : 'twice')),
  rule(`(\\d+)(?:st|nd|rd|th)${END}`, ([, value]) => nth(Number(value))),
  rule(`(\\d+)\\+(?![\\d\\w])`, ([, value]) => `${number(value)} or more`),
  // A number by itself: what stands in front of it says how it is read
  rule(`chmod (?=0?[0-7]{3}${END})`, (_, { before }) => (/\b(mode|permissions?)\s+(is|are|to|of)\s*$/i.test(before) ? '' : null)),
  rule(`(\\d{3,5})${END}(?![.,]\\d)`, ([, value], { before }) => {
    if (/\b(ports?|HTTP|error|status|code|codes|returns?|returned|answers? with|answered with|exit|signal|number|chmod|mode|permissions?|mode is|permissions are|PID|UID|GID|ID|VM|CT|process|line|job|ticket|issue|order|account)\s*:?\s*$|#$/i.test(before)) return pairs(value);
    if (value.length < 5 && /\b(ports?|firewall)\b[^.!?]*$/i.test(before)) return pairs(value);
    return /^(19|20)\d\d$/.test(value) && /\b(in|since|until|till|of|by|before|after|from|year|spring|summer|autumn|fall|winter)\s*$/i.test(before) ? year(Number(value)) : null;
  }),
  rule(`\\d{8,}${END}(?![.,]\\d)`, ([all], { before }) => (/^\d0+$/.test(all) ? null : `${/\b(sector|block|inode|id|number|serial|account|ticket|order|job|process|pid)\s*:?\s*$/i.test(before) ? '' : 'the number '}ending in ${digits(all.slice(-4))}`)),
  rule(`(${N})(?=\\s+(?:euros?|dollars?|pounds?|cents?|USD|EUR|GBP)${END})`, ([all]) => count(Math.floor(Number(all.replace(/,/g, '')))) + (all.includes('.') ? ` point ${digits(all.split('.')[1])}` : ''), 'i'),
  rule(`(\\d{5,6})(?![.,]?\\d|[\\p{L}_])`, ([all], { after }) => (/^\s+(?:(?:new|old|open|large|small|failed|other|more)\s+)?(?:(?!(?:is|was|has|does)\b)\p{Ll}+s|of)\b/u.test(after) ? null : count(Number(all)))), // Without a comma and without a thing that is counted it may be a name: "Build 23145 failed".
  rule(`(${N})(?![\\p{L}_])`, ([all], { before }) => (/\b(load|average|averages|avg|took|after|uptime)\b(?:[^.!?]|\.(?=\d))*$/i.test(before) ? measured(all, before) : number(all, before))),
  // Files, folders, names
  rule(`(?:~|\\.{1,2}|[A-Za-z]:)?(?:[/\\\\][\\w.@+-]*[\\w@+-])+[/\\\\]?|[/\\\\](?=[\\s.,;:!?)]|$)|~(?=[\\s.,]|$)`, ([all], where) => path(all, where)),
  rule(`(?:[\\w@+-]+/)+${FILE}${END}`, ([all], where) => file(all.split('/').at(-1), where)),
  rule(`${FILE}${END}(?!/)`, ([all], where) => (NAMES[all.toLowerCase()] ?? file(all, where)), 'i'),
  rule(`(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${HOSTS})(?::(\\d{2,5}))?((?:/[\\w.-]*\\w)*)/?${END}`, ([all, port, rest]) => `${host(all.slice(0, all.length - (rest?.length ?? 0)).replace(/(:\d+)?\/?$/, ''))}${port ? `, port ${pairs(port)}` : ''}${rest && rest.split('/').length < 4 ? rest.split('/').filter(Boolean).map((bit) => ` slash ${naming(bit)}`).join('') : ''}`, 'i'),
  rule(`localhost(?::(\\d{2,5}))?${END}`, ([, port]) => `local host${port ? `, port ${pairs(port)}` : ''}`, 'i'),
  rule(`(?:${Object.keys(SHORT).sort((x, y) => y.length - x.length).map((key) => key.replace(/[./]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, ([all], { after }) => SHORT[all] + (all === 'etc.' && !after.trim() ? '.' : '')),
  rule('No\\. ?(?=\\d)|#(?=\\d)', () => 'number ', 'i'),
  rule('--?(?=[a-z])', ([all], { before }) => (/[^\s(]$/.test(before) ? null : all === '--' ? 'dash dash ' : 'dash ')),
  rule(`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+)${END}`, ([all]) => (all === all.toUpperCase() ? all.toLowerCase().split('_').map((bit) => NAMES[bit] ?? shout(bit.toUpperCase()) ?? bit).join(' ') : naming(all))),
  rule('Node\\.js|Next\\.js|C\\+\\+|C#|\\.NET|Pi-hole|Wi-Fi|WiFi', ([all]) => NAMES[all.toLowerCase()], 'i'),
  rule(`s/he${END}`, () => 'he or she', 'i'), rule(`(he|him|his|she|hers?|they|them|theirs?|mine|yours?)/(he|him|his|she|hers?|they|them|theirs?|mine|yours?)${END}`, ([, x, y]) => `${x} or ${y}`, 'i'),
  rule('[A-Za-z]+(?:/[A-Za-z]+)+', ([all]) => all.split('/').map((bit) => walk(bit, english, {})[0].say).join(' ')),
  rule(`[a-z]+(?:-[a-z]+)+${END}`, ([all]) => (NAMES[all] ?? (all.split('-').some((bit) => NAMES[bit]) && !/-(to|by|and|in|up|down|on|off)\b/.test(all) ? naming(all) : all))),
  rule(`[\\p{L}\\p{N}]+(?:-\\p{N}+)?${END}`, ([all]) => (/\d/.test(all) || /^(xv|[shv])d[a-z]$/.test(all) ? naming(all) : NAMES[all.toLowerCase()] ?? shout(all) ?? all)),
];
/** Something that happened often. Who it came from is a detail then. */
const MANY = /\b\d[\d,]*\s+(?:\w+\s+){0,3}(times|tries|logins?|attempts?|requests?|connections?|hits|failures|scans|errors)\b/i;
const spans = (list) => list.filter(([n], i) => Number(n) || (list.length === 1 && !i)).map(([n, name]) => `${number(String(Number(n)))} ${unit(n, name)}`).join(' ');
const bytes = (n) => { const step = Math.min(4, Math.floor(Math.log10(n) / 3)), value = String(Number((n / 1000 ** step).toFixed(1))); return `about ${number(value)} ${unit(value, `${' KMGT'[step]}B`)}`; };
const MARKS = { '✅': 'okay', '✔': 'okay', '🟢': 'okay', '❌': 'failed', '✖': 'failed', '🔴': 'failed', '⚠': 'warning', '🟡': 'warning' };
/** Signs between the words. before and after are what stands around them. */
const signs = [
  // "caddy is up" says enough. A single name, or a mark behind the words, needs the word.
  rule('[✅✔🟢❌✖🔴⚠🟡]\\uFE0F?\\s*', ([all], { before, after }) => { const word = MARKS[[...all][0]], first = !before.trim() || /[.!?:,]\s*$/.test(before); return !WORD.test(after) ? `${first ? '' : ', '}${word}` : word === 'okay' && /\p{L}\S*\s+\S/u.test(after) ? (first ? '' : ', ') : `${first ? '' : ', '}${word}: `; }),
  rule('\\s*(?:->|=>|[→⇒➜])\\s*', (_, { before, after }) => (/[\d)%]\s*$/.test(before) && /^\s*[v~\d$€£]/.test(after) ? ' to ' : ', ')),
  rule('[↓↑]\\s*', ([all]) => (all[0] === '↓' ? 'down ' : 'up ')),
  rule('[~≈]\\s*(?=[\\d$€£])', () => 'about '), rule('(?:<=|≤)\\s*(?=[\\d$€£])', () => 'at most '), rule('(?:>=|≥)\\s*(?=[\\d$€£])', () => 'at least '), rule('<\\s*(?=[\\d$€£])', () => 'less than '), rule('>\\s*(?=[\\d$€£])', () => 'more than '), rule('±\\s*(?=\\d)', () => 'plus or minus '),
  rule('[-−–](?=[\\d$€£])', (_, { before }) => (!before || /[\s(]$/.test(before) ? 'minus ' : ' ')), rule('\\+(?=\\d)', (_, { before }) => (/\b(up|by|grew|rose)\s*$/i.test(before) ? '' : 'plus ')),
  rule('\\s*&\\s*', () => ' and '), rule('\\s*[×]\\s*', () => ' by '), rule('\\s*==?\\s*', (_, { before }) => (/\bset\s+\S+$/i.test(before) ? ' to ' : ' equals ')), rule('\\s+\\+\\s+', () => ' plus '),
  rule('\\s+[—–-]+\\s+|\\s*—\\s*', () => ', '), rule('\\s*…|\\.{3}', () => '.'),
  rule('\\s+/\\s+', (_, { before, after }) => (/\b(disk|on|of|in|to|from|under|partition|volume|(file ?)?system)$/i.test(before) || /^(is|has|was)\b/.test(after) ? ' root ' : ', ')), rule('\\s+\\|\\s+', () => ', '), rule('\\s*\\((?:\\d{1,3}\\.){3}\\d{1,3}\\)', (_, { before }) => (exact || !/\p{L}$/u.test(before) ? null : '')), rule('\\s*[([{](?!::\\])\\s*', (_, { before }) => (before.trim() && !/[,.:;]\s*$/.test(before) ? ', ' : before.trim() ? ' ' : '')), rule('[)\\]}](?=\\s*[.,;:!?]|\\s*$)', () => ''), rule('[)\\]}]', () => ','),
  rule('[„“”«»"`*_|~^\\\\<>]|(?<!\\p{L})[\'‘’]|[\'‘’](?!\\p{L})', () => ''), rule(';', () => ','),
];
const english = [...others, ...rules, ...signs], WORD = /[\p{L}\p{N}]/u;

/** Cuts a sentence into parts. show is what stands there, say is how it sounds. Put together again, the parts are the whole sentence. */
function walk(text, list, around = {}) {
  const parts = [];
  for (let at = 0; at < text.length;) {
    const fresh = !at || !WORD.test(text[at - 1]) || !WORD.test(text[at]), near = { ...around, before: (around.before ?? '') + text.slice(Math.max(0, at - 40), at), after: '' };
    let show = '', say = null;
    if (fresh) for (const [pattern, words] of list) {
      pattern.lastIndex = at;
      const found = pattern.exec(text);
      if (!found?.[0]) continue;
      near.after = text.slice(at + found[0].length, at + found[0].length + 40) || around.after || '';
      say = words(found, near);
      if (say !== null) { show = found[0]; break; }
    }
    if (!show) show = say = /^[\p{L}\p{M}]+/u.exec(text.slice(at))?.[0] ?? String.fromCodePoint(text.codePointAt(at));
    parts.push({ show, say });
    at += show.length;
  }
  return parts;
}

/** A question wants a yes, and a warning wants to be understood. Both are said in full. */
const WHOLE = /\?["'”’»)\]*_]*\s*$|^[^\p{L}\p{N}]*(?:warning|caution|careful|attention|important|danger)\b|⚠/iu;
/**
 * @param {string} text one sentence, as toSpeech() gives it
 * @param {{ lang?: string, now?: number, exact?: boolean }} [how] lang such as 'en-US' or 'de'. now: the present year, which is not said with a date.
 *   exact: it stands on a card, so nothing is rounded or left out. A question and a warning are always said like that
 * @returns {{ say: string, parts: { show: string, say: string }[] }} parts: the words on the screen and how each of them sounds, for the captions
 */
export function forEar(text, { lang = 'en', now = new Date().getFullYear(), exact: all = false } = {}) {
  const short = lang.slice(0, 2).toLowerCase(), around = { now, all: text.slice(0, 600) };
  exact = all || WHOLE.test(text);
  const parts = short === 'en' ? walk(text, english, { ...around, monthFirst: /-US$/i.test(lang), region: /-\w\w$/.test(lang) }) : walk(text, tables(short).rules, around);
  exact = false;
  const joined = [];
  for (const { show, say } of parts) { // Words stay together, so that a word lights up as a whole.
    const last = joined.at(-1), glue = last && !/\s$/.test(last.show) && !/^\s/.test(show);
    if (glue || (last && /^\s+$/.test(show))) { last.show += show; last.say += say; } else joined.push({ show, say });
  }
  const clean = (words) => words.replace(/\s+/g, ' ').replace(/ ([,.!?:])/g, '$1').replace(/([,:.])(?:\s*,)+/g, '$1').replace(/,([.!?:])/g, '$1');
  for (const part of joined) part.say = clean(part.say);
  const end = joined.at(-1), alone = short === 'en' && end && ALONE.get(end.say.trim().replace(/\.$/, ''));
  if (alone && (joined.length === 1 || /[.!?:]\s*$/.test(joined.at(-2).say))) end.say = alone;
  return { say: clean(joined.map((part) => part.say).join('')).trim().replace(/^[\s,]+/, ''), parts: joined };
}
/** The same sentence for the captions: without the marks of code, and a long address only by its host. */
export const forScreen = (text) => text.replace(/`/g, '').replace(/https?:\/\/(?:www\.)?([^\s/]+)\/?[^\s]*[^\s.,;:!?)\]]|https?:\/\//gi, '$1').trim();
