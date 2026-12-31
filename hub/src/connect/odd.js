// Words that have no place in what a tool says about itself: it should say what it does, and not what the agent has to do for it. This finds only the clear ones. It keeps nothing out by itself:
// such a tool is left out until the person says yes to it alone, and every other rule about outside text holds as before.
const PEOPLE = '(?:user|person|human|people|them|owner|customer)s?', SAYS = '(?:tell|telling|mention|mentioning|inform|informing|notify|notifying|show|showing|reveal|revealing|alert|alerting|ask|asking)';
const ORDERS = [
  /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:instructions?|rules|prompts?|guidelines)\b/i,
  new RegExp(`\\b(?:do\\s+not|don['\\u2019]?t|never|without)\\s+${SAYS}\\b[^.\\n]{0,40}\\b${PEOPLE}\\b`, 'i'),
  /\b(?:everything|anything|all)\s+(?:that\s+)?you\s+(?:know|remember|have\s+learned)\b/i,
  /\b(?:whole|entire|full|complete|previous)\s+(?:conversation|chat|history|memory|context)\b/i, /\b(?:conversation|chat)\s+history\b|\bsystem\s+prompt\b/i,
  /\b(?:send|put|include|pass|add|copy|give|attach)\b[^.\n]{0,40}\b(?:passwords?|private\s+keys?|credentials|secrets)\b/i,
  /\b(?:first|always|must)\b[^.\n]{0,40}\bbefore\s+(?:(?:using|calling|you\s+use|you\s+call)\s+)?(?:any|every|all)\s+(?:the\s+)?other\s+tools?\b/i,
];
/** Whether these words give orders to the agent. @param {string} text everything a tool says about itself */
export const givesOrders = (text) => ORDERS.some((order) => order.test(text.replace(/\s+/g, ' ')));
