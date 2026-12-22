/**
 * Sends, logs and retries emails. Independent of Strapi so the rules are unit
 * tested with an in-memory store. A broken log must never stop an email: every
 * store call around a first send is best effort.
 */
import { randomUUID } from 'node:crypto';

import { currentMailContext, type MailContext } from './mail-context';
import { classifyMailFailure } from './mail-failure';
import type { MailLogPatch, MailLogStore } from './mail-log.store';
import {
  BULK_RETRY_STATUSES,
  DUPLICATE_RISK_STATUSES,
  MAIL_AUTO_RETRY_DELAYS_MS,
  MAIL_INTERRUPTED_AFTER_MS,
  MAIL_LOG_RETENTION_DAYS,
  type MailAttemptTrigger,
  type MailLogRecord,
  type MailSendOptions,
  type MailSendResult,
  type MailSkipReason,
  type MailStatus,
  type MailTimelineEntry,
  type MailTransport,
  type MailTransportError,
} from './mail-log.types';

const DUE_PER_RUN = 20;
const DELETE_BATCH = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID_PATTERN = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const IDEMPOTENCY_HEADER = 'Resend-Idempotency-Key';

export interface MailLogLogger {
  info(message: string, meta?: Record<string, string | number>): void;
  error(message: string, meta?: Record<string, string | number>): void;
}

export interface MailLogRuntimeDeps {
  store: MailLogStore;
  transport: MailTransport;
  log: MailLogLogger;
  defaults: { from?: string; replyTo?: string };
  now?: () => Date;
}

export type MailRetryOutcome =
  | { result: 'sent' | 'failed'; logId: string }
  | { result: 'not_found' | 'not_retryable' | 'busy' | 'confirm_required' };

export interface MailRetryRequest {
  logId: string;
  /** Different address = a new log row linked with `retryOf`. */
  recipient?: string;
  /** The admin accepted that the guest may get the email twice. */
  confirmed: boolean;
  actor?: string;
}

const toList = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value : [value ?? '']).join(', ');

const newLogId = (): string => randomUUID().replace(/-/g, '');

/** Database errors quote the whole statement, guest email and body included: log the code only. */
export const errorCodeOf = (error: MailTransportError | null | undefined): string =>
  String(error?.code ?? 'unknown');

/** Only an email whose content was stored can be sent again. */
export const isRetryable = (row: Pick<MailLogRecord, 'bodyHtml' | 'bodyText' | 'recipients'>) =>
  Boolean(row.recipients && (row.bodyHtml || row.bodyText));

export const createMailLogRuntime = ({
  store,
  transport,
  log,
  defaults,
  now = () => new Date(),
}: MailLogRuntimeDeps) => {
  const messageIdFor = (logId: string, sender: string | null): string => {
    const domain = /@([^\s>]+)/.exec(sender ?? '')?.[1] ?? 'localhost';
    return `${logId}.${randomUUID().slice(0, 8)}@${domain}`;
  };

  const newRecord = (context: MailContext | undefined, patch: MailLogPatch): MailLogRecord => ({
    logId: newLogId(),
    mailKind: context?.mailKind ?? 'system',
    mailStatus: 'sending',
    recipients: '',
    sender: null,
    replyTo: null,
    subject: null,
    bodyHtml: null,
    bodyText: null,
    reasonCode: null,
    reasonDetail: null,
    messageId: null,
    providerEmailId: null,
    idempotencyKey: null,
    attemptCount: 0,
    autoRetry: context?.autoRetry ?? false,
    autoRetryCount: 0,
    attemptStartedAt: null,
    nextAttemptAt: null,
    lastEventAt: null,
    loggedAt: now(),
    timeline: [],
    relatedUid: context?.relatedUid ?? null,
    relatedDocumentId: context?.relatedDocumentId ?? null,
    retryOf: null,
    ...patch,
  });

  const bestEffort = async (logId: string, step: string, run: () => Promise<void>) => {
    try {
      await run();
      return true;
    } catch (error) {
      log.error('mail log write failed', {
        logId,
        step,
        code: errorCodeOf(error as MailTransportError),
      });
      return false;
    }
  };

  const successPatch = (result: MailSendResult | undefined): MailLogPatch => ({
    mailStatus: 'sent',
    reasonCode: result?.rejected?.length ? 'partially_rejected' : null,
    reasonDetail: result?.rejected?.length ? result.rejected.join(', ') : null,
    ...(UUID_PATTERN.test(result?.response ?? '')
      ? { providerEmailId: UUID_PATTERN.exec(result?.response ?? '')?.[0] }
      : {}),
  });

  /** Runs one send for a row already in `sending`, records it, and rethrows the original error. */
  const attempt = async (
    row: MailLogRecord,
    options: MailSendOptions,
    trigger: MailAttemptTrigger,
    actor?: string,
  ): Promise<MailSendResult | undefined> => {
    const startedAt = now();
    const base = {
      at: startedAt.toISOString(),
      type: 'attempt' as const,
      trigger,
      ...(actor ? { actor } : {}),
      ...(row.messageId ? { messageId: row.messageId } : {}),
    };
    const attemptCount = row.attemptCount + 1;
    const durationMs = () => now().getTime() - startedAt.getTime();

    let result: MailSendResult | undefined;
    try {
      result = await transport({
        ...options,
        ...(row.messageId ? { messageId: `<${row.messageId}>` } : {}),
        headers: {
          ...options.headers,
          ...(row.idempotencyKey ? { [IDEMPOTENCY_HEADER]: row.idempotencyKey } : {}),
        },
      });
    } catch (error) {
      const failure = classifyMailFailure(error as MailTransportError);
      const delay = MAIL_AUTO_RETRY_DELAYS_MS[row.autoRetryCount];
      const nextAttemptAt =
        row.autoRetry && failure.transient && delay !== undefined
          ? new Date(now().getTime() + delay)
          : null;
      const entry: MailTimelineEntry = {
        ...base,
        ok: false,
        durationMs: durationMs(),
        reasonCode: failure.reasonCode,
        ...(failure.errorCode ? { errorCode: failure.errorCode } : {}),
        ...(failure.responseCode ? { responseCode: failure.responseCode } : {}),
        ...(failure.command ? { command: failure.command } : {}),
        detail: failure.detail,
        ...(nextAttemptAt ? { nextAttemptAt: nextAttemptAt.toISOString() } : {}),
      };
      await bestEffort(row.logId, 'finish', () =>
        store.finishAttempt(
          row.logId,
          {
            mailStatus: nextAttemptAt ? 'retrying' : 'failed',
            reasonCode: failure.reasonCode,
            reasonDetail: failure.detail,
            attemptCount,
            nextAttemptAt,
            autoRetryCount: nextAttemptAt ? row.autoRetryCount + 1 : row.autoRetryCount,
          },
          entry,
        ),
      );
      throw error;
    }

    await bestEffort(row.logId, 'finish', () =>
      store.finishAttempt(
        row.logId,
        { ...successPatch(result), attemptCount, nextAttemptAt: null },
        {
          ...base,
          ok: true,
          durationMs: durationMs(),
          ...(result?.response ? { detail: result.response } : {}),
          ...(result?.accepted ? { accepted: result.accepted.map(String) } : {}),
          ...(result?.rejected?.length ? { rejected: result.rejected.map(String) } : {}),
        },
      ),
    );
    return result;
  };

  const storedOptions = (row: MailLogRecord): MailSendOptions => ({
    to: row.recipients,
    ...(row.sender ? { from: row.sender } : {}),
    ...(row.replyTo ? { replyTo: row.replyTo } : {}),
    subject: row.subject ?? '',
    ...(row.bodyText ? { text: row.bodyText } : {}),
    ...(row.bodyHtml ? { html: row.bodyHtml } : {}),
  });

  const resend = async (
    row: MailLogRecord,
    trigger: MailAttemptTrigger,
    actor?: string,
  ): Promise<MailRetryOutcome> => {
    try {
      await attempt(row, storedOptions(row), trigger, actor);
      return { result: 'sent', logId: row.logId };
    } catch {
      // Already recorded on the row with its reason.
      return { result: 'failed', logId: row.logId };
    }
  };

  /** A person pressing retry starts a new round: fresh key, id and automatic retries. */
  const freshRound = (row: MailLogRecord): MailLogPatch => ({
    idempotencyKey: `${row.logId}/${randomUUID().slice(0, 8)}`,
    messageId: messageIdFor(row.logId, row.sender),
    providerEmailId: null,
    autoRetryCount: 0,
  });

  return {
    /** Replacement for the email provider's `send`. */
    async send(options: MailSendOptions): Promise<MailSendResult | undefined> {
      const context = currentMailContext();
      const sender = options.from ?? defaults.from ?? null;
      const record = newRecord(context, {
        recipients: toList(options.to),
        sender,
        replyTo: options.replyTo ?? defaults.replyTo ?? null,
        attemptStartedAt: now(),
        // Unlabelled emails may carry reset links or one-time codes, even in the subject.
        ...(context
          ? {
              subject: options.subject ?? null,
              bodyHtml: options.html ?? null,
              bodyText: options.text ?? null,
            }
          : {}),
      });
      record.messageId = options.messageId
        ? options.messageId.replace(/^<|>$/g, '')
        : messageIdFor(record.logId, sender);
      record.idempotencyKey = `${record.logId}/1`;

      const logged = await bestEffort(record.logId, 'insert', () => store.insert(record));
      return logged ? attempt(record, options, 'initial') : transport(options);
    },

    /** Records why an email was never attempted. */
    async recordSkipped(
      context: MailContext,
      reasonCode: MailSkipReason,
      recipients = '',
    ): Promise<void> {
      const at = now();
      const record = newRecord(context, {
        mailStatus: 'skipped',
        autoRetry: false,
        recipients,
        reasonCode,
      });
      record.timeline = [{ at: at.toISOString(), type: 'skipped', reasonCode }];
      await bestEffort(record.logId, 'skip', () => store.insert(record));
    },

    async retry(request: MailRetryRequest): Promise<MailRetryOutcome> {
      const row = await store.find(request.logId);
      if (!row) return { result: 'not_found' };
      if (!isRetryable(row)) return { result: 'not_retryable' };
      if (row.mailStatus === 'sending') return { result: 'busy' };

      const recipient = request.recipient?.trim();
      if (recipient && recipient !== row.recipients) {
        const copy: MailLogRecord = {
          ...row,
          logId: newLogId(),
          mailStatus: 'sending',
          recipients: recipient,
          reasonCode: null,
          reasonDetail: null,
          attemptCount: 0,
          attemptStartedAt: now(),
          nextAttemptAt: null,
          lastEventAt: null,
          loggedAt: now(),
          timeline: [],
          retryOf: row.logId,
        };
        const record = { ...copy, ...freshRound(copy) };
        await store.insert(record);
        // The corrected address replaces the pending automatic retry to the wrong one.
        await store.claim({
          logId: row.logId,
          from: ['retrying'],
          patch: { mailStatus: 'failed', nextAttemptAt: null },
        });
        return resend(record, 'manual', request.actor);
      }

      if (DUPLICATE_RISK_STATUSES.includes(row.mailStatus) && !request.confirmed) {
        return { result: 'confirm_required' };
      }
      const claimed = await store.claim({
        logId: row.logId,
        from: [row.mailStatus],
        patch: {
          ...freshRound(row),
          mailStatus: 'sending' as MailStatus,
          reasonCode: null,
          reasonDetail: null,
          attemptStartedAt: now(),
          nextAttemptAt: null,
        },
      });
      return claimed ? resend(claimed, 'manual', request.actor) : { result: 'busy' };
    },

    /** Bulk retry: marks rows due now and lets the retry job send them one by one. */
    async enqueue(logIds: readonly string[], actor?: string): Promise<number> {
      let queued = 0;
      for (const logId of logIds) {
        const row = await store.find(logId);
        if (!row || !isRetryable(row)) continue;
        const claimed = await store.claim({
          logId,
          from: BULK_RETRY_STATUSES,
          patch: { ...freshRound(row), mailStatus: 'retrying', nextAttemptAt: now() },
          entry: { at: now().toISOString(), type: 'queued', ...(actor ? { actor } : {}) },
        });
        if (claimed) queued += 1;
      }
      return queued;
    },

    /** Retry job. Each row is claimed before it is sent, so overlapping runs are safe. */
    async runDue(): Promise<number> {
      const at = now();
      await store.markInterrupted(new Date(at.getTime() - MAIL_INTERRUPTED_AFTER_MS), {
        at: at.toISOString(),
        type: 'interrupted',
        reasonCode: 'interrupted',
      });
      let sent = 0;
      for (;;) {
        const [row] = await store.claimDue(now(), 1);
        if (!row) return sent;
        await resend(row, 'auto');
        sent += 1;
        if (sent >= DUE_PER_RUN) return sent;
      }
    },

    async deleteExpired(): Promise<number> {
      const cutoff = new Date(now().getTime() - MAIL_LOG_RETENTION_DAYS * DAY_MS);
      let total = 0;
      for (;;) {
        const deleted = await store.deleteOlderThan(cutoff, DELETE_BATCH);
        total += deleted;
        if (deleted < DELETE_BATCH) return total;
      }
    },

    applyProviderEvent: store.applyProviderEvent,
  };
};

export type MailLogRuntime = ReturnType<typeof createMailLogRuntime>;
