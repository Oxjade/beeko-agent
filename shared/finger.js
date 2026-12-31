// Which messages of a phone need the finger, face or PIN of the person again, each time. One list for the server, which refuses them from a closed phone, and for the app, which asks first.
// What gives Beeko more, sends things to another place or shuts another phone out stands here. What only takes something away works at once, so that nothing stops a person who wants to.
const CHANGES = ['kind', 'tested', 'address', 'user', 'password', 'imap', 'smtp', 'app', 'back'];

/** @param {any} message @param {{ on?: boolean, order?: object }} [job]   for setJob: the schedule that is meant, as the phone sees it @returns {boolean} */
export function needsFinger(message, job) {
  switch (message?.type) {
    case 'setConnection': return !message.remove && (!message.id || Boolean(message.accept || message.on) || ['draft', 'send'].includes(message.may) || CHANGES.some((name) => message[name] !== undefined));
    case 'setLine': case 'addMachine': case 'setMachine': case 'removePhone': case 'setModel': return true;
    case 'setHome': return !message.remove;
    case 'setSearch': return Boolean(message.address);
    case 'setVoice': return Boolean(message.key); // From then on the words that Beeko says go to the account of this key.
    case 'setBrowser': return Boolean(message.install);
    case 'setJob': return Boolean(job?.order) && !message.remove && (message.on === true || (Boolean(message.runNow) && !job.on));
    case 'setOrders': return message.on === true;
    case 'setItself': return Boolean(message.every || message.brief || message.sources?.length);
    default: return false;
  }
}
