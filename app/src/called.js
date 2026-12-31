// What the app calls the machine Beeko runs on: by its own name, such as atlas, or "your server" when it has none.
const MOST = 24, FRONT = 14, END = 8; // Letters.
const LINE = 28, TITLE = 24; // A name with so many letters still fits on one line of the smallest phone, in a sentence and in a title.

/** "ubuntu-s-1vcpu…-fra1-01". The end stays, because it tells two servers apart. */
export function short(name) {
  const all = [...name];
  return all.length > MOST ? `${all.slice(0, FRONT).join('')}…${all.slice(-END).join('')}` : name;
}
/** Words that the server sends about another machine or the code of this phone. Somebody who took the server over could write anything there, so it stands there as what it is. */
export const serverSays = (text) => `Your server says: ${text}`;
/** The command that prints a new pairing code on the server. said: the server's own words for it. Without them it is the one of the service that server/install.sh makes. */
export const pairing = (brand, said) => said || `sudo ${brand.slug} pair`;
/** The folder with the skills of the person. folder: where the server keeps what it knows, if it said so. */
export const skillsIn = (brand, folder) => (folder ? `${folder}${folder.includes('\\') ? '\\' : '/'}skills` : `.${brand.slug}/skills`);
/** Where somebody reads how to install Beeko, or null when nobody can yet. On the website the app is in the folder "try", next to the guide.
 *  free: everybody can get the code, see scripts/build-app.mjs. */
export const guideAt = ({ brand, free }, path = globalThis.location?.pathname ?? '') => (/\/try\/(index\.html)?$/.test(path) ? '../guide.html' : free ? brand.site ?? brand.repo : null);
/** The name inside a sentence, on one line: "atlas is offline."
 *  start: it begins the sentence, "Your server is offline." whole: all of its letters, for a card where it must be certain which server it is, true or 'title'. */
export function called(name, { start = false, whole = false } = {}) {
  const said = name?.trim();
  if (!said) return start ? 'Your server' : 'your server';
  const all = whole ? said : short(said);
  return all.length > (whole === 'title' ? TITLE : LINE) ? all : all.replace(/[-…]/g, '$&\u2060').replace(/\s/g, '\u00A0'); // A line may break after a hyphen, but not before U+2060, which nobody sees.
}
