// Whether the server can speak, as far as its settings say. It stands alone and is short, because the chat needs it from the start.

/** Who: 'own' (Beeko's own voice), 'service', or null. An older server has no voice in its settings, and it would end the connection when it gets sound. */
export const chosen = (voice) => (voice?.by === 'own' && voice.file?.state === 'ready' && !voice.file.weak ? 'own' : voice?.by === 'service' && voice.service?.ready ? 'service' : null);
/** Can an answer be read out loud here? A phone without a voice of its own can do it when the server speaks. */
export const canRead = ({ device, hub }) => device.canSpeak || Boolean(chosen(hub.state.settings?.voice));
