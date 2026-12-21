import type { FormLeadEmailMessage } from './form-lead-notify';
import {
  formatDate,
  toGuestEmailMessage,
  type ReservationConfirmationInput,
} from './reservation-confirmation-email';

const copy = {
  vi: {
    subject: (brand: string) => `${brand} đã xác nhận đặt bàn của bạn`,
    greeting: (name: string) => `Xin chào ${name},`,
    confirmed: (brand: string) => `${brand} đã xác nhận giữ bàn cho bạn:`,
    visit: (date: string, time: string, guests: number) => `${date} lúc ${time} · ${guests} khách`,
    change: 'Cần đổi hoặc huỷ, bạn chỉ cần trả lời email này hoặc gọi cho nhà hàng.',
    hotline: 'Hotline',
    address: 'Địa chỉ',
    signOff: (brand: string) => `Hẹn gặp bạn tại ${brand}.`,
  },
  en: {
    subject: (brand: string) => `${brand} confirmed your reservation`,
    greeting: (name: string) => `Hello ${name},`,
    confirmed: (brand: string) => `${brand} has confirmed your table:`,
    visit: (date: string, time: string, guests: number) =>
      `${date} at ${time} · ${guests} ${guests === 1 ? 'guest' : 'guests'}`,
    change: 'To change or cancel, reply to this email or call the restaurant.',
    hotline: 'Hotline',
    address: 'Address',
    signOff: (brand: string) => `We look forward to welcoming you at ${brand}.`,
  },
} as const;

export function buildReservationConfirmedEmail(
  input: ReservationConfirmationInput,
): FormLeadEmailMessage {
  const t = copy[input.locale];
  const brand = input.restaurant.brandName;

  return toGuestEmailMessage(t.subject(brand), [
    t.greeting(input.fullName),
    '',
    t.confirmed(brand),
    t.visit(formatDate(input.preferredDate), input.preferredTime, input.guestCount),
    '',
    t.change,
    '',
    ...(input.restaurant.hotline ? [`${t.hotline}: ${input.restaurant.hotline}`] : []),
    ...(input.restaurant.address ? [`${t.address}: ${input.restaurant.address}`] : []),
    t.signOff(brand),
  ]);
}
