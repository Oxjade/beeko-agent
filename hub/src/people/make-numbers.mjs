// Makes numbers.json from Google's public tables of phone numbers: which country, which kind, which time zone. Only for whoever brings the tables up to date, the server never runs it.
// The tables are in libphonenumber (github.com/google/libphonenumber, Apache 2.0): resources/PhoneNumberMetadata.xml, resources/ShortNumberMetadata.xml and resources/timezones/map_data.txt as tz-map.txt.
// node hub/src/people/make-numbers.mjs <folder with the three files> hub/src/people/numbers.json
import { readFileSync, writeFileSync } from 'node:fs';
const [folder, out] = process.argv.slice(2),
  read = (name) => readFileSync(`${folder}/${name}`, 'utf8').replace(/<!--[^]*?-->/g, '');
const KINDS = {
  fixedLine: 'line',
  mobile: 'mobile',
  premiumRate: 'premium',
  sharedCost: 'shared',
  personalNumber: 'personal',
  uan: 'company',
  pager: 'pager',
  voip: 'internet',
  tollFree: 'free',
};
const territories = (xml) =>
  [...xml.matchAll(/<territory\b([^>]*)>([^]*?)<\/territory>/g)].map(([, head, body]) => ({ at: (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(head)?.[1]?.replace(/\s+/g, ''), body }));
const pattern = (body, tag) => {
  const part = new RegExp(`<${tag}>([^]*?)</${tag}>`).exec(body)?.[1];
  return part && /<nationalNumberPattern>([^]*?)<\/nationalNumberPattern>/.exec(part)?.[1].replace(/\s+/g, '');
};
const countries = [];
for (const { at, body } of territories(read('PhoneNumberMetadata.xml'))) {
  const kinds = {};
  for (const [tag, kind] of Object.entries(KINDS)) {
    const found = pattern(body, tag);
    if (found) kinds[kind] = found;
  }
  countries.push({
    id: at('id'),
    code: at('countryCode'),
    ...(at('mainCountryForCode') && { main: 1 }),
    ...(at('leadingDigits') && { starts: at('leadingDigits') }),
    ...(at('nationalPrefix') && { zero: at('nationalPrefix') }),
    any: pattern(body, 'generalDesc'),
    kinds,
  });
}
const emergency = {};
for (const { at, body } of territories(read('ShortNumberMetadata.xml'))) {
  const found = pattern(body, 'emergency');
  if (found) emergency[at('id')] = found;
}
// Zones: the longest beginning counts. An entry that says the same as a shorter one is left out.
const names = [],
  zones = {};
for (const line of read('tz-map.txt').split('\n')) {
  const [start, list] = line.split('|');
  if (!/^\d+$/.test(start) || !list) continue;
  const ids = list
    .split('&')
    .map((name) => {
      if (!names.includes(name)) names.push(name);
      return names.indexOf(name);
    })
    .join(' ');
  let known;
  for (let i = start.length - 1; i && known === undefined; i--) known = zones[start.slice(0, i)];
  if (known !== ids) zones[start] = ids;
}
writeFileSync(out, JSON.stringify({ from: 'Google libphonenumber, Apache 2.0', countries, emergency, zoneNames: names, zones }));
console.log(countries.length, 'countries', Object.keys(emergency).length, 'with emergency numbers', Object.keys(zones).length, 'zone entries');
