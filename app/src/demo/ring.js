// The made-up server: how it reaches a phone that is closed. Nothing real rings, and no browser is asked for anything.
import { after } from '../../../look/motion.js';

const tell = (demo) => demo.tell({ type: 'ring', phone: demo.world.rings ? 'here' : 'none', ...(demo.world.rings && { words: demo.world.rings.words }) });

/** { [type]: (demo, message) => void }. demo.tell(message) sends to the phone, demo.world holds what it knows. */
export const hears = {
  pushOn(demo, { words = false, try: once }) {
    demo.world.rings = { words };
    tell(demo);
    if (once) after(1500, () => demo.tell({ type: 'settingsError', about: 'push', error: 'In the demo nothing rings. On your own server it does.' }));
  },
  pushOff(demo) { demo.world.rings = null; tell(demo); },
  looking(demo, { on }) { if (on) tell(demo); },
};
