// The person's other machines, the services on them, and the line at home.
import { sources as away } from './away.js';
import { definitions } from './definitions.js';
import { lend } from './lent.js';
import { Line, sources, withPast } from './line.js';
import { Machines } from './machines.js';
import { namesOf, service, Services, spokenOf } from './service.js';

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'machines', ready: () => true,
  parts: { services: Services, line: Line, machines: Machines }, definitions, bodies: [service], wrap: (tool, parts) => lend(withPast(tool, parts) ?? tool, parts), sources: (parts) => [...sources(parts), ...away(parts)],
  drawers: [{ name: 'lab', says: (parts) => `services in the home: ${namesOf(parts).join(', ') || 'none yet'}`, tools: ['service'], when: (parts) => [...namesOf(parts), ...spokenOf(parts), ...namesOf(parts).flatMap((name) => name.split(/[^\p{L}\p{N}]+/u)).filter((word) => word.length > 3)] }],
  secrets: ({ services, machines }) => [...services.secrets(), ...machines.secrets()],
  lines: { '/machine': ({ machines }, socket, door) => machines.enter(socket, door) },
  actions: {
    getMachines: ({ machines }, phone) => machines.asked(phone),
    addMachine: ({ machines }, phone, message) => machines.add(phone, message),
    setMachine: ({ machines }, phone, message) => machines.set(phone, message),
  },
  errors: { addMachine: 'settingsError machine', setMachine: 'settingsError machine' },
  sent: ({ machines }, message, from) => { if (message.type === 'told' && from) machines.changed(from); }, // It may have a new key now.
  left: ({ machines }, phone, removed) => { if (removed) { machines.forgetWords(removed.id); machines.changed(); } },
};
