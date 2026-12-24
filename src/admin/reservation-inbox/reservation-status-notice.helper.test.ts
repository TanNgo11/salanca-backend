import { createIntl } from 'react-intl';
import { describe, expect, it } from 'vitest';

import { RESERVATION_STATUSES } from './reservation-inbox.types';
import { formatReservationStatusNotice } from './reservation-status-notice.helper';

const intl = createIntl({ locale: 'vi', onError: () => {} });

describe('formatReservationStatusNotice', () => {
  it('names the guest and the new status', () => {
    expect(formatReservationStatusNotice(intl, 'Nguyen Van A', 'archived')).toBe(
      'Đơn của Nguyen Van A đã chuyển sang mục “Lưu trữ”.',
    );
  });

  it('keeps unusual guest names as plain text', () => {
    const oddName = "O'Brien {status} <b>x</b>";
    expect(formatReservationStatusNotice(intl, oddName, 'cancelled')).toBe(
      "Đơn của O'Brien {status} <b>x</b> đã chuyển sang mục “Đã huỷ”.",
    );
  });

  it('still reads well when the name is not known', () => {
    const expected = 'Đơn của khách đã chuyển sang mục “Đã xác nhận”.';
    expect(formatReservationStatusNotice(intl, ' ', 'confirmed')).toBe(expected);
    expect(formatReservationStatusNotice(intl, undefined, 'confirmed')).toBe(expected);
  });

  it('gives every status its own message', () => {
    const notices = RESERVATION_STATUSES.map((status) =>
      formatReservationStatusNotice(intl, 'Nguyen Van A', status),
    );
    expect(new Set(notices).size).toBe(RESERVATION_STATUSES.length);
  });
});
