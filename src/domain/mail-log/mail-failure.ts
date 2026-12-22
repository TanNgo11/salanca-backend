/** Turns a Nodemailer error into a stable reason and decides whether a retry can help. */
import type { MailReasonCode, MailTransportError } from './mail-log.types';

export interface MailFailure {
  reasonCode: MailReasonCode;
  /** true = the same email may go through later without anyone changing anything. */
  transient: boolean;
  errorCode?: string;
  responseCode?: number;
  command?: string;
  detail: string;
}

const DETAIL_MAX_LENGTH = 2000;

const CONNECTION_CODES = new Set([
  'ECONNECTION',
  'ECONNREFUSED',
  'ECONNRESET',
  'EDNS',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ESOCKET',
]);

const resolveReason = (
  code: string,
  responseCode: number | undefined,
  command: string,
  text: string,
): MailReasonCode => {
  if (code === 'EAUTH' || code === 'ENOAUTH' || [530, 534, 535].includes(responseCode ?? 0)) {
    return 'auth_failed';
  }
  if (/quota/i.test(text)) return 'quota_exceeded';
  if (/rate limit|too many/i.test(text)) return 'rate_limited';
  if (/not verified|verify (a|your) domain|own email address/i.test(text)) return 'sender_rejected';
  if (code === 'ETIMEDOUT') return 'timeout';
  if (code === 'ETLS') return 'tls_failed';
  if (!responseCode && CONNECTION_CODES.has(code)) return 'connection_failed';
  if (responseCode && responseCode >= 400 && responseCode < 500) return 'temporary_server_error';
  if (/^MAIL FROM/i.test(command)) return 'sender_rejected';
  if (/^RCPT TO/i.test(command) || code === 'EENVELOPE') return 'recipient_rejected';
  if (code === 'EMESSAGE' || responseCode) return 'message_rejected';
  return 'unexpected_error';
};

const TRANSIENT_WITHOUT_REPLY: readonly MailReasonCode[] = ['connection_failed', 'timeout'];

export const classifyMailFailure = (error: MailTransportError | null | undefined): MailFailure => {
  const errorCode = error?.code ? String(error.code) : undefined;
  const responseCode = typeof error?.responseCode === 'number' ? error.responseCode : undefined;
  const command = error?.command ? String(error.command) : undefined;
  const detail = String(error?.response || error?.message || 'No error message').slice(
    0,
    DETAIL_MAX_LENGTH,
  );
  const reasonCode = resolveReason(errorCode ?? '', responseCode, command ?? '', detail);

  // The server's own answer decides; without one only network problems are worth repeating.
  const transient = responseCode
    ? responseCode >= 400 && responseCode < 500
    : TRANSIENT_WITHOUT_REPLY.includes(reasonCode);

  return { reasonCode, transient, errorCode, responseCode, command, detail };
};
