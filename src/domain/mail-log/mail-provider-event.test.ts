import { describe, expect, it } from 'vitest';

import type { MailLogRecord, MailStatus } from './mail-log.types';
import { decideProviderUpdate, toProviderEvent } from './mail-provider-event';

const now = new Date('2026-12-22T03:00:00.000Z');
const row = (mailStatus: MailStatus, patch: Partial<MailLogRecord> = {}): MailLogRecord =>
  ({ mailStatus, reasonCode: null, timeline: [], ...patch }) as MailLogRecord;
const event = (type: string, eventId = 'msg_1') =>
  toProviderEvent(eventId, { type, created_at: now.toISOString(), data: { email_id: 'e1' } }, now);

describe('provider events', () => {
  it('marks a sent email as delivered', () => {
    expect(decideProviderUpdate(row('sent'), event('email.delivered'))?.patch).toMatchObject({
      mailStatus: 'delivered',
      providerEmailId: 'e1',
      reasonCode: null,
    });
  });

  it('records a late delay without undoing the delivery', () => {
    const update = decideProviderUpdate(row('delivered'), event('email.delivery_delayed'));
    expect(update?.patch.mailStatus).toBeUndefined();
    expect(update?.entry.event).toBe('email.delivery_delayed');
  });

  it('lets a delivery win over an attempt we wrongly saw as failed', () => {
    const failed = row('failed', { reasonCode: 'timeout' });
    expect(decideProviderUpdate(failed, event('email.delivered'))?.patch.mailStatus).toBe('delivered');
    const byProvider = row('failed', { reasonCode: 'provider_failed' });
    expect(decideProviderUpdate(byProvider, event('email.delivered'))?.patch.mailStatus).toBeUndefined();
  });

  it('ignores a repeated event', () => {
    const seen = row('sent', { timeline: [{ at: '', type: 'provider', eventId: 'msg_1' }] });
    expect(decideProviderUpdate(seen, event('email.bounced'))).toBeNull();
  });

  it('keeps the bounce reason and strips the message id brackets', () => {
    const bounced = toProviderEvent(
      'msg_2',
      {
        type: 'email.bounced',
        data: {
          message_id: '<abc@example.com>',
          bounce: { type: 'Permanent', subType: 'General', message: 'No mailbox', diagnosticCode: ['smtp; 550'] },
        },
      },
      now,
    );
    expect(bounced).toMatchObject({
      messageId: 'abc@example.com',
      detail: 'Permanent / General\nNo mailbox\nsmtp; 550',
      occurredAt: now,
    });
  });
});
