// What is built and tested, but comes with a later version. The server and the app both read it here, and nowhere else.
// smartHome: lights, heating, blinds, plugs, locks and scenes through Home Assistant. Off, nobody sees or reaches anything of it, and a key that was saved stays where it is.
// It is not finished, so leave it off: levelOf() in hub/src/tools/home.js still lets heating and lights change without a card after foreign text, and a scene open a door without a serious one.
export const later = { smartHome: false };

/** What a person reads or hears who asks for it. */
export const HOME_LATER = 'Lights, heating, blinds, plugs and locks come with a later version.';
