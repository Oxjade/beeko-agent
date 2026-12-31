// Nothing is imported that nobody uses.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);

test('no file imports a name that it does not use', () => {
  const left = [];
  for (const folder of ['hub/src', 'hub/connections', 'app/src', 'shared', 'look', 'scripts']) for (const name of readdirSync(new URL(`${folder}/`, root), { recursive: true })) {
    if (!/\.m?js$/.test(name) || name.includes('node_modules')) continue;
    const text = readFileSync(new URL(`${folder}/${name}`, root), 'utf8');
    for (const [whole, names] of text.matchAll(/^import (?:[\w$]+, )?\{([^}]*)\} from [^\n]*$/gm)) for (const one of names.split(',').map((part) => part.trim().split(/\s+as\s+/).at(-1)).filter(Boolean)) {
      const word = new RegExp(`(?<![\\w$])${one.replaceAll('$', '\\$')}(?![\\w$])`), rest = text.replace(whole, '').replace(/\/\*\*[^]*?\*\/|^\s*\/\/[^\n]*$/gm, '');
      if (!word.test(rest)) left.push(`${folder}/${name}: ${one}`);
    }
  }
  assert.deepEqual(left, []);
});
