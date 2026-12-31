// Switches on what comes later, for the tests of it. It has to be the first import of a file, or the whole run starts with it:
//   node --import ./hub/test/smart-home.js hub/test/browser.mjs homelab
import { later } from '../../shared/later.js';

later.smartHome = true;
