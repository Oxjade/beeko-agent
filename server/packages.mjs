// Copies the npm packages that the server part needs, and everything that those need, into another folder. Run by install.sh and by the Dockerfile.
//   node server/packages.mjs <folder with package-lock.json> <new folder>
// The lock file knows them all. A list by hand would be forgotten with the next package.
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @param {Record<string, any>} packages   "packages" of package-lock.json @returns {string[]} folders such as "node_modules/ws" */
export function needed(packages) {
  const found = new Set(), missing = [];
  const add = (name, from, optional) => {
    // Looks where Node.js looks: first in the folder of the one that asks, then further up.
    let place = from;
    while (!packages[join(place, 'node_modules', name)] && place) place = place.includes('node_modules/') ? place.slice(0, place.lastIndexOf('node_modules/')).replace(/\/$/, '') : '';
    const path = join(place, 'node_modules', name), one = packages[path];
    if (!one) { if (!optional) missing.push(name); return; }
    if (found.has(path)) return;
    found.add(path);
    for (const other of Object.keys(one.dependencies ?? {})) add(other, path, false);
    for (const other of Object.keys(one.optionalDependencies ?? {})) add(other, path, true);
  };
  for (const name of Object.keys(packages.hub.dependencies)) add(name, 'hub', false);
  if (missing.length) throw new Error(`package-lock.json does not know ${missing.join(', ')}. Run npm install once.`);
  return [...found].sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, to] = process.argv.slice(2);
  try {
    const { packages } = JSON.parse(readFileSync(join(from, 'package-lock.json'), 'utf8')), all = needed(packages);
    // A package that is optional may be left out by npm on this kind of machine.
    const gone = all.filter((path) => !existsSync(join(from, path, 'package.json')) && !packages[path].optional);
    if (gone.length) throw new Error(`${gone.join(', ')} is missing. First run this without sudo, in ${from}: npm ci`);
    if (to) for (const path of all) if (existsSync(join(from, path))) cpSync(join(from, path), join(to, path), { recursive: true, dereference: true });
  } catch (error) { console.error(error.message); process.exit(1); }
}
