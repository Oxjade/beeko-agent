// The weather in the morning brief: one line for the town that the person named. Plain code like the rest of the brief, so it costs nothing. Only the name of the town and its place on the map ever leave.
import { PlainError } from '../checks.js';

const PLACES = 'https://geocoding-api.open-meteo.com/v1/search', DAYS = 'https://api.open-meteo.com/v1/forecast';
/** What the numbers of the service mean, each up to its last one. */
const SKY = [[0, 'clear'], [2, 'some cloud'], [3, 'cloudy'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'showers'], [86, 'snow showers'], [99, 'thunderstorms']];
/** Countries that count in Fahrenheit. */
const WARM = ['US', 'BS', 'BZ', 'KY', 'PW', 'FM', 'MH', 'LR', 'PR', 'GU', 'VI'];

async function get(address, about, signal) {
  const answer = await fetch(`${address}?${new URLSearchParams(about)}`, { redirect: 'error', signal }).catch(() => { throw new PlainError('The weather service did not answer.'); });
  const found = answer.ok ? await answer.json().catch(() => null) : null;
  if (!found || typeof found !== 'object') throw new PlainError(`The weather service answered with error ${answer.status}.`);
  return found;
}
/** @typedef {{ name: string, lat: number, lon: number, warm?: true }} Place   warm: it counts in Fahrenheit */
/** The town with this name. Its name may only be letters: it is read by the AI later. @returns {Promise<Place|null>} */
export async function placeNamed(town, signal) {
  const [name, ...more] = town.split(',').map((part) => part.trim()), { results } = await get(PLACES, { name, count: '10', language: 'en' }, signal);
  const all = (Array.isArray(results) ? results : []).filter((one) => Number.isFinite(one?.latitude) && Number.isFinite(one.longitude) && typeof one.name === 'string');
  const wide = ({ country, country_code: code, admin1 }) => [country, code, admin1].filter(Boolean).map((word) => String(word).toLowerCase());
  const one = more.length ? all.find((place) => more.every((word) => wide(place).includes(word.toLowerCase()))) : all[0];
  if (!one) return null;
  const words = [one.name, one.country].filter((word) => typeof word === 'string' && /^[\p{L}\p{M}\d .'’()-]{1,40}$/u.test(word)).join(', ');
  return { name: words || name, lat: one.latitude, lon: one.longitude, ...(WARM.includes(one.country_code) && { warm: true }) };
}

/** @param {import('../server.js').Parts} parts @returns {import('./sources.js').Source} */
export const weather = (parts) => ({
  name: 'weather',
  async brief({ signal }) {
    const { lat, lon, warm } = parts.rounds.options().weather;
    const { daily } = await get(DAYS, { latitude: lat, longitude: lon, daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'auto', forecast_days: '1', ...(warm && { temperature_unit: 'fahrenheit' }) }, signal);
    const [code, high, low, rain] = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'].map((name) => daily?.[name]?.[0]), sky = SKY.find(([last]) => code <= last)?.[1];
    if (![code, high, low].every(Number.isFinite) || !sky) throw new PlainError('The weather service sent no forecast.');
    // Only numbers and words of this file, so nothing in it comes from outside.
    return [{ id: 'today', outside: false, text: `The weather today: ${sky}, ${Math.round(low)} to ${Math.round(high)} degrees${rain >= 20 && rain <= 100 ? `, ${Math.round(rain)} percent chance of rain or snow` : ''}.` }];
  },
});
