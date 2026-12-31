// How a tool is described for the model: short, one line a field, and always in the same words.
export const text = (description, more) => ({ type: 'string', description, ...more });
export const whole = (description) => ({ type: 'integer', description });
export const yes = (description) => ({ type: 'boolean', description });
export const list = (description) => ({ type: 'array', items: { type: 'string' }, description });
/** @param {Record<string, any>} [properties] @param {string[]} [required] */
export const tool = (name, description, properties = {}, required = []) => ({ name, description, parameters: { type: 'object', properties, required } });
