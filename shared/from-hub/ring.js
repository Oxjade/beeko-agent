// How Beeko reaches a phone that is closed.
export const messages = ({ of, yes }) => ({
  ring: { phone: of('none', 'here', 'other'), 'words?': yes }, // which phone rings: none, this one, or only another one. words: this one also says what it is about
});
export const settings = ({ like, text }) => ({ 'push?': like({ key: text }) });
