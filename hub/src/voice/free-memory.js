// How much memory is really free. process.availableMemory() is right on a plain machine, but in a container with a limit it counts the files that
// Linux keeps in memory as used, although Linux gives them back at once. There a server with 15 GB free looked as if it had 0.2.
import { readFileSync } from 'node:fs';
import { availableMemory, platform } from 'node:process';
import { join } from 'node:path';

const text = (path) => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };
const field = (stat, name) => Number(new RegExp(`^${name} (\\d+)$`, 'm').exec(stat)?.[1] ?? 0);

/** Bytes. The smallest of: what the machine has, and what each limit above this process leaves. read and root are for tests. */
export function freeMemory({ read = text, root = '/sys/fs/cgroup', system = platform, plain = availableMemory } = {}) {
  const machine = Number(/^MemAvailable:\s+(\d+) kB/m.exec(system === 'linux' ? read('/proc/meminfo') : '')?.[1] ?? 0) * 1024;
  if (!machine) return plain();
  let free = machine;
  for (const line of read('/proc/self/cgroup').trim().split('\n')) {
    const [, kinds, path] = /^\d+:([^:]*):(.*)$/.exec(line) ?? [], old = kinds?.split(',').includes('memory'); // '' is the new kind of groups, 'memory' the old one.
    if (kinds !== '' && !old) continue;
    const base = old ? join(root, 'memory') : root, [max, now, idle] = old ? ['memory.limit_in_bytes', 'memory.usage_in_bytes', 'total_'] : ['memory.max', 'memory.current', ''];
    for (let at = path.split('/').filter((name) => name && name !== '..'); ; at = at.slice(0, -1)) { // From this group up: a limit may be on any of them. In a container the own path is not there, then only the top counts.
      const folder = join(base, ...at), limit = Number(read(join(folder, max)).trim() || NaN), used = Number(read(join(folder, now)).trim() || NaN), stat = read(join(folder, 'memory.stat'));
      if (limit < machine * 1000 && Number.isFinite(used)) free = Math.min(free, Math.max(0, limit - used + field(stat, `${idle}inactive_file`) + field(stat, `${idle}active_file`)));
      if (!at.length) break;
    }
  }
  return free;
}
