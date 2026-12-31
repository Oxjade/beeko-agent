// The small checks from which every message is described. Works in Node and in a browser bundle.
export const isId = (value) => typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
export const flag = (value) => typeof value === 'boolean';
export const whole = (value) => Number.isSafeInteger(value) && value >= 0;
export const count = (value) => whole(value) && value <= 0xffffffff; // Fits into the head of a part of sound.
export const between = (least, most) => (value) => typeof value === 'number' && value >= least && value <= most;
export const number = (value) => Number.isFinite(value);
export const words = (max) => (value) => typeof value === 'string' && value.length <= max;
export const some = (max) => (value) => words(max)(value) && value.trim() !== '';
/** A name. It goes into the prompt or is read aloud, so no line breaks. */
export const plain = (max) => (value) => words(max)(value) && !/\p{C}/u.test(value);
export const oneOf = (...choices) => (value) => choices.includes(value);
export const list = (max, check) => (value) => Array.isArray(value) && value.length <= max && value.every(check);
export const time = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
/** base64url, as signatures and keys travel. */
export const code = (max) => (value) => typeof value === 'string' && value.length <= max && /^[\w-]+$/.test(value);
/** The signature of a phone over a text. All of it is base64url. */
export const isProof = (value) => value !== null && typeof value === 'object' && [value.key, value.sig].every(code(4096)) && Object.entries(value).every(([key, part]) => ['key', 'sig', 'clientData', 'authData'].includes(key) && code(4096)(part));
