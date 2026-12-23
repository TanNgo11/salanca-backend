/** Sent to the guest when staff confirm the table in the reservation inbox. */
import { paragraph } from '../email-layout/email-layout';
import type { FormLeadEmailMessage } from './form-lead-notify';
import { renderGuestEmail, type ReservationGuestEmailInput } from './reservation-guest-email';

const copy = {
  vi: {
    subject: (brand: string) => `${brand} đã xác nhận đặt bàn của bạn`,
    title: 'Bàn của bạn đã được xác nhận',
    ready: (brand: string) =>
      `Cảm ơn bạn đã chọn ${brand}. Nhà hàng đã giữ bàn cho bạn, hẹn gặp bạn!`,
  },
  en: {
    subject: (brand: string) => `${brand} confirmed your reservation`,
    title: 'Your table is confirmed',
    ready: (brand: string) =>
      `Thank you for choosing ${brand}. We have your table ready and look forward to welcoming you.`,
  },
} as const;

export function buildReservationConfirmedEmail(
  input: ReservationGuestEmailInput,
): FormLeadEmailMessage {
  const t = copy[input.locale];
  const brand = input.restaurant.brandName;
  const ready = t.ready(brand);

  return renderGuestEmail(input, {
    subject: t.subject(brand),
    title: t.title,
    lines: [ready],
    html: paragraph(ready),
  });
}
