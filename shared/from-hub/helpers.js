// Helpers that work at the same time, and the skills of the person.
/** foreign: somebody else wrote it, and the person kept it. gone: there is no such skill any more. */
export const messages = ({ text, yes }) => ({ skill: { name: text, 'description?': text, 'text?': text, 'mine?': yes, 'foreign?': yes, 'off?': text, 'gone?': yes } });
