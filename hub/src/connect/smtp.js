// One mail goes out. When something breaks on the way, this knows whether the mail can have gone out.
import { Readable } from 'node:stream';
import { PlainError } from '../checks.js';

const PIECE = 32_768;
const tidy = (text) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, 200);
/** Opens a line to the server for outgoing mail, signs in and runs work.
 *  @param {{ host: string, config: import('./mail.js').MailConfig, key: any, signal?: AbortSignal }} way   host: the address that was checked. key: { user, pass } or { oauth2 } */
async function signedIn({ host, config: { smtp, plain }, key, signal }, work) {
  const { default: Line } = await import('nodemailer/lib/smtp-connection'), secure = !plain && smtp.port === 465;
  // The name is what the package takes for a computer without one. Otherwise every mail would tell the name of this server.
  const line = new Line({ name: '[127.0.0.1]', host, port: smtp.port, secure, requireTLS: !plain && !secure, ignoreTLS: plain, tls: { servername: smtp.host }, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 60_000, logger: false });
  const { promise: broken, reject } = Promise.withResolvers(), stop = () => { reject(signal.reason); line.close(); };
  const step = (start) => Promise.race([broken, new Promise((resolve, fail) => { start((error, info) => (error ? fail(error) : resolve(info))); })]);
  broken.catch(() => {}); line.on('error', reject); signal?.addEventListener('abort', stop, { once: true });
  try {
    signal?.throwIfAborted();
    await step((done) => line.connect(done)); await step((done) => line.login(key, done));
    const result = await work((...what) => step((done) => line.send(...what, done)));
    line.quit();
    return result;
  } catch (error) { line.close(); throw error; } finally { signal?.removeEventListener('abort', stop); }
}
const reason = ({ config: { smtp }, signal }, error) => (error.code === 'EAUTH' ? `${smtp.host} did not accept this password.` : /certificate|self.signed/i.test(error.message) ? `The certificate of ${smtp.host} is not valid.` : signal?.aborted ? `${smtp.host} took too long.` : error.response ? `${smtp.host} said no: ${tidy(error.response)}` : `${smtp.host} did not answer.`);

/** Whether mail can go out this way. Sends nothing. */
export async function checkWay(way) {
  try { await signedIn(way, () => {}); } catch (error) { throw Object.assign(new PlainError(reason(way, error)), { cause: error, auth: error.code === 'EAUTH', host: way.config.smtp.host }); }
}
/** @param {{ from: string, to: string[] }} envelope @param {Buffer} raw the whole mail
 *  @returns {Promise<{ rejected: string[] }>} An error with maybe: nobody can tell whether the mail went out. Without it: it did not */
export async function sendRaw(way, envelope, raw) {
  let gone = false; // The server takes a mail only when it has all of it, and it gets nothing before it has taken the sender and the receivers.
  const letter = Readable.from((function* () { for (let at = 0; at < raw.length; at += PIECE) yield raw.subarray(at, at + PIECE); gone = true; })(), { objectMode: false });
  try { return await signedIn(way, (send) => send({ ...envelope, size: raw.length }, letter)); } catch (error) {
    const maybe = gone && !['EMESSAGE', 'EENVELOPE'].includes(error.code);
    throw Object.assign(new PlainError(maybe ? 'The line broke while sending. The mail may have gone out.' : `Not sent. ${reason(way, error)}`), { cause: error, maybe, auth: error.code === 'EAUTH', host: way.config.smtp.host });
  }
}
