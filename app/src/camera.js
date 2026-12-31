// The camera, for the QR code. Loaded when somebody scans one, see scan() in device.js.
import { kind } from './device.js';

const blind = {
  open: 'This browser cannot use the camera here. Scan the code with the camera app of your phone.',
  denied: `The camera is switched off for this ${kind === 'web' ? 'page. Tap the sign next to the address at the top of your browser, allow the camera, and try again.' : 'app. Open the settings of your phone, allow the camera, and come back.'}`,
  none: 'Something else may be using it. You can also paste the link that stands under the code.',
};
/** Shows the camera in a video element and looks for a QR code. onfound(text, corners) is called for each look that finds one; corners are
 *  four { x, y } from 0 to 1 of the picture. Returns { stop }, or throws { why: 'denied'|'none'|'open', text }. */
export async function scan(video, onfound) {
  if (!navigator.mediaDevices?.getUserMedia) throw { why: 'open', text: blind.open };
  let stream, going = true;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }); } catch (error) {
    const why = /NotAllowed|Security/.test(error?.name) ? 'denied' : 'none';
    throw { why, text: blind[why] };
  }
  Object.assign(video, { srcObject: stream, muted: true, playsInline: true });
  await video.play().catch(() => {});
  const formats = await globalThis.BarcodeDetector?.getSupportedFormats?.().catch(() => []) ?? [];
  const look = formats.includes('qr_code') ? builtIn() : await reader();
  (async () => {
    while (going) {
      if (video.videoWidth) { const found = await look(video).catch(() => null); if (found && going) onfound(found.text, found.corners); }
      await new Promise((next) => setTimeout(next, 120)); // Nothing visible hangs on this.
    }
  })();
  return { stop() { going = false; for (const track of stream.getTracks()) track.stop(); video.srcObject = null; } };
}
function builtIn() {
  const eye = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
  return async (video) => {
    const [code] = await eye.detect(video);
    return code && { text: code.rawValue, corners: code.cornerPoints.map(({ x, y }) => ({ x: x / video.videoWidth, y: y / video.videoHeight })) };
  };
}
async function reader() {
  const { default: jsQR } = await import('jsqr'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    pen.drawImage(video, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height), code = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
    if (!code?.data) return null;
    const { topLeftCorner: a, topRightCorner: b, bottomRightCorner: c, bottomLeftCorner: d } = code.location;
    return { text: code.data, corners: [a, b, c, d].map(({ x, y }) => ({ x: x / width, y: y / height })) };
  };
}
