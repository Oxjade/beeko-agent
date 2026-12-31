// Helpers that work at the same time, and the skills of the person.
import { isId, words } from '../checks.js';

export const messages = {
  stopHelper: { id: isId },                                    // the id of its step. The others go on
  getSkill: { name: words(40) }, forgetSkill: { name: words(40) },
};
