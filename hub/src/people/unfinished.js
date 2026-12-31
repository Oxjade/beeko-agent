// Is it over? What the words say about it, for the short pause after them. The rule of app/src/turns.js for English, with what people say on the phone.
const OPEN_END = /(^|\s)(and|or|but|the|an?|to|of|for|from|with|in|on|at|my|your|our|his|her|their|because|if|is|are|so|that would be|let me|um+|uh+|erm?)$/i;
const ONLY_A_VERB = /^(please )?(check|show|tell me|look|find|read|write|what|why|when|how|how much|how many|who|where|which)$/i;
const ANSWER = /^(yes|yeah|yep|yes please|no|nope|no thanks|okay|ok|sure|correct|exactly|perfect|goodbye|bye|bye bye|stop|no,? stop|wait|cancel|never ?mind|go on|go ahead|not now)$/i;
const bare = (words) => words.trim().replace(/[.,;:…?!]+$/, '');
export const unfinished = (words) => OPEN_END.test(bare(words)) || ONLY_A_VERB.test(bare(words));
export const answers = (words) => ANSWER.test(bare(words));
