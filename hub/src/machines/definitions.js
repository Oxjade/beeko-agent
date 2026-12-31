// What the model sees of services in the home. The word machine is added to tools by lent.js.
import { text, tool } from '../tools/define.js';

export const definitions = [
  tool('service', 'Ask a connected service in the home, such as Proxmox. Read its skill first. GET is free, everything else asks the person.', {
    service: text('Which one.'),
    method: text('Default: GET.', { enum: ['GET', 'POST', 'PUT', 'DELETE'] }),
    path: text('The path, as the skill says.'),
    body: text('JSON.'),
    why: text('What this does, in plain words for the person.'),
  }, ['service', 'path']),
];
