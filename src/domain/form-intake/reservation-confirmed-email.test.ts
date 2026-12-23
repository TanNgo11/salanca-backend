import { describe, expect, it } from 'vitest';

import { buildReservationConfirmedEmail } from './reservation-confirmed-email';

const base = {
  fullName: 'Nguyễn Văn An',
  phone: '0901234567',
  preferredDate: '2030-06-15',
  preferredTime: '19:00',
  guestCount: 4,
  restaurant: {
    brandName: 'Salanca Brazil',
    hotline: '0989 561 159',
    address: '49 Phan Bội Châu, Cửa Nam, Hà Nội',
  },
};

describe('reservation confirmed email', () => {
  it('writes Vietnamese for VI requests and says the table is confirmed', () => {
    const email = buildReservationConfirmedEmail({ ...base, locale: 'vi' });
    expect(email.subject).toBe('Salanca Brazil đã xác nhận đặt bàn của bạn');
    expect(email.text).toContain('Bàn của bạn đã được xác nhận');
    expect(email.text).toContain('19:00, 15/06/2030');
    expect(email.text).toContain('4 khách');
    expect(email.text).toContain('Hotline: 0989 561 159');
    expect(email.text).not.toContain('chưa phải xác nhận');
    expect(email.html).toContain('Nguyễn Văn An');
    expect(email.html).toContain('Bàn của bạn đã được xác nhận');
    expect(email.html).not.toContain('chưa phải xác nhận');
  });

  it('writes English for EN requests', () => {
    const email = buildReservationConfirmedEmail({ ...base, locale: 'en', guestCount: 1 });
    expect(email.subject).toBe('Salanca Brazil confirmed your reservation');
    expect(email.text).toContain('19:00, 15/06/2030');
    expect(email.text).toContain('1 guest');
    expect(email.text).not.toContain('1 guests');
    expect(email.text).not.toContain('not yet a confirmed booking');
  });

  it('omits the hotline and address lines when the CMS has none', () => {
    const email = buildReservationConfirmedEmail({
      ...base,
      locale: 'vi',
      restaurant: { brandName: 'Salanca Brazil' },
    });
    expect(email.text).not.toContain('Hotline');
    expect(email.text).not.toContain('Địa chỉ');
  });

  it('escapes HTML in the guest name', () => {
    const email = buildReservationConfirmedEmail({
      ...base,
      locale: 'vi',
      fullName: '<script>x</script>',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });
});
