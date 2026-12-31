// What stands beside the abilities and belongs to none of them: the keys of the phones, what another phone changed, and the newer fields of a card.

/** What a phone may open. A server that is not our own any more cannot send it anywhere else. */
const OPENS = /^(?:sms:(?:\+\d{8,15})?\?body=[^&?#\s]*|tel:\+\d{8,15}|https:\/\/\S+)$/;
const pair = (value) => Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string');
/** One button each: a text to one receiver or to one that is chosen there, a call, a page. */
export const links = ({ like, list, text }) => list(like({ label: text, url: (value) => typeof value === 'string' && OPENS.test(value) }));
/** The person finishes it in another app of the phone. copy: [name, value]. */
export const hand = (kit) => ({ 'open?': links(kit), copy: kit.list(pair) });

export const messages = ({ text, number }) => ({
  challenge: { challenge: text },                              // good for one phoneKey or one opened
  told: { text, by: text, at: number },                        // another phone changed something: "Ada's Pixel connected a mailbox." by: the name of that phone
});
export const card = (kit) => {
  const { like, text, yes, of } = kit;
  return {
    'machine?': text, 'picture?': text, 'pick?': of('contact', 'search'),
    'sign?': like({ id: text, text, by: of('tap', 'finger'), 'must?': yes, 'always?': text, 'no?': text }), 'hand?': like(hand(kit)),
  };
};
