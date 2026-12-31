// The same for other languages, much smaller: signs, units, times and addresses become words, and the numbers stay digits for the voice.
// A language that is not here only loses what cannot be said. Written without native speakers: each table needs one to listen.
const kinds = ['KB', 'MB', 'GB', 'TB', 'ms', 's', 'min', 'h', 'd', '%', '°C', 'Mbit/s', 'Gbit/s', 'MB/s', 'GB/s', 'GHz', 'MHz', 'W', 'kWh', 'V'];
const words = {
  de: { units: 'Kilobyte|Megabyte|Gigabyte|Terabyte|Millisekunden|Sekunden|Minuten|Stunden|Tage|Prozent|Grad|Megabit pro Sekunde|Gigabit pro Sekunde|Megabyte pro Sekunde|Gigabyte pro Sekunde|Gigahertz|Megahertz|Watt|Kilowattstunden|Volt', money: ['Euro', 'Dollar', 'Pfund'], of: 'von', to: 'bis', arrow: 'auf', about: 'etwa', less: 'weniger als', more: 'mehr als', most: 'höchstens', least: 'mindestens', minus: 'minus', and: 'und', dot: 'Punkt', port: 'Port', version: 'Version', command: 'den Befehl im Chat', link: 'den Link im Chat', seen: 'was im Chat steht', okay: 'in Ordnung', failed: 'fehlgeschlagen', warning: 'Achtung', clock: (h, m) => (m ? `${h} Uhr ${m}` : `${h} Uhr`), months: 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember', day: (d, m) => `${d}. ${m}`, short: { 'z. B.': 'zum Beispiel', 'z.B.': 'zum Beispiel', 'd. h.': 'das heißt', 'd.h.': 'das heißt', 'usw.': 'und so weiter', 'bzw.': 'beziehungsweise', 'ca.': 'etwa', 'inkl.': 'inklusive', 'ggf.': 'gegebenenfalls', 'evtl.': 'eventuell' }, after: /^\s*Uhr\b/ },
  es: { units: 'kilobytes|megabytes|gigabytes|terabytes|milisegundos|segundos|minutos|horas|días|por ciento|grados|megabits por segundo|gigabits por segundo|megabytes por segundo|gigabytes por segundo|gigahercios|megahercios|vatios|kilovatios hora|voltios', money: ['euros', 'dólares', 'libras'], of: 'de', to: 'a', arrow: 'a', about: 'unos', less: 'menos de', more: 'más de', most: 'como máximo', least: 'al menos', minus: 'menos', and: 'y', dot: 'punto', port: 'puerto', version: 'versión', command: 'el comando del chat', link: 'el enlace del chat', seen: 'lo que ves en el chat', okay: 'bien', failed: 'ha fallado', warning: 'atención', clock: (h, m) => (m ? `${h} y ${m}` : `${h} en punto`), months: 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre', day: (d, m) => `${d} de ${m}`, short: { 'p. ej.': 'por ejemplo', 'p.ej.': 'por ejemplo', 'etc.': 'etcétera', 'aprox.': 'aproximadamente' } },
  fr: { units: 'kilooctets|mégaoctets|gigaoctets|téraoctets|millisecondes|secondes|minutes|heures|jours|pour cent|degrés|mégabits par seconde|gigabits par seconde|mégaoctets par seconde|gigaoctets par seconde|gigahertz|mégahertz|watts|kilowattheures|volts', money: ['euros', 'dollars', 'livres'], of: 'sur', to: 'à', arrow: 'à', about: 'environ', less: 'moins de', more: 'plus de', most: 'au maximum', least: 'au moins', minus: 'moins', and: 'et', dot: 'point', port: 'port', version: 'version', command: 'la commande dans le chat', link: 'le lien dans le chat', seen: 'ce que vous voyez dans le chat', okay: 'en ordre', failed: 'en échec', warning: 'attention', clock: (h, m) => (m ? `${h} heures ${m}` : `${h} heures`), months: 'janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre', day: (d, m) => `${d === '1' ? 'premier' : d} ${m}`, short: { 'p. ex.': 'par exemple', 'etc.': 'et cetera', 'env.': 'environ', 'c.-à-d.': "c'est-à-dire" } },
  pt: { units: 'kilobytes|megabytes|gigabytes|terabytes|milissegundos|segundos|minutos|horas|dias|por cento|graus|megabits por segundo|gigabits por segundo|megabytes por segundo|gigabytes por segundo|gigahertz|megahertz|watts|quilowatts-hora|volts', money: ['euros', 'dólares', 'libras'], of: 'de', to: 'a', arrow: 'para', about: 'cerca de', less: 'menos de', more: 'mais de', most: 'no máximo', least: 'pelo menos', minus: 'menos', and: 'e', dot: 'ponto', port: 'porta', version: 'versão', command: 'o comando no chat', link: 'o link no chat', seen: 'o que está no chat', okay: 'tudo certo', failed: 'falhou', warning: 'atenção', clock: (h, m) => (m ? `${h} e ${m}` : `${h} horas`), months: 'janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro', day: (d, m) => `${d} de ${m}`, short: { 'p. ex.': 'por exemplo', 'etc.': 'etcétera', 'aprox.': 'aproximadamente' } },
  it: { units: 'kilobyte|megabyte|gigabyte|terabyte|millisecondi|secondi|minuti|ore|giorni|per cento|gradi|megabit al secondo|gigabit al secondo|megabyte al secondo|gigabyte al secondo|gigahertz|megahertz|watt|chilowattora|volt', money: ['euro', 'dollari', 'sterline'], of: 'su', to: 'a', arrow: 'a', about: 'circa', less: 'meno di', more: 'più di', most: 'al massimo', least: 'almeno', minus: 'meno', and: 'e', dot: 'punto', port: 'porta', version: 'versione', command: 'il comando nella chat', link: 'il link nella chat', seen: 'quello che vedi nella chat', okay: 'a posto', failed: 'non riuscito', warning: 'attenzione', clock: (h, m) => (m ? `${h} e ${m}` : `${h} in punto`), months: 'gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre', day: (d, m) => `${d === '1' ? 'primo' : d} ${m}`, short: { 'ad es.': 'ad esempio', 'ecc.': 'eccetera' } },
};
/** For every language. Signs nobody can see go, except the two that join letters in Persian or Hindi. A tag that some paid voices would obey goes.
 *  The name another agent listens to would wake it at the start of a sentence: it goes, or becomes the name of its maker when the sentence is about it. */
const MAKER = { alexa: 'the agent from Amazon', siri: 'the agent from Apple', bixby: 'the agent from Samsung' };
export const others = [
  [/(?:(?![\s\u200c\u200d])\p{C})+|(?<!\p{L})[\u200c\u200d]+|[\u200c\u200d]+(?!\p{L})/uy, () => ''],
  [/<\/?[a-z][^<>]{0,200}>/iuy, () => ''],
  [/(?:(hey|ok|okay|hi|hello),?\s+)?(alexa|siri|bixby|google)(?![\p{L}\p{N}])([,:!.\s]*)/iuy, ([, call, name, rest], { before, after }) => {
    if (!/(^|[.!?:;,"“'‘(])\s*$/.test(before) || (/google/i.test(name) && !call)) return null;
    return call || /[,:!.]/.test(rest) || !after ? '' : `${MAKER[name.toLowerCase()] ?? name}${rest}`;
  }],
];
// ---- Keys, tokens and passwords. Nobody can follow forty signs by ear, and nobody else in the room should hear them: the voice says that they stand in the chat ----
const MADE = /^(?:SHA256:)?(?:(?:sk|pk|rk|sb|gsk|whsec|gh[pousr]|github_pat|glpat|xox[a-z]|xapp|tskey|hf|npm|pypi|dop_v1|shpat)[-_]|AKIA|ASIA|AIza|eyJ|ya29\.|SG\.)/;
const NAMED = /(?<!\p{L})(?:key|token|secret|code|pass(?:word|phrase|code)|fingerprint|schlüssel|passwort|kennwort|clave|contraseña|clé|mot de passe|jeton|chave|senha|chiave)s?["'`*]*(\s*[:=]|\s+(?:is|was|ist|lautet|war|es|est|é|è))?[\s"'`*]*$/iu;
/** How mixed the letters and digits are: a word or a name has long runs of one kind, a key has none. */
const mixed = (text) => text.replace(/[a-z]+/g, 'a').replace(/[A-Z]+/g, 'A').replace(/\d+/g, '1').length / text.length;
const random = (text) => !/^(?:[0-9a-f]+|[0-9A-F]+|\d+|\d{8}T\d+Z?)$/.test(text) && mixed(text) >= (/[a-z]/.test(text) ? (/\d/.test(text) ? 0.32 : 0.45) : 0.22);
/** Tried where a word begins. A pattern of its own, so that a long one is looked at once and not again at each of its signs. */
export const SECRET = '(?<![\\w+/.~-])(?:SHA256:)?[A-Za-z0-9](?:[\\w+/.~-]{4,}[A-Za-z0-9_-])={0,2}(?![\\p{L}\\p{N}])';
/** @returns {{ kind: 'key' | 'code', by: string | undefined } | null} code: it looks like a key, but it may be a serial number. by: "is" or "=" when it stands behind "the password is", '' directly behind "the key" */
export function secretOf(text, before) {
  const named = NAMED.exec(before), runs = text.replace('SHA256:', '').split(/[^A-Za-z0-9]+/), by = named ? (named[1] ?? '').trim() : undefined;
  if (MADE.test(text) && runs.some((run) => run.length >= 12 && (/\d/.test(run) || mixed(run) > 0.3))) return { kind: 'key', by };
  if (runs.some((run) => run.length >= 16 && random(run)) || (/^[A-Za-z0-9+/]{32,}={0,2}$/.test(text) && random(text.replace(/[+/=]/g, '')))) return { kind: 'code', by };
  return by && !/(?<!pass)code/i.test(named[0]) && /\d/.test(text) && /[A-Za-z]/.test(text) && !/^id_|\.[a-z]{2,8}$/.test(text) ? { kind: 'key', by } : null; // "The password is hunter2."
}
// ---- A code that somebody has to type in: each sign by itself, in groups as a person would say it. "Exit code 137" is not one ----
export const TYPED = '(?:\\d{4,8}|(?=[A-Z-]*\\d|[A-Z]+-)[A-Z\\d]{3,8}(?:[ -][A-Z\\d]{3,8}){0,3})(?![\\p{L}\\p{N}]|[.,:-]\\d)';
const ASKED = /(?<!\b(?:exit|error|status|return|response|http|zip|postal|area|country)[- ])(?<!\p{L})(?:codes?|pins?|passcodes?|otp|c[óo]digos?|codice|codici)(?:\s+(?:is|are|was|ist|lautet|sind|es|son|est|sont|é|è|sono))?\s*:?\s*(?:\d[\d -]*(?:,|\p{L}{1,3})\s*)*$/iu;
/** @returns {string[] | null} its groups: "402 118" and "402118" are ["402", "118"] */
export function typed(text, before, after) {
  if (!ASKED.test(before) || /^\s+(?:lines?|\p{Ll}{3,}s)\b(?<!\b(?:works|expires|runs))/u.test(after)) return null; // "The code is 4000 lines long."
  const groups = text.split(/[ -]/); if (groups.length > 1) return groups;
  return text.length === 6 ? [text.slice(0, 3), text.slice(3)] : text.length === 8 ? [text.slice(0, 4), text.slice(4)] : [text];
}
const none = { units: null, of: '', to: ' ', arrow: ',', about: '', less: '', more: '', most: '', least: '', minus: '-', and: ' ', dot: '.', port: '', version: '', command: '', link: '', seen: '', okay: '', failed: '', warning: '', short: {} };
const made = {};
export const known = ['en', ...Object.keys(words)];

export function tables(lang) {
  if (made[lang]) return made[lang];
  const w = words[lang] ?? none, comma = Boolean(words[lang]), rule = (pattern, say, flags = '') => [new RegExp(pattern, `uy${flags}`), say], END = '(?![\\p{L}\\p{N}_])';
  const units = w.units ? Object.fromEntries(w.units.split('|').map((name, i) => [kinds[i], name])) : {}, N = '\\d{1,3}(?:[.,\u202f ]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?';
  if (w.units) Object.assign(units, { kB: units.KB, KiB: units.KB, MiB: units.MB, GiB: units.GB, TiB: units.TB, Mbps: units['Mbit/s'], Gbps: units['Gbit/s'], ...(lang === 'fr' && { Ko: units.KB, Mo: units.MB, Go: units.GB, To: units.TB, 'Mo/s': units['MB/s'], 'Go/s': units['GB/s'] }) });
  const UNIT = Object.keys(units).sort((a, b) => b.length - a.length).join('|') || '(?!)', number = (text) => (comma && /^\d+\.\d{1,2}$/.test(text) ? text.replace('.', ',') : text);
  const dots = (text) => text.split('.').join(` ${w.dot} `), last = (text) => text.split(/[/\\]+/).filter(Boolean).at(-1) ?? '';
  const name = (text) => text.replace(/[-_]+/g, ' ').replace(/^nginx$/i, 'engine X').replace(/^postgresql$/i, 'Postgres');
  const rules = [
    rule('`+([^`]*)`+', ([, inner], { before }) => { const text = inner.trim(); return !/\s/.test(text) && secretOf(text, before) ? w.seen : /^[\w.@:-]+( [\w.@:-]+){0,2}$/.test(text) && !/(^| )-/.test(text) ? name(text) : /^(~|\.{0,2}|[A-Za-z]:)?[/\\][\w./\\@-]+$/.test(text) ? name(last(text)) : / /.test(text) ? w.command : w.seen; }),
    rule('(?:https?://|www\\.|[a-z][a-z0-9+.-]{1,20}://[^\\s:@/]*:[^\\s@/]+@)[^\\s<>"\'`]*[^\\s<>"\'`.,;:!?)\\]}*_]', () => w.link, 'i'),
    rule(SECRET, ([all], { before }) => (secretOf(all, before) ? w.seen : null)),
    rule(TYPED, ([all], { before, after }) => typed(all, before, after)?.map((group) => [...group].join(' ')).join(', ') ?? null),
    rule(`((?:\\d{1,3}\\.){3}\\d{1,3})(?::(\\d+))?${END}`, ([, ip, port]) => dots(ip) + (port ? `, ${w.port} ${port}` : '')),
    ...(w.months ? [
      rule(`((?:19|20)\\d\\d)-(\\d\\d)-(\\d\\d)${END}`, ([, y, m, d], { now }) => (m > 12 || m < 1 ? null : `${w.day(String(Number(d)), w.months.split('|')[m - 1])}${Number(y) === now ? '' : ` ${y}`}`)),
      rule(`(\\d{1,2})\\.(\\d{1,2})\\.((?:19|20)\\d\\d)${END}`, ([, d, m, y], { now }) => (m > 12 || m < 1 ? null : `${w.day(String(Number(d)), w.months.split('|')[m - 1])}${Number(y) === now ? '' : ` ${y}`}`)),
      rule(`([01]?\\d|2[0-3])(?::|(?<=\\d)h(?=\\d))([0-5]\\d)(?::\\d\\d)?${END}(\\s*Uhr\\b)?`, ([, h, m]) => w.clock(String(Number(h)), Number(m) ? String(Number(m)) : '')),
    ] : []),
    rule(`v(\\d+(?:\\.\\d+)+)${END}`, ([, all]) => `${w.version} ${dots(all)}`.trim()), rule(`\\d+\\.\\d+\\.\\d+(?:\\.\\d+)*${END}`, ([all]) => (/^\d{1,3}(\.\d{3})+$/.test(all) ? null : dots(all))),
    rule(`(${N})\\s?(${UNIT})?\\s?/\\s?(${N})\\s?(${UNIT})${END}`, ([, a, , b, unit]) => `${number(a)} ${w.of} ${number(b)} ${units[unit]}`), rule(`(\\d+)\\s?/\\s?(\\d+)${END}(?!/)`, ([, a, b]) => (w.of && Number(a) <= Number(b) ? `${a} ${w.of} ${b}` : null)),
    rule(`(${N})\\s?[-–]\\s?(${N})(?=\\s?(?:${UNIT})${END})`, ([, a, b]) => `${number(a)} ${w.to} ${number(b)}`), rule(`(${N})\\s?(${UNIT})${END}`, ([, value, unit]) => `${number(value)} ${units[unit]}`),
    ...(w.money ? [rule(`([€$£])\\s?(${N})`, ([, sign, value]) => `${number(value)} ${w.money['€$£'.indexOf(sign)]}`), rule(`(${N})\\s?([€$£])`, ([, value, sign]) => `${number(value)} ${w.money['€$£'.indexOf(sign)]}`)] : []),
    rule(`(${N})(?![\\p{L}_])`, ([all]) => number(all)),
    rule('(?:~|\\.{1,2}|[A-Za-z]:)?(?:[/\\\\][\\w.@+-]*[\\w@+-])+[/\\\\]?', ([all]) => name(last(all))), rule('(?:[\\w@+-]+/)+[\\w.-]+\\.\\w{1,5}', ([all]) => name(last(all))),
    ...Object.entries(w.short).map(([key, value]) => rule(key.replace(/[.]/g, '\\.'), () => value)),
    rule(`(?:nginx|PostgreSQL)${END}`, ([all]) => name(all), 'i'), rule(`[a-z0-9]+(?:_[a-z0-9]+)+${END}`, ([all]) => name(all), 'i'), rule(`[\\p{L}\\p{M}][\\p{L}\\p{M}\\p{N}]*${END}`, ([all]) => all),
  ];
  const mark = { '✅': w.okay, '✔': w.okay, '🟢': w.okay, '❌': w.failed, '✖': w.failed, '🔴': w.failed, '⚠': w.warning, '🟡': w.warning };
  const signs = [
    rule('[✅✔🟢❌✖🔴⚠🟡]\\uFE0F?\\s*', ([all]) => (mark[[...all][0]] ? `${mark[[...all][0]]}: ` : '')),
    rule('\\s*(?:->|=>|[→⇒➜])\\s*', (_, { before, after }) => (w.arrow !== ',' && /[\d)%]\s*$/.test(before) && /^\s*[v~\d$€£]/.test(after) ? ` ${w.arrow} ` : ', ')),
    ...[['[~≈]', w.about], ['(?:<=|≤)', w.most], ['(?:>=|≥)', w.least], ['<', w.less], ['>', w.more]].map(([sign, word]) => rule(`${sign}\\s*(?=[\\d$€£])`, () => `${word} `)),
    rule('[-−–](?=\\d)', (_, { before }) => (!before || /[\s(]$/.test(before) ? `${w.minus}${w.minus === '-' ? '' : ' '}` : ' ')), rule('\\s*&\\s*', () => ` ${w.and} `),
    rule('\\s+[—–-]+\\s+|\\s*—\\s*', () => ', '), rule('\\s*…|\\.{3}', () => '.'), rule('\\s*[([{]\\s*', (_, { before }) => (before.trim() && !/[,.:;]\s*$/.test(before) ? ', ' : ' ')), rule('[)\\]}](?=\\s*[.,;:!?]|\\s*$)', () => ''), rule('[)\\]}]', () => ','), rule('[„“”«»"`*_|~^\\\\<>]', () => ''),
  ];
  return (made[lang] = { rules: [...others, ...rules, ...signs] });
}

// ---- Which language is this sentence? Only as good as is needed to choose a voice ----
const SCRIPTS = [['ja', /[\u3040-\u30ff]/], ['ko', /[\uac00-\ud7af]/], ['zh', /[\u4e00-\u9fff]/], ['ar', /[\u0600-\u06ff]/], ['he', /[\u0590-\u05ff]/], ['hi', /[\u0900-\u097f]/], ['th', /[\u0e00-\u0e7f]/], ['el', /[\u0370-\u03ff]/], ['uk', /[іїєґ]/i], ['ru', /[\u0400-\u04ff]/]];
const COMMON = {
  en: 'the is are of and to in it on was has have your you not with for that this were at no by from be can',
  de: 'der die das ist und nicht ein eine es auf ich du dein deine mit für von sind wurde hat haben zu im den dem läuft kein keine wird habe ist am um aus bei liegt sie wir noch wurden alles sind',
  es: 'el la los las es y no de que en un una está están tu por con para se ha han del al sin hay',
  fr: 'le la les est et ne pas de des du un une que dans votre vous sur pour avec il elle a sont en ce cette',
  pt: 'o a os as é e não de que em um uma está estão seu sua por com para foi do da no na sem há',
  it: 'il lo la gli è e non di che in un una sta sono tuo tua per con ha hanno del della al nel senza più tutto questa questo scade',
  nl: 'de het een is en niet van op in je jouw met voor zijn was heeft hebben dat dit er geen wordt te',
};
const LETTERS = { de: /[äöß]/i, es: /[ñ¿¡]/i, fr: /[èêœ]/i, pt: /[ãõ]/i }; // Found in hardly any of the others.
const sets = Object.entries(COMMON).map(([lang, all]) => [lang, new Set(all.split(' '))]);
/** @param {string} text @param {string} [usual] the language of the phone, which wins when the words do not say */
export function langOf(text, usual = 'en') {
  const script = SCRIPTS.find(([, test]) => test.test(text));
  if (script) return script[0];
  const all = text.toLowerCase().match(/\p{L}+/gu) ?? [], home = usual.slice(0, 2).toLowerCase();
  const seen = sets.map(([lang, set]) => [lang, all.filter((word) => set.has(word)).length + (LETTERS[lang]?.test(text) ? 1 : 0) + (lang === home ? 0.6 : 0)]).sort((a, b) => b[1] - a[1]);
  return seen[0][1] > 1 ? seen[0][0] : home;
}
