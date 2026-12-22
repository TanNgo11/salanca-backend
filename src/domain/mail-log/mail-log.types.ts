/** Shared by the send wrapper, the retry job, the Admin API and the Admin screen. */

export const MAIL_KINDS = [
  'reservation-received',
  'reservation-confirmed',
  'reservation-staff',
  'contact-staff',
  'test',
  'system',
] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

export const MAIL_STATUSES = [
  'sending',
  'sent',
  'delivered',
  'delayed',
  'retrying',
  'failed',
  'bounced',
  'complained',
  'skipped',
  'unknown',
] as const;
export type MailStatus = (typeof MAIL_STATUSES)[number];

export const MAIL_REASON_CODES = [
  'auth_failed',
  'connection_failed',
  'timeout',
  'tls_failed',
  'sender_rejected',
  'recipient_rejected',
  'partially_rejected',
  'quota_exceeded',
  'rate_limited',
  'temporary_server_error',
  'message_rejected',
  'unexpected_error',
  'interrupted',
  'no_recipient_email',
  'smtp_not_configured',
  'recipient_list_empty',
  'provider_delayed',
  'provider_bounced',
  'provider_complained',
  'provider_suppressed',
  'provider_failed',
] as const;
export type MailReasonCode = (typeof MAIL_REASON_CODES)[number];

export type MailSkipReason = 'no_recipient_email' | 'smtp_not_configured' | 'recipient_list_empty';

export type MailAttemptTrigger = 'initial' | 'auto' | 'manual';

export interface MailTimelineEntry {
  at: string;
  type: 'attempt' | 'provider' | 'queued' | 'skipped' | 'interrupted';
  ok?: boolean;
  trigger?: MailAttemptTrigger;
  /** Admin who pressed the retry button. */
  actor?: string;
  durationMs?: number;
  reasonCode?: MailReasonCode;
  errorCode?: string;
  responseCode?: number;
  command?: string;
  /** Raw SMTP reply or provider message. */
  detail?: string;
  messageId?: string;
  accepted?: string[];
  rejected?: string[];
  nextAttemptAt?: string;
  /** Provider webhook event name and its delivery id (dedupe key). */
  event?: string;
  eventId?: string;
}

export interface MailLogRecord {
  logId: string;
  mailKind: MailKind;
  mailStatus: MailStatus;
  recipients: string;
  sender: string | null;
  replyTo: string | null;
  /** null when the content is sensitive and was not stored. */
  subject: string | null;
  bodyHtml: string | null;
  bodyText: string | null;
  reasonCode: MailReasonCode | null;
  reasonDetail: string | null;
  messageId: string | null;
  providerEmailId: string | null;
  idempotencyKey: string | null;
  attemptCount: number;
  autoRetry: boolean;
  autoRetryCount: number;
  attemptStartedAt: Date | null;
  nextAttemptAt: Date | null;
  lastEventAt: Date | null;
  loggedAt: Date;
  timeline: MailTimelineEntry[];
  relatedUid: string | null;
  relatedDocumentId: string | null;
  retryOf: string | null;
}

/** Subset of Strapi/Nodemailer send options the log reads; the rest passes through untouched. */
export interface MailSendOptions {
  to?: string | string[];
  from?: string;
  replyTo?: string;
  subject?: string;
  text?: string;
  html?: string;
  messageId?: string;
  headers?: Record<string, string>;
}

/** What Nodemailer resolves with. */
export interface MailSendResult {
  messageId?: string;
  response?: string;
  accepted?: string[];
  rejected?: string[];
}

/** What Nodemailer rejects with. */
export interface MailTransportError {
  code?: string;
  command?: string;
  message?: string;
  response?: string;
  responseCode?: number;
}

export type MailTransport = (options: MailSendOptions) => Promise<MailSendResult | undefined>;

/** Statuses where another send could give the guest the same email twice. */
export const DUPLICATE_RISK_STATUSES: readonly MailStatus[] = [
  'sent',
  'delivered',
  'delayed',
  'complained',
  'unknown',
];

/** Statuses the bulk retry accepts. */
export const BULK_RETRY_STATUSES: readonly MailStatus[] = ['failed', 'retrying'];

export const MAIL_BULK_RETRY_LIMIT = 20;
export const MAIL_LOG_RETENTION_DAYS = 90;
export const MAIL_AUTO_RETRY_DELAYS_MS: readonly number[] = [60_000, 5 * 60_000, 25 * 60_000];
export const MAIL_INTERRUPTED_AFTER_MS = 10 * 60_000;
