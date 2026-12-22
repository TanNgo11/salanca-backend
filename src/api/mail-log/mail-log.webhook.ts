/** `POST /webhooks/resend`: delivery results from Resend. Off until RESEND_WEBHOOK_SECRET is set. */
import type { Core } from '@strapi/strapi';

import { getMailLogRuntime } from '../../domain/mail-log/install-mail-log';
import { errorCodeOf } from '../../domain/mail-log/mail-log.runtime';
import {
  isFromOwnDomain,
  isTrackedProviderEvent,
  toProviderEvent,
  type ResendWebhookPayload,
} from '../../domain/mail-log/mail-provider-event';
import { isValidResendWebhook } from '../../domain/mail-log/resend-webhook';

const UNPARSED_BODY = Symbol.for('unparsedBody');
/** A result can beat our own "sent" write; younger unmatched events are sent back for a retry. */
const MATCH_GRACE_MS = 2 * 60_000;

type WebhookBody = ResendWebhookPayload & { [UNPARSED_BODY]?: string };

export interface ResendWebhookContext {
  status: number;
  body?: { received: boolean };
  request: { body?: WebhookBody };
  get(header: string): string;
}

export const createResendWebhookHandler =
  (strapi: Core.Strapi) =>
  async (context: ResendWebhookContext): Promise<void> => {
    const reply = (status: number): void => {
      context.status = status;
      context.body = { received: status === 200 };
    };

    const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
    const runtime = getMailLogRuntime(strapi);
    if (!secret || !runtime) return reply(404);

    const now = new Date();
    const eventId = context.get('svix-id');
    const payload = context.request.body;
    const valid = isValidResendWebhook(
      secret,
      { id: eventId, timestamp: context.get('svix-timestamp'), signature: context.get('svix-signature') },
      payload?.[UNPARSED_BODY] ?? '',
      now,
    );
    if (!valid || !payload) return reply(401);
    if (!isTrackedProviderEvent(payload.type)) return reply(200);
    if (!isFromOwnDomain(payload.data?.from, process.env.EMAIL_FROM_ADDRESS)) return reply(200);

    const event = toProviderEvent(eventId, payload, now);
    let outcome: 'applied' | 'duplicate' | 'unmatched';
    try {
      outcome = await runtime.applyProviderEvent(event);
    } catch (error) {
      strapi.log.error('mail webhook event failed', { code: errorCodeOf(error as Error), eventId });
      return reply(503);
    }
    if (outcome !== 'unmatched') return reply(200);

    strapi.log.warn('mail webhook event matched no logged email', { event: event.type, eventId });
    return reply(now.getTime() - event.occurredAt.getTime() < MATCH_GRACE_MS ? 503 : 200);
  };
