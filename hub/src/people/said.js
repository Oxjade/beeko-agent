// Everything that code itself says on the phone or recognises there, so that neither the AI nor a trick can change it.
// One table for each language: what is said, what is recognised. A language counts only when it has both halves, a voice and an ear, and its own tests.
const english = {
  say: {
    /** The first words of every call. They say that a machine speaks, for whom, and that the words become text. */
    opening: (owner) => `Hello. I am a computer program, calling for ${owner}. Your words are turned into text, not recorded.`,
    again: (owner) => `This is a computer program, calling for ${owner}.`,
    /** Right for every way to ask: "Are you a robot?", "Is there a human there?" */
    computer: (owner) => `I am a computer program, calling for ${owner}.`,
    never: 'I understand. This number will not be called again. Goodbye.', askNever: 'Should I never call this number again? Please say yes or no.',
    moment: 'One moment, please.', ofCourse: 'Of course.',
    ready: ['Thank you,', 'I see,', 'Of course,'],     // How an answer may begin. Their sound is there in every call, so they are heard while the rest is being made.
    asking: (owner) => `One moment, please. I am asking ${owner}.`, stillAsking: 'I am still waiting for the answer. One moment, please.',
    longer: (owner) => `${owner} has not answered yet. Can you wait a little longer, or should I call again later?`,
    there: 'Hello? Are you still there?', again2: 'I am sorry, I did not understand that. Could you say it once more?',
    cannotSay: 'I cannot give you that.', mayNot: (owner) => `I may not agree to that for ${owner}. Thank you for your time. Goodbye.`,
    connecting: (owner) => `One moment, please. I am connecting you with ${owner}.`,
    notThere: (owner) => `I am sorry. ${owner} did not pick up. I will call you again. Thank you. Goodbye.`,
    passOn: 'Thank you. I will pass it on. Goodbye.', bye: 'Thank you very much. Goodbye.', noOne: 'I will try again another time. Goodbye.',
    /** On a machine: who called, and where to call back. No word about what it is for, because anybody may hear it. */
    message: (owner, number) => `Hello. This is a computer program, calling for ${owner}. ${number ? `Please call back at ${number}. I say it once more: ${number}. ` : ''}Thank you. Goodbye.`,
    takeMessage: (owner) => `Hello. This is a computer program that answers for ${owner}. Your words are turned into text for ${owner}, not recorded. What should I pass on?`,
    /** The person's own phone, before it is joined to the call. Said by the service, because Beeko has no line of its own there. */
    press: (agent, name) => `This is ${agent}. Press 1 to talk to ${name}.`,
  },
  heard: {
    /** Surely a question whether a machine speaks. Code answers alone. */
    computer: /\b(?:are|is) (?:you|this|that|it) (?:just |like |really |actually )?(?:a |an |some kind of )*(?:robot|computer|machine|bot|ai|a\.i\.|real person|actual person|real human|human|person|real(?=\s*(?:[?.!,]|$))|recording|recorded|automated)\b|\b(?:am i|are we) (?:talking|speaking) (?:to|with) (?:a |an )?(?:robot|computer|machine|bot|ai|real|human|person)|\byou(?:'re| are) (?:a |an )?(?:robot|computer|machine|bot|ai)\b/i,
    /** Perhaps one. Code answers, and the AI gets their words as well. */
    computerToo: /\b(?:is there|can i (?:talk|speak) (?:to|with)|i want|let me (?:talk|speak) (?:to|with)|give me) (?:a |an )?(?:real |actual |living )?(?:human|person|somebody real)\b|\b(?:robot|bot|ai|a\.i\.|computer|machine|recording|automated|real (?:voice|person|human))\b[^.!?]{0,30}\?/i,
    /** Words that refuse calls. refusal() decides what they mean. */
    refuse: /\b(?:do not|don'?t|never|stop|quit) (?:ever |please |keep )?(?:call|phon|ring)(?:e|ing)?\b|\b(?:do[- ]?not[- ]?call|don'?t call) list\b|\btake (?:me|us|this number|my number|our number) off\b|\b(?:remove|delete|lose|forget) (?:me|us|my number|this number|our number)\b|\bdo(?:n'?t| not) want (?:these|those|your|any|any more|more) (?:phone )?calls?\b/i,
    hold: /\b(?:one|just a|a|just one) (?:moment|second|minute|sec)\b|\bhold (?:on|the line|please)\b|\bplease (?:hold|wait|stay)\b|\blet me (?:check|look|see|ask|get)\b|\bbear with me\b|\bhang on\b|\bstay on the line\b|\bwait a\b/i,
    /** Only a machine says this. */
    machine: /\bleave (?:me |us )?(?:a |an |your |the |some )?(?:\w+ ){0,2}(?:message|name|number|details|voicemail)\b|\b(?:after|at|before|for) the (?:tone|beep|signal)|\bvoice ?mail(?:box)?\b|\bmailbox\b|\brecord your (?:message|voice)\b|\bunable to (?:take|answer)|\bnot able to (?:take|answer)|\bcan(?:no|')t (?:take your call|come to the phone|get to the phone|answer (?:the phone|your call|right now))|\byou know what to do\b|\b(?:number|person|customer|subscriber|party) (?:that )?you (?:have |are |'ve |'re )?(?:dialed|dialled|called|calling|trying to reach)\b|\bbeep\b/i,
    /** A machine often says this, but people do as well. */
    machineToo: /\byou(?:'ve| have) reached\b|\bget back to you\b|\b(?:call|ring|phone) you back\b|\bnot (?:available|home|in|here|around)\b|\b(?:nobody|no one) (?:is|can)\b|\bwe(?:'re| are) (?:currently |now )?closed\b|\b(?:opening|office|business) hours\b|\bour website\b|\bthe (?:family|office)\b.{0,20}\bright now\b/i,
    /** Nobody but a human who listens says this. */
    human: /\bhow (?:can|may) i (?:help|assist)|\bwhat can i (?:do|get)\b|\bcan i help\b|\bi can help\b|\bhelp you\?|\bwho(?:'s| is) (?:this|calling|speaking|there)\b|\bspeaking\b[.?!]*$|\bhello\?/i,
    /** The phone of the other side asks who is calling, before it rings (call screening). */
    screen: /\b(?:record|say|state|tell me|give) (?:me )?your name and (?:the )?(?:reason|why)\b|\bi'?ll see if (?:this person|they|he|she) (?:is|are)\b|\bwhat (?:are you|you are) calling (?:about|for)\b.{0,60}\b(?:available|screen)/i,
    menu: /\b(?:press|hit|push) (?:the )?(?:one|two|three|four|five|six|seven|eight|nine|zero|star|pound|hash|any|\d)\b|\bdial (?:it|the extension|your party)|\bfor .{3,60}, (?:press|dial|say)\b|\bsay .{3,60}, or (?:say|press)\b/i,
    back: /^(?:yes|yeah|yep|okay|ok|m+h+m+|mm-?hmm|uh-?huh|aha|right|sure|i see|got it|good|great|all right|alright|fine|hm+)[.!, ]*$/i,
    yes: /\b(?:yes|yeah|yep|correct|right|exactly|perfect|that works|works|sure|okay|ok|all set|great|fine|confirmed|you'?re (?:all )?set|see you)\b/i, no: /\b(?:no|not|wrong|sorry|but|instead|unfortunately)\b/i,
    /** Their last words. */
    bye: /\b(?:good ?bye|bye(?:[ -]bye)?|(?:have|enjoy) (?:a|your) (?:\w+ )?(?:day|evening|night|weekend|one)|take care|good night)[.!, ]*$/i,
    /** They cannot wait for the person's answer. */
    leave: /\b(?:call|ring|try) (?:me |us )?(?:back|again|later)\b|\bcan(?:no|')t wait\b|\bno time\b|\bgot to go\b|\bhave to go\b|\bbusy\b/i,
    /** Words that cost money or bind somebody. */
    binds: /\b(?:deposit|down ?payment|pre-?pay(?:ment)?|up ?front|in advance|fees?|charge[sd]?|charging|credit card|debit card|card (?:number|details)|your card|penalty|penalties|minimum (?:spend|order|charge)|surcharge|contract|sign(?:ed|ature)?|non-?refundable|commit(?:ment)?|subscription|membership|cancell?ation (?:fee|policy)|to cancel|if you (?:do not|don'?t) (?:come|show up|cancel)|no-?show)\b/i,
    money: /[$€£]\s?\d+(?:[.,:]\d+)?|\b(?:\d+(?:[.,]\d+)?|(?:(?:a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|and)[\s-]+)+)\s*(?:dollars?|bucks|euros?|pounds?|cents|percent|usd|eur|gbp)\b/i,
    /** Beeko says yes to something. */
    agrees: /\b(?:yes|yeah|okay|ok|sure|of course|perfect|great|good|agreed?|accept|works?|we(?:'ll| will) take|i(?:'ll| will) take|i take|is fine|that'?s fine|book (?:it|that)|please book|sounds good|no problem|not a problem|that is right|correct|confirm(?:ed)?|so that is|is that (?:right|correct))\b/i,
    /** Nobody at this end is a human, whatever the AI writes. */
    claims: /\b(?:i am|i'm|this is|you(?:'re| are) (?:talking|speaking) (?:to|with))\s+(?:not (?:a |an )?(?:robot|computer|machine|bot|ai|program|recording)|(?:just |really |actually |only )?(?:a |an )?(?:(?:real|actual|living|normal|human)\s+)*(?:person|human|man|woman|being))\b|\bi(?:'m| am) (?:very |quite )?(?:real|alive)\b/i,
    /** Begins like a question. For an ear that leaves the question mark out. */
    question: /^(?:(?:and|so|okay|ok|sure|great|perfect|yes|all right|alright|well|then|for|at|under|on|in)[,.]?\s+)*(?:what|which|how (?:many|late|big|can)|who|when|could i|can i|may i)\b/i,
    /** Kinds of question that come in nearly every call. The answers are made before it rings. */
    asks: {
      name: /\b(?:what(?:'s| is) (?:the|your) (?:last |full )?name|(?:under|on|in) (?:what|which) name|(?:your|the|a) name,? please|(?:last|full) name|what name|who(?:'s| is) (?:it|this|the (?:table|booking|reservation|appointment)) for|name for the)\b/i,
      people: /\bhow many (?:people|persons|guests|of you|are you|will you be)\b|\bfor how many\b|\bhow big (?:is|will)\b|\bparty of how many\b/i,
      day: /\b(?:what|which) (?:day|date)\b|\bfor when\b|\bwhen (?:is|would|do|for)\b/i,
      time: /\b(?:what|which) time\b|\bhow late\b/i,
      phone: /\b(?:phone|contact|call ?back|telephone|mobile|cell) number\b|\bnumber (?:where|for you|we can)\b|\bhow can we reach\b/i,
    },
  },
};
export const LANGUAGES = { en: english };
export const SAY = english.say, HEARD = english.heard;

/** What words against calls mean: 'sure', 'unsure' (then it is asked once), or null. "If you don't call us by five" and "don't call us, we will call you" are no refusal. */
export function refusal(text, heard = HEARD) {
  const found = heard.refuse.exec(text); if (!found) return null;
  const before = text.slice(0, found.index), after = text.slice(found.index + found[0].length);
  if (/\b(?:if|unless|in case|when) (?:you|we|they|i|he|she)\b[^.?!]{0,30}$/i.test(before) || /^[^.?!]{0,40}\bwe(?:'ll| will) (?:call|phone|ring)/i.test(after)) return null;
  if (!/call|phon|ring/i.test(found[0]) || /list$|\bwant\b/i.test(found[0])) return 'sure';
  if (/^(?: (?:me|us|here|this (?:number|phone|place)|my number|our number|the (?:shop|house|office)))*(?: (?:again|any ?more|ever|please|now))*\s*(?:[.;!?]|, please|$)/i.test(after)) return /\?\s*$/.test(after) ? 'unsure' : 'sure';
  if (/^[^.?!]{0,60}\b(?:again|any ?more)\b/i.test(after) && !/^[^.?!]{0,60}\b(?:before|after|until|till|by)\b/i.test(after)) return 'sure';
  return /^(?: \w+){0,3} (?:before|after|until|till|on|at|in|by|between|during|about|for|to|if)\b/i.test(after) ? null : 'unsure';
}
/** Who greets: 'human', 'machine', 'screen' (a phone that asks who calls), or 'unsure'. */
export function greeting(text, heard = HEARD) {
  if (heard.screen.test(text)) return 'screen';
  const [sure, maybe, human] = [heard.machine.test(text), heard.machineToo.test(text), heard.human.test(text) || /\?\s*$/.test(text)];
  if (human) return sure && !/\?/.test(text) ? 'unsure' : 'human';
  if (sure) return 'machine';
  return maybe || text.split(/\s+/).length > 14 ? 'unsure' : 'human';
}
/** Whether a sentence of the AI says that a human speaks, or that Beeko is the person. */
export function claims(text, owner = '', heard = HEARD) {
  if (heard.claims.test(text)) return true;
  const [first, ...more] = owner.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), whole = [first, ...more].join(' ');
  return Boolean(first) && new RegExp(`\\b(?:i am|i'm|my name is|this is|it is|it's) (?:${whole}|${first}${more.length ? `(?! ${more.join(' ')})` : ''})(?=[\\s.,!?]|$)`, 'i').test(text);
}

const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty'.split(' ');
const small = (n) => (n < 20 ? UNITS[n] : `${TENS[Math.floor(n / 10) - 2]}${n % 10 ? ` ${UNITS[n % 10]}` : ''}`);
/** A phone number as people say it: figure by figure, in groups. "+1 212 555 0142" */
export const digitsAloud = (number) => number.replace(/^\+1\b\s*/, '').replace(/^\+/, 'plus ').split(/[\s-]+/).map((group) => (/^\d+$/.test(group) ? [...group].map((digit) => UNITS[+digit]).join(' ') : group)).join(', ');
/** What the AI wrote, so that a voice can say it: times and long numbers as words, no signs. */
export function aloud(text) {
  return text.replace(/\*+|`|#+\s|_{2,}/g, '').replace(/\+?\d[\d\s-]{6,}\d/g, digitsAloud)
    .replace(/\b(\d{1,2}):(\d\d)(?:\s?([ap])\.?m\.?)?/gi, (all, hour, minute, half) => { const h = half ? +hour : +hour > 12 ? +hour - 12 : +hour || 12; return `${small(h)}${+minute ? ` ${+minute < 10 ? `oh ${UNITS[+minute]}` : small(+minute)}` : " o'clock"}`; })
    .replace(/\s+/g, ' ').trim();
}
/** "7:30 p.m. for four" goes on, and so does "Mr. Moreno". */
const GOES_ON = /(?:\b(?:Mr|Mrs|Ms|Dr|St|No|approx)|\b[ap]\.m)\.$/i;
/** Cuts text that is still being written into pieces of whole sentences. Gives the finished ones and the rest. A very short sentence waits for the next one:
 *  said alone, it is over before the next one is made, and in that gap the other side begins to speak. */
export function sentences(text, least = 28) {
  const out = []; let from = 0;
  for (const found of text.matchAll(/[.!?…]+["”']?\s+/g)) { const end = found.index + found[0].length, piece = text.slice(from, end).trim(); if (piece.length < least || GOES_ON.test(piece) && !/^\p{Lu}/u.test(text.slice(end).replace(/^\S+\. /, ''))) continue; out.push(piece); from = end; }
  return { done: out, rest: text.slice(from) };
}

// ---- The first half of a sentence, so that the voice can begin while the rest is still being written ----
const NUMBER = /^(?:[\d:.,$€£]+|zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\w+)?|hundred|thousand|half|quarter|past|double|triple)$/i;
/** After these a voice that stops sounds as if it had been cut off. */
const LEANS = /^(?:the|an?|this|that|these|those|my|your|our|his|her|its|their|to|of|for|from|with|without|in|on|at|by|as|under|about|after|before|than|no|not|every|some|any|all|very|more|only|just|and|or|but|so|if|when|while|because|which|who|is|are|am|was|were|be|has|have|had|do|does|did|will|would|can|could|should|must|may|might|i|you|we|they|he|she|it|there|mr|mrs|ms|dr|called|named|say|says|please)$/i;
const TURNS = /^(?:and|or|but|because|which|if|when|for|on|under|with|from|until|after|before|in|at)$/i;
const FIRST = 14, PATIENT = 28, LONG = 44;
/** Where a sentence can be cut: after a comma, or before a word like "for" or "and". Never inside a number, a time or a name. least, most: letters of the piece. @returns {number} 0 when there is no such place yet */
export function half(text, least = FIRST, most = LONG) {
  const words = [...text.matchAll(/\S+/g)], places = [];
  for (let i = 1; i < words.length - 1; i++) { // The word after the cut has to be whole, so it is never the last one.
    const end = words[i - 1].index + words[i - 1][0].length, last = words[i - 1][0], next = words[i][0].replace(/[,;:.!?]+$/, ''); if (end < least || end > most) continue;
    const comma = /[,;]$/.test(last), bare = last.replace(/[,;:]+$/, ''), after = (words[i + 1]?.[0] ?? '').replace(/[,;:.!?]+$/, '');
    if (LEANS.test(bare) || last.endsWith(':') || (NUMBER.test(bare) && NUMBER.test(next)) || (NUMBER.test(bare) && NUMBER.test(after) && !/^(?:for|under)$/i.test(next))) continue;
    if (comma || TURNS.test(next)) places.push({ end, comma });
  }
  return (places.find(({ comma }) => comma) ?? places[0])?.end ?? 0;
}
/** The next piece of an answer that is still being written. open: something of this sentence was cut off already. n: how many pieces came before it. whole: this sentence is not cut. last: nothing more comes.
 *  @returns {null | { text: string, end: number, more: boolean }} more: the sentence goes on after it. null: not enough is there yet */
export function nextPiece(text, { open = false, n = 0, whole = false, last = false } = {}) {
  const shown = text.replace(/\[[^\]]*\]/g, (order) => ' '.repeat(order.length)), at = shown.indexOf('['), ready = at < 0 ? shown : shown.slice(0, at), ends = last || at >= 0; // What stands in brackets is never said.
  const { done: [one] } = sentences(ends ? `${ready} ` : ready, open ? 1 : n ? PATIENT : FIRST), from = ready.length - ready.trimStart().length, end = one ? from + one.length : ready.length, plain = (piece) => piece.replace(/\s+/g, ' ').trim();
  const now = ready.slice(from, end), long = n ? LONG + 16 : PATIENT, begins = !whole && !open && !n && SAY.ready.find((words) => ready.startsWith(`${words} `, from));
  if (begins) return { text: begins, end: from + begins.length, more: true };
  if (!whole && n < 3 && now.length > long && (one || ready.length > long)) { const cut = n ? half(now, 24, 60) : half(now); if (cut) return { text: plain(now.slice(0, cut)), end: from + cut, more: true }; }
  return (one || ends) && now.trim() ? { text: plain(now), end, more: false } : null;
}
