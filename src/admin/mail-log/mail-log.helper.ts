import type { ApiMailLogSummary, MailStatusGroup } from '../../api/mail-log/mail-log.types';
import { MAIL_STATUS_GROUPS } from '../../api/mail-log/mail-log.types';
import {
  BULK_RETRY_STATUSES,
  MAIL_KINDS,
  type MailKind,
  type MailStatus,
  type MailTimelineEntry,
} from '../../domain/mail-log/mail-log.types';
import { InformationStatusChipTone } from '../information-status-chip/information-status-chip.types';
import { mailLogVietnameseTranslations, type MailLogTranslationKey } from './vi';

export type TranslateValues = Record<string, string | number>;
export type MailLogTranslate = (key: MailLogTranslationKey, values?: TranslateValues) => string;

export interface MailLogFilterValues {
  group?: MailStatusGroup;
  kind?: MailKind;
  search: string;
  from: string;
  to: string;
  page: number;
}

export const mailLogPermissions = {
  read: [{ action: 'admin::mail-log.read', subject: null }],
  retry: [{ action: 'admin::mail-log.retry', subject: null }],
};

export const mailLogTranslationId = (key: MailLogTranslationKey): string => `mail-log.${key}`;

export const mailLogTranslations: Record<string, string> = Object.fromEntries(
  Object.entries(mailLogVietnameseTranslations).map(([key, value]) => [`mail-log.${key}`, value]),
);

export const MAIL_LOG_GROUPS = Object.keys(MAIL_STATUS_GROUPS) as MailStatusGroup[];

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The URL holds the filters, so a filtered list can be bookmarked and survives a reload. */
export const readMailLogFilters = (params: URLSearchParams): MailLogFilterValues => {
  const page = Number(params.get('page') ?? '1');
  const day = (name: string): string => {
    const value = params.get(name) ?? '';
    return DAY_PATTERN.test(value) ? value : '';
  };
  return {
    group: MAIL_LOG_GROUPS.find((group) => group === params.get('group')),
    kind: MAIL_KINDS.find((kind) => kind === params.get('kind')),
    search: params.get('search') ?? '',
    from: day('from'),
    to: day('to'),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
};

export const buildMailLogQuery = (filters: MailLogFilterValues): string => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([name, value]) => {
    if (value) params.set(name, String(value));
  });
  return params.toString();
};

export const hasMailLogFilters = ({ group, kind, search, from, to }: MailLogFilterValues): boolean =>
  Boolean(group || kind || search || from || to);

const STATUS_TONES: Record<MailStatus, InformationStatusChipTone> = {
  sending: InformationStatusChipTone.Info,
  sent: InformationStatusChipTone.Info,
  delivered: InformationStatusChipTone.Published,
  delayed: InformationStatusChipTone.Neutral,
  retrying: InformationStatusChipTone.Neutral,
  failed: InformationStatusChipTone.Warning,
  bounced: InformationStatusChipTone.Warning,
  complained: InformationStatusChipTone.Warning,
  skipped: InformationStatusChipTone.Neutral,
  unknown: InformationStatusChipTone.Warning,
};

export const mailStatusTone = (status: MailStatus): InformationStatusChipTone =>
  STATUS_TONES[status];

const ROW_RETRY_STATUSES: readonly MailStatus[] = ['failed', 'retrying', 'bounced', 'unknown'];

/** The row button only shows where resending makes sense; the detail offers it for the rest. */
export const showsRowRetry = (item: ApiMailLogSummary): boolean =>
  item.retryable && ROW_RETRY_STATUSES.includes(item.status);

export const canBulkRetry = (item: ApiMailLogSummary): boolean =>
  item.retryable && BULK_RETRY_STATUSES.includes(item.status);

export const formatMailDateTime = (iso: string): string =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(iso));

export const describeTimelineEntry = (
  entry: MailTimelineEntry,
  translate: MailLogTranslate,
): string => {
  const actor = entry.actor ?? translate('timeline.staff');
  switch (entry.type) {
    case 'provider': {
      const key = `event.${entry.event ?? ''}`;
      return key in mailLogVietnameseTranslations
        ? translate(key as MailLogTranslationKey)
        : (entry.event ?? '');
    }
    case 'queued':
      return translate('timeline.queued', { actor });
    case 'skipped':
      return translate('timeline.skipped');
    case 'interrupted':
      return translate('timeline.interrupted');
    default: {
      const titles = {
        initial: translate('timeline.attemptInitial'),
        auto: translate('timeline.attemptAuto'),
        manual: translate('timeline.attemptManual', { actor }),
      };
      const outcome = translate(entry.ok ? 'timeline.ok' : 'timeline.failed');
      return `${titles[entry.trigger ?? 'initial']}: ${outcome}`;
    }
  }
};

/** Technical facts of one attempt, on one line: duration, codes and SMTP command. */
export const timelineFacts = (entry: MailTimelineEntry, translate: MailLogTranslate): string =>
  [
    entry.durationMs === undefined
      ? ''
      : translate('timeline.duration', { seconds: (entry.durationMs / 1000).toFixed(1) }),
    entry.errorCode ?? '',
    entry.responseCode ? String(entry.responseCode) : '',
    entry.command ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

const RELATED_LABELS: Record<string, MailLogTranslationKey> = {
  'api::reservation-request.reservation-request': 'detail.openReservation',
  'api::contact-message.contact-message': 'detail.openContact',
};

export const relatedEntryLink = (
  uid: string | null,
  documentId: string | null,
): { path: string; labelKey: MailLogTranslationKey } | null => {
  const labelKey = uid ? RELATED_LABELS[uid] : undefined;
  return labelKey && documentId
    ? {
        path: `/content-manager/collection-types/${uid}/${encodeURIComponent(documentId)}`,
        labelKey,
      }
    : null;
};
