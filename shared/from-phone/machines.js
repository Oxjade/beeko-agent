// The person's other machines.
import { flag, isId, whole, words } from '../checks.js';

export const messages = {
  getMachines: {},
  addMachine: { 'id?': isId, 'ssh?': words(300), 'fingerprint?': words(100) },   // without ssh: gives the command that joins a machine. fingerprint: the person has compared it
  setMachine: { id: isId, 'name?': words(40), 'use?': flag, 'speed?': flag, 'remove?': flag },   // speed: it may measure the speed of its line, which costs volume
  screenStop: {}, screenWatch: { on: flag }, screenSeen: { n: whole },   // watch: this phone shows the window while Beeko uses it. seen: this picture is on the screen, so the next one may come
};
