import {
  MAIL_BULK_RETRY_LIMIT,
  MAIL_KINDS,
} from '../../domain/mail-log/mail-log.types';
import { MAX_RECIPIENTS_PER_KIND } from '../../domain/notification-settings/notification-settings';
import { isValidEmailAddress } from '../../shared/email/email';
import { vietnamLocalMidnightUtc } from '../audit-log/audit-log.date';
import { MailLogError } from './mail-log.error';
import {
  MAIL_LOG_SEARCH_MAX_LENGTH,
  MAIL_STATUS_GROUPS,
  type MailLogListQuery,
  type MailStatusGroup,
} from './mail-log.types';

type RawQuery = Partial<Record<'group' | 'kind' | 'search' | 'from' | 'to' | 'page', string>>;

export interface RetryBody {
  recipient?: string;
  confirmed?: boolean;
}

export interface RetryBulkBody {
  logIds?: string[];
}

const LOG_ID_PATTERN = /^[a-f0-9]{32}$/;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const invalid = (technicalMessage: string, vietnameseMessage: string): MailLogError =>
  new MailLogError('bad_request', technicalMessage, vietnameseMessage);

const parseDay = (value: string | undefined): Date | undefined => {
  if (!value) return undefined;
  const match = DAY_PATTERN.exec(value);
  try {
    if (match) return vietnamLocalMidnightUtc(Number(match[1]), Number(match[2]), Number(match[3]));
  } catch {
    // Falls through to the shared error: an impossible date such as 2026-02-31.
  }
  throw invalid(`Invalid day: ${value}.`, 'Ngày không hợp lệ.');
};

export const parseMailLogListQuery = (raw: RawQuery | undefined): MailLogListQuery => {
  const group = raw?.group || undefined;
  if (group && !Object.prototype.hasOwnProperty.call(MAIL_STATUS_GROUPS, group)) {
    throw invalid(`Invalid group: ${group}.`, 'Trạng thái không hợp lệ.');
  }
  const kind = raw?.kind ? MAIL_KINDS.find((candidate) => candidate === raw.kind) : undefined;
  if (raw?.kind && !kind) {
    throw invalid(`Invalid kind: ${raw.kind}.`, 'Loại email không hợp lệ.');
  }
  const page = raw?.page ? Number(raw.page) : 1;
  if (!Number.isInteger(page) || page < 1 || page > 100_000) {
    throw invalid(`Invalid page: ${raw?.page}.`, 'Số trang không hợp lệ.');
  }
  const lastDay = parseDay(raw?.to);
  const search = typeof raw?.search === 'string' ? raw.search.trim() : '';
  return {
    page,
    group: group as MailStatusGroup | undefined,
    kind,
    search: search.slice(0, MAIL_LOG_SEARCH_MAX_LENGTH) || undefined,
    from: parseDay(raw?.from),
    toExclusive: lastDay ? new Date(lastDay.getTime() + DAY_MS) : undefined,
  };
};

export const parseLogId = (value: string | undefined): string => {
  if (typeof value !== 'string' || !LOG_ID_PATTERN.test(value)) {
    throw invalid('Invalid log id.', 'Mã email không hợp lệ.');
  }
  return value;
};

export const parseRetryBody = (body: RetryBody | undefined) => {
  const recipient = typeof body?.recipient === 'string' ? body.recipient.trim() : '';
  const addresses = recipient.split(',').map((address) => address.trim());
  if (recipient && !addresses.every(isValidEmailAddress)) {
    throw invalid('Invalid recipient.', 'Email người nhận không hợp lệ.');
  }
  if (addresses.length > MAX_RECIPIENTS_PER_KIND) {
    throw invalid(
      `Too many recipients: ${addresses.length}.`,
      `Tối đa ${MAX_RECIPIENTS_PER_KIND} email người nhận.`,
    );
  }
  return {
    recipient: recipient ? addresses.join(', ') : undefined,
    confirmed: body?.confirmed === true,
  };
};

export const parseBulkRetryBody = (body: RetryBulkBody | undefined): string[] => {
  const logIds = Array.isArray(body?.logIds) ? [...new Set(body.logIds)] : [];
  if (logIds.length === 0 || logIds.length > MAIL_BULK_RETRY_LIMIT) {
    throw invalid(
      `Invalid bulk size: ${logIds.length}.`,
      `Chọn từ 1 đến ${MAIL_BULK_RETRY_LIMIT} email.`,
    );
  }
  return logIds.map(parseLogId);
};
