// Afterglow. Every colour in Beeko comes from here, for the app, the website and the moving parts.
export const colors = {
  black: '#000000',
  panel: '#17151c',
  raised: '#24212b',
  line: '#3a3642',
  text: '#f6f3fa',
  soft: '#9d97a8',
  indigo: '#3a1fd6',
  violet: '#8b3dff',
  rose: '#f0458b',
  apricot: '#ffa45c',
  ok: '#5fd39a',
  stop: '#ff4b55',
};
// Beeko's light, from the cool edge to the warm one.
export const glow = [colors.indigo, colors.violet, colors.rose, colors.apricot];
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
// The colour at a point along the light, 0 to 1, as [r, g, b] from 0 to 1.
export function glowAt(at) {
  const x = Math.min(0.9999, Math.max(0, at)) * (glow.length - 1);
  const i = Math.floor(x), a = rgb(glow[i]), b = rgb(glow[i + 1]);
  return a.map((v, k) => v + (b[k] - v) * (x - i));
}
export const css = () => `:root{${Object.entries(colors).map(([name, value]) => `--${name}:${value}`).join(';')};--glow:linear-gradient(155deg,${glow.join(',')})}`;
