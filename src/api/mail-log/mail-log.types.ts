import type {
  MailKind,
  MailLogRecord,
  MailReasonCode,
  MailStatus,
  MailTimelineEntry,
} from '../../domain/mail-log/mail-log.types';

export enum ApiMailLogPermission {
  Read = 'admin::mail-log.read',
  Retry = 'admin::mail-log.retry',
}

export enum ApiMailLogRoute {
  List = '/mail-log',
  Detail = '/mail-log/:logId',
  Retry = '/mail-log/:logId/retry',
  RetryBulk = '/mail-log/retry-bulk',
}

/** Tabs of the Admin screen; each covers one or more statuses. */
export const MAIL_STATUS_GROUPS = {
  failed: ['failed', 'unknown'],
  waiting: ['sending', 'retrying', 'delayed'],
  sent: ['sent'],
  delivered: ['delivered'],
  returned: ['bounced', 'complained'],
  skipped: ['skipped'],
} as const satisfies Record<string, readonly MailStatus[]>;
export type MailStatusGroup = keyof typeof MAIL_STATUS_GROUPS;

export const MAIL_LOG_PAGE_SIZE = 25;
export const MAIL_LOG_SEARCH_MAX_LENGTH = 100;

export interface MailLogListQuery {
  group?: MailStatusGroup;
  kind?: MailKind;
  search?: string;
  from?: Date;
  toExclusive?: Date;
  page: number;
}

export interface ApiMailLogSummary {
  logId: string;
  kind: MailKind;
  status: MailStatus;
  recipients: string;
  subject: string | null;
  reasonCode: MailReasonCode | null;
  attemptCount: number;
  nextAttemptAt: string | null;
  loggedAt: string;
  retryable: boolean;
}

export interface ApiMailLogDetail extends ApiMailLogSummary {
  sender: string | null;
  replyTo: string | null;
  bodyHtml: string | null;
  bodyText: string | null;
  reasonDetail: string | null;
  messageId: string | null;
  providerEmailId: string | null;
  relatedUid: string | null;
  relatedDocumentId: string | null;
  retryOf: string | null;
  timeline: MailTimelineEntry[];
}

export interface ApiMailLogListResult {
  items: ApiMailLogSummary[];
  counts: Record<MailStatusGroup | 'all', number>;
  page: number;
  pageCount: number;
  total: number;
  /** false = no provider webhook, so nothing ever becomes "delivered". */
  deliveryTracking: boolean;
}

export type MailLogSummaryRow = Omit<
  MailLogRecord,
  'bodyHtml' | 'bodyText' | 'timeline' | 'reasonDetail'
> & { hasBody: boolean };
