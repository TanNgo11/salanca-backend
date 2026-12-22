/** Maps Resend webhook events onto a logged email. Pure: the store does the locking. */
import type {
  MailLogRecord,
  MailReasonCode,
  MailStatus,
  MailTimelineEntry,
} from './mail-log.types';

export interface ProviderEvent {
  eventId: string;
  type: string;
  occurredAt: Date;
  providerEmailId?: string;
  messageId?: string;
  detail?: string;
}

/** Resend `data` object, limited to the fields used here. */
export interface ResendWebhookPayload {
  type?: string;
  created_at?: string;
  data?: {
    from?: string;
    email_id?: string;
    message_id?: string;
    bounce?: { message?: string; type?: string; subType?: string; diagnosticCode?: string[] };
    failed?: { reason?: string };
    suppressed?: { message?: string; type?: string };
  };
}

const EVENT_OUTCOMES: Record<string, { status: MailStatus; reasonCode: MailReasonCode | null }> = {
  'email.delivered': { status: 'delivered', reasonCode: null },
  'email.delivery_delayed': { status: 'delayed', reasonCode: 'provider_delayed' },
  'email.bounced': { status: 'bounced', reasonCode: 'provider_bounced' },
  'email.suppressed': { status: 'bounced', reasonCode: 'provider_suppressed' },
  'email.failed': { status: 'failed', reasonCode: 'provider_failed' },
  'email.complained': { status: 'complained', reasonCode: 'provider_complained' },
};

/** Events can arrive late or out of order; a later stage is never overwritten by an earlier one. */
const STATUS_RANK: Record<MailStatus, number> = {
  skipped: 0,
  retrying: 0,
  sending: 0,
  unknown: 0,
  sent: 1,
  delayed: 2,
  delivered: 3,
  failed: 4,
  bounced: 4,
  complained: 5,
};

/** Local failures are not provider verdicts: a provider event about the email outranks them. */
const currentRank = (row: MailLogRecord): number =>
  row.mailStatus === 'failed' && row.reasonCode !== 'provider_failed'
    ? 0
    : STATUS_RANK[row.mailStatus];

const stripBrackets = (value: string | undefined): string | undefined =>
  value?.trim().replace(/^<|>$/g, '') || undefined;

const senderDomain = (address: string | undefined): string | undefined =>
  /@([^\s>@]+)>?\s*$/.exec(address ?? '')?.[1]?.toLowerCase();

/**
 * Resend webhooks cover the whole account, including other projects' domains.
 * An event without a readable sender counts as ours and is matched by its ids.
 */
export const isFromOwnDomain = (
  eventSender: string | undefined,
  ownSender: string | undefined,
): boolean => {
  const eventDomain = senderDomain(eventSender);
  const ownDomain = senderDomain(ownSender);
  return !eventDomain || !ownDomain || eventDomain === ownDomain;
};

export const isTrackedProviderEvent = (type: string | undefined): boolean =>
  Boolean(type && EVENT_OUTCOMES[type]);

export const toProviderEvent = (
  eventId: string,
  payload: ResendWebhookPayload,
  receivedAt: Date,
): ProviderEvent => {
  const { bounce, failed, suppressed } = payload.data ?? {};
  const bounceKind = [bounce?.type, bounce?.subType].filter(Boolean).join(' / ');
  const detail = [
    bounceKind,
    bounce?.message,
    ...(Array.isArray(bounce?.diagnosticCode) ? bounce.diagnosticCode : []),
    failed?.reason,
    suppressed?.message,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);
  const occurredAt = new Date(payload.created_at ?? '');
  return {
    eventId,
    type: payload.type ?? '',
    occurredAt: Number.isNaN(occurredAt.getTime()) ? receivedAt : occurredAt,
    providerEmailId: payload.data?.email_id,
    messageId: stripBrackets(payload.data?.message_id),
    ...(detail ? { detail } : {}),
  };
};

export const decideProviderUpdate = (
  row: MailLogRecord,
  event: ProviderEvent,
): { patch: Partial<Omit<MailLogRecord, 'timeline'>>; entry: MailTimelineEntry } | null => {
  const outcome = EVENT_OUTCOMES[event.type];
  if (!outcome || row.timeline?.some((entry) => entry.eventId === event.eventId)) return null;

  const entry: MailTimelineEntry = {
    at: event.occurredAt.toISOString(),
    type: 'provider',
    ok: outcome.status === 'delivered',
    event: event.type,
    eventId: event.eventId,
    ...(outcome.reasonCode ? { reasonCode: outcome.reasonCode } : {}),
    ...(event.detail ? { detail: event.detail } : {}),
  };
  const patch: Partial<Omit<MailLogRecord, 'timeline'>> = {
    lastEventAt: event.occurredAt,
    ...(event.providerEmailId ? { providerEmailId: event.providerEmailId } : {}),
  };
  if (STATUS_RANK[outcome.status] <= currentRank(row)) return { patch, entry };

  return {
    patch: {
      ...patch,
      mailStatus: outcome.status,
      reasonCode: outcome.reasonCode,
      reasonDetail: event.detail ?? null,
      nextAttemptAt: null,
    },
    entry,
  };
};
