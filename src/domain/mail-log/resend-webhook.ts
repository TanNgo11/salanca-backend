/** Svix signature check used by Resend webhooks: HMAC-SHA256 over `id.timestamp.body`. */
import { createHmac, timingSafeEqual } from 'node:crypto';

const TOLERANCE_SECONDS = 5 * 60;
/** Resend secrets are 24+ bytes. A placeholder such as `whsec_` would let anyone sign events. */
const MIN_SECRET_BYTES = 16;

const secretKey = (secret: string): Buffer =>
  Buffer.from(secret.replace(/^whsec_/, ''), 'base64');

export interface ResendWebhookHeaders {
  id?: string;
  timestamp?: string;
  signature?: string;
}

export const signResendWebhook = (
  secret: string,
  id: string,
  timestamp: string,
  body: string,
): string =>
  createHmac('sha256', secretKey(secret))
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64');

export const isValidResendWebhook = (
  secret: string,
  headers: ResendWebhookHeaders,
  body: string,
  now: Date,
): boolean => {
  if (secretKey(secret).length < MIN_SECRET_BYTES) return false;
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(signResendWebhook(secret, id, timestamp, body));
  // The header may list several space-separated `v1,<signature>` values during key rotation.
  return signature.split(' ').some((candidate) => {
    const [version, value = ''] = candidate.split(',');
    const received = Buffer.from(value);
    return (
      version === 'v1' && received.length === expected.length && timingSafeEqual(received, expected)
    );
  });
};
