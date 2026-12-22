/**
 * Best-effort guest receipt after a public reservation create, and the
 * "table confirmed" email when staff confirm it in the reservation inbox.
 * Always on when SMTP is configured (EMAIL_SMTP_HOST) and the guest left an email.
 * Never throws; never logs the guest's address.
 */
import type { Core } from '@strapi/strapi';

import { recordSkippedMail } from '../mail-log/install-mail-log';
import { withMailContext, type MailContext } from '../mail-log/mail-context';
import { formatNotifyErrorCode, type FormLeadEmailMessage } from './form-lead-notify';
import {
  buildReservationConfirmationEmail,
  type ReservationConfirmationInput,
} from './reservation-confirmation-email';
import { buildReservationConfirmedEmail } from './reservation-confirmed-email';
import { resolveIntentionalEmailSend } from './send-form-lead-notify';

export type ReservationConfirmationRequest = {
  documentId: string;
  email?: string;
  locale: 'vi' | 'en';
  fullName: string;
  phone: string;
  preferredDate: string;
  preferredTime: string;
  guestCount: number;
};

const GLOBAL_SETTING_UID = 'api::global-setting.global-setting' as const;
const FALLBACK_BRAND = 'Salanca';

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

async function loadRestaurantFacts(strapi: Core.Strapi, locale: 'vi' | 'en') {
  const row = (await strapi.documents(GLOBAL_SETTING_UID).findFirst({
    locale,
    status: 'published',
    fields: ['brandName', 'hotline', 'address'],
  })) as { brandName?: unknown; hotline?: unknown; address?: unknown } | null;

  return {
    brandName: text(row?.brandName) ?? FALLBACK_BRAND,
    hotline: text(row?.hotline),
    address: text(row?.address),
  };
}

async function sendGuestEmail(
  strapi: Core.Strapi,
  request: ReservationConfirmationRequest,
  build: (input: ReservationConfirmationInput) => FormLeadEmailMessage,
  logLabel: string,
  mailKind: 'reservation-received' | 'reservation-confirmed',
): Promise<void> {
  const mail: MailContext = {
    mailKind,
    relatedUid: 'api::reservation-request.reservation-request',
    relatedDocumentId: request.documentId,
    autoRetry: true,
  };
  try {
    if (!request.email) {
      await recordSkippedMail(strapi, mail, 'no_recipient_email');
      return;
    }
    const send = resolveIntentionalEmailSend(strapi);
    if (!send) {
      await recordSkippedMail(strapi, mail, 'smtp_not_configured', request.email);
      return;
    }

    const restaurant = await loadRestaurantFacts(strapi, request.locale);
    const message = build({ ...request, restaurant });
    const to = request.email;
    await withMailContext(mail, () => send({ to, ...message }));
    strapi.log.info(`${logLabel} sent`, { documentId: request.documentId });
  } catch (error: unknown) {
    strapi.log.error(`${logLabel} failed`, {
      documentId: request.documentId,
      code: formatNotifyErrorCode(error),
    });
  }
}

export async function sendReservationConfirmation(
  strapi: Core.Strapi,
  request: ReservationConfirmationRequest,
): Promise<void> {
  await sendGuestEmail(strapi, request, buildReservationConfirmationEmail, 'reservation confirmation', 'reservation-received');
}

/** Fire-and-forget so SMTP latency never delays the public 201. */
export function scheduleReservationConfirmation(
  strapi: Core.Strapi,
  request: ReservationConfirmationRequest,
): void {
  void sendReservationConfirmation(strapi, request);
}

export async function sendReservationConfirmedEmail(
  strapi: Core.Strapi,
  request: ReservationConfirmationRequest,
): Promise<void> {
  await sendGuestEmail(strapi, request, buildReservationConfirmedEmail, 'reservation confirmed email', 'reservation-confirmed');
}

export function scheduleReservationConfirmedEmail(
  strapi: Core.Strapi,
  request: ReservationConfirmationRequest,
): void {
  void sendReservationConfirmedEmail(strapi, request);
}
