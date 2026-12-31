// Web addresses as people type them, for the server and the app.

/** True for names and numbers that only lead to a machine in the home or on the same private network. host: as in URL, in lower case. */
export const isHomeHost = (host) =>
  /^[a-z\d-]+$/.test(host) && /[a-z]/.test(host) || host === '[::1]' || /\.(local|lan|internal|home\.arpa)$/.test(host) ||
  /^(127|10)\.\d+\.\d+\.\d+$/.test(host) || /^192\.168\.\d+\.\d+$/.test(host) ||
  /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(host);

/** Puts the missing start in front of an address: http:// at home, https:// everywhere else. "homeassistant.local:8123" becomes "http://homeassistant.local:8123". */
export function fullAddress(text) {
  const typed = text.trim();
  if (!typed || typed.includes('://')) return typed;
  const plain = typed.replace(/^\/+/, ''), host = /^(\[[^\]]*\]|[^/:?#]*)/.exec(plain)[0].toLowerCase();
  return `${isHomeHost(host) ? 'http' : 'https'}://${plain}`;
}
