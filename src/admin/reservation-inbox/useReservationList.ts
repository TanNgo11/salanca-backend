import { useCallback, useEffect, useRef, useState } from 'react';

import { useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useIntl } from 'react-intl';

import { buildReservationListQuery, type ReservationListFilters } from './reservation-inbox.helper';
import type { ApiReservationListResult, ReservationStatus } from './reservation-inbox.types';
import { formatReservationStatusNotice } from './reservation-status-notice.helper';

const LIST_PATH = '/reservation-inbox/list';

interface ListEnvelope {
  data?: ApiReservationListResult;
}

export interface UseReservationList {
  result: ApiReservationListResult | null;
  loading: boolean;
  failed: boolean;
  reload(): Promise<void>;
  setStatus(documentId: string, status: ReservationStatus): Promise<boolean>;
  setNote(documentId: string, note: string): Promise<boolean>;
}

/**
 * Filtered, paginated reservation requests for the inbox screen. `refreshKey`
 * lets the caller force a reload when a live event arrives.
 */
export const useReservationList = (
  filters: ReservationListFilters,
  refreshKey: number,
): UseReservationList => {
  const { get, post } = useFetchClient();
  const clientRef = useRef({ get, post });
  clientRef.current = { get, post };

  const [result, setResult] = useState<ApiReservationListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requestSeq = useRef(0);
  // Kept after a row leaves the list: the open detail window can still change it.
  const guestNamesRef = useRef(new Map<string, string>());

  const intl = useIntl();
  const { toggleNotification } = useNotification();
  const showStatusNotice = (documentId: string, status: ReservationStatus): void =>
    toggleNotification({
      type: 'success',
      message: formatReservationStatusNotice(
        intl,
        guestNamesRef.current?.get(documentId),
        status,
      ),
    });
  const showStatusNoticeRef = useRef(showStatusNotice);
  showStatusNoticeRef.current = showStatusNotice;

  const query = buildReservationListQuery(filters);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const response = await clientRef.current.get(`${LIST_PATH}?${query}`);
      if (seq !== requestSeq.current) {
        return;
      }
      const nextResult = (response?.data as ListEnvelope | null)?.data ?? null;
      nextResult?.items?.forEach((item) =>
        guestNamesRef.current?.set(item?.documentId, item?.fullName),
      );
      setResult(nextResult);
      setFailed(false);
    } catch {
      if (seq === requestSeq.current) {
        setFailed(true);
      }
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
      }
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const setStatus = useCallback(
    async (documentId: string, status: ReservationStatus): Promise<boolean> => {
      try {
        await clientRef.current.post(
          `/reservation-inbox/${encodeURIComponent(documentId)}/status`,
          { status },
        );
        // Before the reload: the row leaves the current tab once it lands.
        showStatusNoticeRef.current(documentId, status);
        await load();
        return true;
      } catch {
        return false;
      }
    },
    [load],
  );

  const setNote = useCallback(async (documentId: string, note: string): Promise<boolean> => {
    try {
      await clientRef.current.post(
        `/reservation-inbox/${encodeURIComponent(documentId)}/note`,
        { note },
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  return { result, loading, failed, reload: load, setStatus, setNote };
};
