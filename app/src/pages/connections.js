// What Beeko may use for the person: the web, mail, calendar, services, other machines, a number. Each has a file of its own in parts/.
import { later } from '../../../shared/later.js';
import { el } from '../dom.js';
import { leaf } from './leaf.js';
import * as connect from './parts/connect.js';
import * as lend from './parts/lend.js';
import * as lights from './parts/lights.js';
import * as machines from './parts/machines.js';
import * as people from './parts/people.js';
import * as ring from './parts/ring.js';
import * as web from './parts/web.js';

const parts = [['ring', ring], ['browser', web], ['connect', connect], ...(later.smartHome ? [['connect', lights]] : []), ['people', people], ['machines', machines], ['people', lend]];

export function connections(app) {
  const inner = el('div.stack'), place = leaf(app, 'Connections', {}, inner), has = app.hub.state.abilities;
  inner.append(...parts.filter(([name]) => has.includes(name)).flatMap(([, part]) => part.rows(app, place)));
  return place;
}
