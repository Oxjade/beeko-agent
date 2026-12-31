import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeMemory } from '../src/voice/free-memory.js';

const MB = 1024 ** 2, ask = (files, more) => Math.round(freeMemory({ read: (path) => files[path] ?? '', system: 'linux', root: '/cg', ...more }) / MB);
const machine = { '/proc/meminfo': `MemTotal: ${4000 * 1024} kB\nMemAvailable:   ${3000 * 1024} kB\n` };
test('a plain machine: what Linux says', () => { assert.equal(ask({ ...machine, '/proc/self/cgroup': '0::/system.slice/beeko.service\n', '/cg/system.slice/beeko.service/memory.max': 'max\n', '/cg/system.slice/beeko.service/memory.current': `${900 * MB}` }), 3000); });
test('a container with a limit: files in memory are not used memory', () => { assert.equal(ask({ ...machine, '/proc/self/cgroup': '0::/\n', '/cg/memory.max': `${2000 * MB}`, '/cg/memory.current': `${1900 * MB}`, '/cg/memory.stat': `anon 5\ninactive_file ${800 * MB}\nactive_file ${400 * MB}\n` }), 1300); });
test('the limit may be on a group above', () => { assert.equal(ask({ ...machine, '/proc/self/cgroup': '0::/a/b\n', '/cg/a/b/memory.max': 'max', '/cg/a/b/memory.current': '5', '/cg/a/memory.max': `${1000 * MB}`, '/cg/a/memory.current': `${600 * MB}` }), 400); });
test('the old kind of groups', () => { assert.equal(ask({ ...machine, '/proc/self/cgroup': '4:memory:/docker/x\n0::/\n', '/cg/memory/memory.limit_in_bytes': `${1500 * MB}`, '/cg/memory/memory.usage_in_bytes': `${1400 * MB}`, '/cg/memory/memory.stat': `inactive_file 1\ntotal_inactive_file ${500 * MB}\ntotal_active_file ${100 * MB}\n` }), 700); });
test('Windows and a Mac: what Node says', () => { assert.equal(ask({}, { system: 'win32', plain: () => 77 * MB }), 77); });
