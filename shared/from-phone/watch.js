// The first screen: how everything is right now, and the websites it watches.
import { isId, words } from '../checks.js';

export const messages = {
  getNow: {},                                                  // answered with now
  addSite: { address: words(500) }, removeSite: { id: isId },  // answered with now, or with settingsError about site
  fixNow: { id: words(200) },                                  // id: of a problem in now. A card asks first. Answered with fixed
  whatIsBig: { id: words(200) },                               // id: of a disk in now. It only looks. Answered with big
};
