// What Beeko does by itself: the rounds, the morning brief and standing orders.
import { Brief } from './brief.js';
import { definitions } from './definitions.js';
import { Orders } from './orders.js';
import { Rounds } from './rounds.js';
import { sources } from './sources.js';
import { bodies, drawers } from './tools.js';

const has = new Set(bodies.map(({ name }) => name));
/** Every phone shows the same page. A reason why not goes back to the one that asked. */
const told = (parts, why) => { if (!why) parts.sendAll(parts.rounds.view()); return why; };

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'itself', ready: () => true,
  parts: { rounds: Rounds, brief: Brief, orders: Orders },
  definitions: definitions.filter(({ name }) => has.has(name)), bodies, drawers,
  sources,
  actions: {
    getItself: (parts, phone) => parts.send(phone, parts.rounds.view()),
    setItself: (parts, phone, wanted) => told(parts, parts.rounds.change(wanted)),
    mute: (parts, phone, wanted) => told(parts, parts.rounds.mute(wanted)),
    /** One tap stops them all, from any phone and without a finger. Starting them again needs it, like each of them. */
    setOrders({ schedule, told: tell }, phone, { on, ids }) {
      if (on) return schedule.startOrders(ids ?? []);
      const { ids: paused, problem } = schedule.pauseOrders(ids);
      if (paused.length) tell(ids ? `paused ${paused.length === 1 ? 'a standing order' : `${paused.length} standing orders`}` : 'paused all standing orders', phone);
      return problem;
    },
    async briefNow({ brief }) { await brief.show({ asked: true }); },
  },
  errors: { setOrders: 'refused job', setItself: 'settingsError itself', mute: 'settingsError itself', briefNow: 'settingsError itself' },
};
