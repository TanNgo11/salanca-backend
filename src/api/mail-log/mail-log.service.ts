import type { Core } from '@strapi/strapi';

import { getMailLogRuntime } from '../../domain/mail-log/install-mail-log';
import {
  errorCodeOf,
  isRetryable,
  type MailRetryOutcome,
} from '../../domain/mail-log/mail-log.runtime';
import { createMailLogStore, MAIL_LOG_TABLE, mailLogSelect } from '../../domain/mail-log/mail-log.store';
import type { MailLogRecord, MailStatus } from '../../domain/mail-log/mail-log.types';
import { MailLogError } from './mail-log.error';
import {
  MAIL_LOG_PAGE_SIZE,
  MAIL_STATUS_GROUPS,
  type ApiMailLogDetail,
  type ApiMailLogListResult,
  type ApiMailLogSummary,
  type MailLogListQuery,
  type MailLogSummaryRow,
  type MailStatusGroup,
} from './mail-log.types';

const toIso = (value: Date | string | null): string | null =>
  value ? new Date(value).toISOString() : null;

const toSummary = (row: Omit<MailLogSummaryRow, 'hasBody'>, retryable: boolean): ApiMailLogSummary => ({
  logId: row.logId,
  kind: row.mailKind,
  status: row.mailStatus,
  recipients: row.recipients ?? '',
  subject: row.subject,
  reasonCode: row.reasonCode,
  attemptCount: row.attemptCount,
  nextAttemptAt: toIso(row.nextAttemptAt),
  loggedAt: toIso(row.loggedAt) ?? '',
  retryable,
});

const toDetail = (row: MailLogRecord): ApiMailLogDetail => ({
  ...toSummary(row, isRetryable(row)),
  sender: row.sender,
  replyTo: row.replyTo,
  bodyHtml: row.bodyHtml,
  bodyText: row.bodyText,
  reasonDetail: row.reasonDetail,
  messageId: row.messageId,
  providerEmailId: row.providerEmailId,
  relatedUid: row.relatedUid,
  relatedDocumentId: row.relatedDocumentId,
  retryOf: row.retryOf,
  timeline: row.timeline ?? [],
});

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (char) => `\\${char}`);

const notFound = (logId: string): MailLogError =>
  new MailLogError('not_found', `Mail log ${logId} was not found.`, 'Không tìm thấy email này.');

export const createMailLogService = (strapi: Core.Strapi) => {
  /** Every filter except the status tab, so the tab counters follow the filters. */
  const filtered = (query: MailLogListQuery) => {
    const builder = strapi.db.connection(MAIL_LOG_TABLE);
    if (query.kind) builder.where('mail_kind', query.kind);
    if (query.from) builder.where('logged_at', '>=', query.from);
    if (query.toExclusive) builder.where('logged_at', '<', query.toExclusive);
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      builder.whereRaw('(recipients ilike ? or subject ilike ?)', [pattern, pattern]);
    }
    return builder;
  };

  const requireRuntime = () => {
    const runtime = getMailLogRuntime(strapi);
    if (!runtime) {
      throw new MailLogError(
        'conflict',
        'Email provider is not available.',
        'Máy chủ email chưa sẵn sàng nên chưa gửi lại được.',
      );
    }
    return runtime;
  };

  const assertRetried = (logId: string, outcome: MailRetryOutcome) => {
    switch (outcome.result) {
      case 'not_found':
        throw notFound(logId);
      case 'not_retryable':
        throw new MailLogError(
          'conflict',
          'Mail content was not stored.',
          'Email này không lưu nội dung nên không gửi lại được.',
        );
      case 'busy':
        throw new MailLogError(
          'conflict',
          'Mail is being sent.',
          'Email này đang được gửi. Vui lòng tải lại sau ít phút.',
        );
      case 'confirm_required':
        throw new MailLogError(
          'conflict',
          'Retry needs confirmation.',
          'Email này có thể đã tới người nhận. Hãy xác nhận nếu vẫn muốn gửi lại.',
        );
      default:
        return outcome;
    }
  };

  return {
    async list(query: MailLogListQuery): Promise<ApiMailLogListResult> {
      const rowsQuery = filtered(query)
        .select(
          mailLogSelect([
            'logId',
            'mailKind',
            'mailStatus',
            'recipients',
            'subject',
            'reasonCode',
            'attemptCount',
            'nextAttemptAt',
            'loggedAt',
          ]),
        )
        .select(
          strapi.db.connection.raw(
            `(recipients <> '' and coalesce(body_html, body_text, '') <> '') as "hasBody"`,
          ),
        )
        .orderBy([
          { column: 'logged_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(MAIL_LOG_PAGE_SIZE)
        .offset((query.page - 1) * MAIL_LOG_PAGE_SIZE);
      if (query.group) rowsQuery.whereIn('mail_status', [...MAIL_STATUS_GROUPS[query.group]]);

      const [rows, statusRows] = (await Promise.all([
        rowsQuery,
        filtered(query).select('mail_status as status').count({ count: '*' }).groupBy('mail_status'),
      ])) as [MailLogSummaryRow[], { status: MailStatus; count: string | number }[]];

      const countOf = (statuses: readonly MailStatus[]): number =>
        statusRows
          .filter((row) => statuses.includes(row.status))
          .reduce((sum, row) => sum + Number(row.count), 0);
      const groups = Object.keys(MAIL_STATUS_GROUPS) as MailStatusGroup[];
      const counts = {
        all: statusRows.reduce((sum, row) => sum + Number(row.count), 0),
        ...Object.fromEntries(groups.map((group) => [group, countOf(MAIL_STATUS_GROUPS[group])])),
      } as ApiMailLogListResult['counts'];
      const total = counts[query.group ?? 'all'];

      return {
        items: rows.map((row) => toSummary(row, row.hasBody)),
        counts,
        page: query.page,
        pageCount: Math.max(1, Math.ceil(total / MAIL_LOG_PAGE_SIZE)),
        total,
        deliveryTracking: Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim()),
      };
    },

    async detail(logId: string): Promise<ApiMailLogDetail> {
      const row = await createMailLogStore(strapi).find(logId);
      if (!row) throw notFound(logId);
      return toDetail(row);
    },

    async retry(
      logId: string,
      input: { recipient?: string; confirmed: boolean; actor?: string },
    ): Promise<{ sent: boolean; logId: string }> {
      const outcome = assertRetried(logId, await requireRuntime().retry({ logId, ...input }));
      return { sent: outcome.result === 'sent', logId: outcome.logId };
    },

    async retryBulk(logIds: string[], actor?: string): Promise<{ queued: number }> {
      const runtime = requireRuntime();
      const queued = await runtime.enqueue(logIds, actor);
      if (queued > 0) {
        // Start now instead of waiting for the next minute; the job picks up whatever is left.
        void runtime.runDue().catch((error: Error) => {
          strapi.log.error('mail log bulk retry failed', { code: errorCodeOf(error) });
        });
      }
      return { queued };
    },
  };
};
