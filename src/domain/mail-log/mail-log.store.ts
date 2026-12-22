/**
 * PostgreSQL access for `mail_logs`. Raw Knex rather than the Document Service:
 * claiming a row and appending to its timeline must be atomic, because the web
 * request, the retry job and the provider webhook can touch one row at once.
 * Timestamps are always passed as Date objects (the columns have no time zone).
 */
import type { Core } from '@strapi/strapi';

import { decideProviderUpdate, type ProviderEvent } from './mail-provider-event';
import type { MailLogRecord, MailStatus, MailTimelineEntry } from './mail-log.types';

type Connection = Core.Strapi['db']['connection'];
type ColumnValue = string | number | boolean | Date | null;

export const MAIL_LOG_TABLE = 'mail_logs';

const COLUMNS: Record<keyof MailLogRecord, string> = {
  logId: 'log_id',
  mailKind: 'mail_kind',
  mailStatus: 'mail_status',
  recipients: 'recipients',
  sender: 'sender',
  replyTo: 'reply_to',
  subject: 'subject',
  bodyHtml: 'body_html',
  bodyText: 'body_text',
  reasonCode: 'reason_code',
  reasonDetail: 'reason_detail',
  messageId: 'message_id',
  providerEmailId: 'provider_email_id',
  idempotencyKey: 'idempotency_key',
  attemptCount: 'attempt_count',
  autoRetry: 'auto_retry',
  autoRetryCount: 'auto_retry_count',
  attemptStartedAt: 'attempt_started_at',
  nextAttemptAt: 'next_attempt_at',
  lastEventAt: 'last_event_at',
  loggedAt: 'logged_at',
  timeline: 'timeline',
  relatedUid: 'related_uid',
  relatedDocumentId: 'related_document_id',
  retryOf: 'retry_of',
};

/** `column as field` list, so rows come back already shaped as MailLogRecord. */
export const mailLogSelect = (fields = Object.keys(COLUMNS) as (keyof MailLogRecord)[]): string[] =>
  fields.map((field) => `${COLUMNS[field]} as ${field}`);

const toColumns = (patch: Partial<Omit<MailLogRecord, 'timeline'>>): Record<string, ColumnValue> =>
  Object.fromEntries(
    Object.entries(patch).map(([field, value]) => [COLUMNS[field as keyof MailLogRecord], value]),
  );

/** Strapi's PostgreSQL driver returns JSON columns as text. */
type StoredRow = Omit<MailLogRecord, 'timeline'> & {
  timeline: MailTimelineEntry[] | string | null;
};

const toRecord = (row: StoredRow | undefined): MailLogRecord | null => {
  if (!row) return null;
  const timeline =
    typeof row.timeline === 'string'
      ? (JSON.parse(row.timeline) as MailTimelineEntry[])
      : row.timeline;
  return { ...row, timeline: timeline ?? [] };
};

export type MailLogPatch = Partial<Omit<MailLogRecord, 'timeline' | 'logId'>>;

export interface ManualClaim {
  logId: string;
  /** Statuses the caller accepts; any other status leaves the row untouched. */
  from: readonly MailStatus[];
  patch: MailLogPatch;
  entry?: MailTimelineEntry;
}

export interface MailLogStore {
  insert(record: MailLogRecord): Promise<void>;
  /** Ends an attempt. The status only moves on from `sending`: a webhook may already have won. */
  finishAttempt(logId: string, patch: MailLogPatch, entry: MailTimelineEntry): Promise<void>;
  find(logId: string): Promise<MailLogRecord | null>;
  claim(input: ManualClaim): Promise<MailLogRecord | null>;
  claimDue(now: Date, limit: number): Promise<MailLogRecord[]>;
  markInterrupted(startedBefore: Date, entry: MailTimelineEntry): Promise<number>;
  applyProviderEvent(event: ProviderEvent): Promise<'applied' | 'duplicate' | 'unmatched'>;
  deleteOlderThan(cutoff: Date, limit: number): Promise<number>;
}

export const createMailLogStore = (strapi: Core.Strapi): MailLogStore => {
  const db = (): Connection => strapi.db.connection;
  const appendTimeline = (entry: MailTimelineEntry) =>
    db().raw(`coalesce(timeline, '[]'::jsonb) || ?::jsonb`, [JSON.stringify([entry])]);

  return {
    async insert({ timeline, ...record }) {
      await db()(MAIL_LOG_TABLE).insert({
        ...toColumns(record),
        document_id: record.logId,
        created_at: record.loggedAt,
        updated_at: record.loggedAt,
        timeline: JSON.stringify(timeline),
      });
    },

    async finishAttempt(logId, { mailStatus, ...patch }, entry) {
      await db()(MAIL_LOG_TABLE)
        .where('log_id', logId)
        .update({
          ...toColumns(patch),
          ...(mailStatus
            ? {
                mail_status: db().raw(
                  `case when mail_status = 'sending' then ? else mail_status end`,
                  [mailStatus],
                ),
              }
            : {}),
          timeline: appendTimeline(entry),
          updated_at: new Date(),
        });
    },

    async find(logId) {
      const row = await db()(MAIL_LOG_TABLE).select(mailLogSelect()).where('log_id', logId).first();
      return toRecord(row as StoredRow | undefined);
    },

    async claim({ logId, from, patch, entry }) {
      const rows = (await db()(MAIL_LOG_TABLE)
        .where('log_id', logId)
        .whereIn('mail_status', [...from])
        .update({
          ...toColumns(patch),
          ...(entry ? { timeline: appendTimeline(entry) } : {}),
          updated_at: new Date(),
        })
        .returning(mailLogSelect())) as StoredRow[];
      return toRecord(rows[0]);
    },

    async claimDue(now, limit) {
      return db().transaction(async (trx) => {
        // SKIP LOCKED: two running processes never pick the same email. The ids are read first
        // because PostgreSQL may lock more rows than LIMIT when this is a subquery of the update.
        const due = (await trx(MAIL_LOG_TABLE)
          .select('id')
          .where('mail_status', 'retrying')
          .where('next_attempt_at', '<=', now)
          .orderBy('next_attempt_at')
          .limit(limit)
          .forUpdate()
          .skipLocked()) as { id: number }[];
        if (due.length === 0) return [];
        const rows = (await trx(MAIL_LOG_TABLE)
          .whereIn(
            'id',
            due.map((row) => row.id),
          )
          .update({
            mail_status: 'sending',
            attempt_started_at: now,
            next_attempt_at: null,
            updated_at: now,
          })
          .returning(mailLogSelect())) as StoredRow[];
        return rows.map(toRecord).filter((row) => row !== null);
      });
    },

    async markInterrupted(startedBefore, entry) {
      return db()(MAIL_LOG_TABLE)
        .where('mail_status', 'sending')
        .where('attempt_started_at', '<', startedBefore)
        .update({
          mail_status: 'unknown',
          reason_code: 'interrupted',
          reason_detail: null,
          timeline: appendTimeline(entry),
          updated_at: new Date(),
        });
    },

    async applyProviderEvent(event) {
      return db().transaction(async (trx) => {
        const lookup = async (column: string, value: string | undefined) =>
          value
            ? toRecord(
                (await trx(MAIL_LOG_TABLE)
                  .select(mailLogSelect())
                  .where(column, value)
                  .forUpdate()
                  .first()) as StoredRow | undefined,
              )
            : null;
        const row =
          (await lookup('provider_email_id', event.providerEmailId)) ??
          (await lookup('message_id', event.messageId));
        if (!row) return 'unmatched';

        const update = decideProviderUpdate(row, event);
        if (!update) return 'duplicate';
        await trx(MAIL_LOG_TABLE)
          .where('log_id', row.logId)
          .update({
            ...toColumns(update.patch),
            timeline: JSON.stringify([...row.timeline, update.entry]),
            updated_at: new Date(),
          });
        return 'applied';
      });
    },

    async deleteOlderThan(cutoff, limit) {
      const batch = db()(MAIL_LOG_TABLE).select('id').where('logged_at', '<', cutoff).limit(limit);
      return db()(MAIL_LOG_TABLE).whereIn('id', batch).delete();
    },
  };
};
