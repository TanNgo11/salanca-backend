/**
 * Receipt sent to the guest after a public reservation request. It confirms
 * receipt only: staff still call to confirm the table, so the copy must never
 * read as a booking confirmation.
 */
import { notice, paragraph } from '../email-layout/email-layout';
import type { FormLeadEmailMessage } from './form-lead-notify';
import { renderGuestEmail, type ReservationGuestEmailInput } from './reservation-guest-email';

const copy = {
  vi: {
    subject: (brand: string) => `${brand} đã nhận yêu cầu đặt bàn của bạn`,
    title: 'Đã nhận yêu cầu đặt bàn',
    thanks: (brand: string) => `Cảm ơn bạn đã chọn ${brand}.`,
    pending: (phone: string) =>
      `Đây chưa phải xác nhận giữ bàn. Nhân viên sẽ gọi số ${phone} để xác nhận với bạn.`,
  },
  en: {
    subject: (brand: string) => `${brand} received your reservation request`,
    title: 'We received your request',
    thanks: (brand: string) => `Thank you for choosing ${brand}.`,
    pending: (phone: string) =>
      `This is not yet a confirmed booking. Our team will call ${phone} to confirm.`,
  },
} as const;

export function buildReservationConfirmationEmail(
  input: ReservationGuestEmailInput,
): FormLeadEmailMessage {
  const t = copy[input.locale];
  const brand = input.restaurant.brandName;
  const thanks = t.thanks(brand);
  const pending = t.pending(input.phone);

  return renderGuestEmail(input, {
    subject: t.subject(brand),
    title: t.title,
    lines: [thanks, pending],
    html: paragraph(thanks) + notice(pending),
  });
}
