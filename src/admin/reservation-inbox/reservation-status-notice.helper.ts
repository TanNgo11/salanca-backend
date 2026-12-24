import type { IntlShape } from 'react-intl';

import { formatReservationInboxMessage, reservationStatusChipKey } from './reservation-inbox.helper';
import { ReservationInboxTranslationKey, type ReservationStatus } from './reservation-inbox.types';

/** Tells staff whose request moved and where to find it now. */
export const formatReservationStatusNotice = (
  intl: IntlShape,
  guestName: string | undefined,
  status: ReservationStatus,
): string =>
  formatReservationInboxMessage(intl, ReservationInboxTranslationKey.StatusChanged, {
    name:
      guestName?.trim() ||
      formatReservationInboxMessage(intl, ReservationInboxTranslationKey.StatusChangedUnnamed),
    status: formatReservationInboxMessage(intl, reservationStatusChipKey[status]),
  });
