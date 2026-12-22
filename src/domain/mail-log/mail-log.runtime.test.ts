import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withMailContext, type MailContext } from './mail-context';
import { createMailLogRuntime } from './mail-log.runtime';
import type { MailLogStore } from './mail-log.store';
import type { MailLogRecord, MailSendOptions, MailSendResult } from './mail-log.types';

const START = new Date('2026-12-22T03:00:00.000Z');
const guestMail: MailContext = {
  mailKind: 'reservation-confirmed',
  relatedUid: 'api::reservation-request.reservation-request',
  relatedDocumentId: 'doc1',
  autoRetry: true,
};
const message: MailSendOptions = {
  to: 'guest@example.com',
  subject: 'Your table',
  text: 'Hello',
  html: '<p>Hello</p>',
};

/** Same rules as the PostgreSQL store, on an array. */
const memoryStore = (rows: MailLogRecord[]) => {
  const store: MailLogStore = {
    insert: async (record) => void rows.push({ ...record }),
    finishAttempt: async (logId, { mailStatus, ...patch }, entry) => {
      const row = rows.find((candidate) => candidate.logId === logId);
      if (!row) return;
      Object.assign(row, patch, { timeline: [...row.timeline, entry] });
      if (mailStatus && row.mailStatus === 'sending') row.mailStatus = mailStatus;
    },
    find: async (logId) => {
      const row = rows.find((candidate) => candidate.logId === logId);
      return row ? { ...row } : null;
    },
    claim: async ({ logId, from, patch, entry }) => {
      const row = rows.find((c) => c.logId === logId && from.includes(c.mailStatus));
      if (!row) return null;
      Object.assign(row, patch, entry ? { timeline: [...row.timeline, entry] } : {});
      return { ...row };
    },
    claimDue: async (now, limit) => {
      const due = rows
        .filter((r) => r.mailStatus === 'retrying' && r.nextAttemptAt && r.nextAttemptAt <= now)
        .slice(0, limit);
      due.forEach((row) => Object.assign(row, { mailStatus: 'sending', nextAttemptAt: null }));
      return due.map((row) => ({ ...row }));
    },
    markInterrupted: async () => 0,
    applyProviderEvent: async () => 'unmatched',
    deleteOlderThan: async () => 0,
  };
  return store;
};

const networkError = () => Object.assign(new Error('refused'), { code: 'ESOCKET' });
const rejectedError = () =>
  Object.assign(new Error('Message failed'), {
    code: 'EMESSAGE',
    responseCode: 550,
    response: '550 The domain is not verified',
  });

describe('mail log runtime', () => {
  let rows: MailLogRecord[];
  let clock: Date;
  const transport = vi.fn<(options: MailSendOptions) => Promise<MailSendResult>>();
  const log = { info: vi.fn(), error: vi.fn() };
  const build = (overrides: Partial<MailLogStore> = {}) =>
    createMailLogRuntime({
      store: { ...memoryStore(rows), ...overrides },
      transport,
      log,
      defaults: { from: 'Salanca <no-reply@example.com>' },
      now: () => clock,
    });
  const sendGuest = (runtime: ReturnType<typeof build>) =>
    withMailContext(guestMail, () => runtime.send(message));

  beforeEach(() => {
    rows = [];
    clock = new Date(START);
    vi.clearAllMocks();
    transport.mockReset();
    transport.mockResolvedValue({ response: '250 ok', accepted: ['guest@example.com'] });
  });

  it('stores a labelled email with its content and the server reply', async () => {
    await sendGuest(build());
    expect(rows[0]).toMatchObject({
      mailKind: 'reservation-confirmed',
      mailStatus: 'sent',
      recipients: 'guest@example.com',
      subject: 'Your table',
      bodyHtml: '<p>Hello</p>',
      relatedDocumentId: 'doc1',
      attemptCount: 1,
    });
    expect(rows[0]?.timeline[0]).toMatchObject({ ok: true, trigger: 'initial', detail: '250 ok' });
  });

  it('reads the Resend email id from the reply', async () => {
    transport.mockResolvedValue({ response: '250 4ef9a417-02e9-4d39-ad75-9611e0fcc33c' });
    await sendGuest(build());
    expect(rows[0]?.providerEmailId).toBe('4ef9a417-02e9-4d39-ad75-9611e0fcc33c');
  });

  it('never stores the subject or body of an unlabelled email', async () => {
    await build().send({ ...message, subject: 'Your code is 123456' });
    expect(rows[0]).toMatchObject({
      mailKind: 'system',
      subject: null,
      bodyHtml: null,
      bodyText: null,
      autoRetry: false,
    });
    expect(JSON.stringify(rows)).not.toContain('123456');
  });

  it('still sends when the log cannot be written', async () => {
    const insert = vi.fn().mockRejectedValue(Object.assign(new Error('down'), { code: '57P01' }));
    await expect(sendGuest(build({ insert }))).resolves.toMatchObject({ response: '250 ok' });
    expect(transport).toHaveBeenCalledWith(message);
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('guest@example.com');
  });

  it('reports success when only the final log write fails', async () => {
    const finishAttempt = vi.fn().mockRejectedValue(new Error('down'));
    await expect(sendGuest(build({ finishAttempt }))).resolves.toMatchObject({ response: '250 ok' });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('rethrows the original error and keeps a permanent failure out of the retry job', async () => {
    const error = rejectedError();
    transport.mockRejectedValue(error);
    await expect(sendGuest(build())).rejects.toBe(error);
    expect(rows[0]).toMatchObject({
      mailStatus: 'failed',
      reasonCode: 'sender_rejected',
      reasonDetail: '550 The domain is not verified',
      nextAttemptAt: null,
    });
  });

  it('retries a temporary failure after 1, 5 and 25 minutes, then gives up', async () => {
    transport.mockRejectedValue(networkError());
    const runtime = build();
    await sendGuest(runtime).catch(() => undefined);
    const waits: number[] = [];
    while (rows[0]?.mailStatus === 'retrying') {
      const next = rows[0].nextAttemptAt as Date;
      waits.push((next.getTime() - clock.getTime()) / 60_000);
      clock = next;
      await runtime.runDue();
    }
    expect(waits).toEqual([1, 5, 25]);
    expect(rows[0]).toMatchObject({ mailStatus: 'failed', attemptCount: 4 });
    const keys = transport.mock.calls.map(([o]) => o.headers?.['Resend-Idempotency-Key']);
    expect(new Set(keys).size).toBe(1);
  });

  it('does not schedule a retry for a test email', async () => {
    transport.mockRejectedValue(networkError());
    await withMailContext({ mailKind: 'test', autoRetry: false }, () => build().send(message)).catch(
      () => undefined,
    );
    expect(rows[0]?.mailStatus).toBe('failed');
  });

  it('resends the stored content with a new key when a person presses retry', async () => {
    transport.mockRejectedValueOnce(rejectedError());
    const runtime = build();
    await sendGuest(runtime).catch(() => undefined);
    const logId = rows[0]?.logId ?? '';
    await expect(runtime.retry({ logId, confirmed: false, actor: 'Lan' })).resolves.toEqual({
      result: 'sent',
      logId,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mailStatus: 'sent', attemptCount: 2, reasonCode: null });
    expect(rows[0]?.timeline[1]).toMatchObject({ trigger: 'manual', actor: 'Lan', ok: true });
    const [first, second] = transport.mock.calls.map(([options]) => options);
    expect(second).toMatchObject({ html: '<p>Hello</p>', to: 'guest@example.com' });
    expect(second?.headers).not.toEqual(first?.headers);
  });

  it('logs a corrected address as a new linked email', async () => {
    transport.mockRejectedValueOnce(networkError());
    const runtime = build();
    await sendGuest(runtime).catch(() => undefined);
    const logId = rows[0]?.logId ?? '';
    await runtime.retry({ logId, recipient: 'right@example.com', confirmed: false });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ mailStatus: 'failed', nextAttemptAt: null });
    expect(rows[1]).toMatchObject({
      mailStatus: 'sent',
      recipients: 'right@example.com',
      retryOf: logId,
      attemptCount: 1,
    });
  });

  it('asks before sending a delivered email twice', async () => {
    const runtime = build();
    await sendGuest(runtime);
    const logId = rows[0]?.logId ?? '';
    await expect(runtime.retry({ logId, confirmed: false })).resolves.toEqual({
      result: 'confirm_required',
    });
    expect(transport).toHaveBeenCalledTimes(1);
    await expect(runtime.retry({ logId, confirmed: true })).resolves.toMatchObject({
      result: 'sent',
    });
  });

  it('refuses to resend an email whose content was not stored or that is being sent', async () => {
    const runtime = build();
    await runtime.send(message);
    await sendGuest(runtime);
    const [system, guest] = rows;
    if (guest) guest.mailStatus = 'sending';
    await expect(
      runtime.retry({ logId: system?.logId ?? '', confirmed: true }),
    ).resolves.toEqual({ result: 'not_retryable' });
    await expect(runtime.retry({ logId: guest?.logId ?? '', confirmed: true })).resolves.toEqual({
      result: 'busy',
    });
  });

  it('queues only failed emails in a bulk retry', async () => {
    transport.mockRejectedValueOnce(rejectedError());
    const runtime = build();
    await sendGuest(runtime).catch(() => undefined);
    await sendGuest(runtime);
    await expect(runtime.enqueue(rows.map((row) => row.logId), 'Lan')).resolves.toBe(1);
    await expect(runtime.runDue()).resolves.toBe(1);
    expect(rows.map((row) => row.mailStatus)).toEqual(['sent', 'sent']);
  });

  it('records why an email was skipped', async () => {
    await build().recordSkipped(guestMail, 'no_recipient_email');
    expect(rows[0]).toMatchObject({
      mailStatus: 'skipped',
      reasonCode: 'no_recipient_email',
      relatedDocumentId: 'doc1',
    });
  });
});
