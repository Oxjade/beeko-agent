// What this server is called.
import { hostname } from 'node:os';

/** BEEKO_NAME, or the first part of the host name. Empty when that part says nothing, such as localhost, the id of a container or ip-10-0-3-17. */
export function serverName(given = process.env.BEEKO_NAME, host = hostname()) {
  if (given?.trim()) return given.replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, 60);
  const [first] = host.split('.');
  return /^(localhost|\d+|[\da-f]{12}|ip-[\d-]+)$/i.test(first) ? '' : first;
}
/** For a sentence: "atlas is offline", "your server is offline", or with start "Your server is offline". */
export const called = (name, start = false) => name || (start ? 'Your server' : 'your server');
