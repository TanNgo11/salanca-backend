import { useCallback, useEffect, useRef, useState } from 'react';

import { useFetchClient } from '@strapi/strapi/admin';

import type { ApiMailLogListResult } from '../../api/mail-log/mail-log.types';

interface ListEnvelope {
  data?: ApiMailLogListResult;
}

interface ListState {
  result: ApiMailLogListResult | null;
  loading: boolean;
  failed: boolean;
}

export interface UseMailLogList extends ListState {
  reload(): Promise<void>;
}

export const useMailLogList = (query: string): UseMailLogList => {
  const { get } = useFetchClient();
  // `get` changes identity on every render; the request depends on the query only.
  const getRef = useRef(get);
  getRef.current = get;
  const requestSeq = useRef(0);
  const [state, setState] = useState<ListState>({ result: null, loading: true, failed: false });

  const reload = useCallback(async () => {
    const seq = ++requestSeq.current;
    setState((current) => ({ ...current, loading: true }));
    try {
      const response = await getRef.current<ListEnvelope>(`/mail-log?${query}`);
      if (seq === requestSeq.current) {
        setState({ result: response?.data?.data ?? null, loading: false, failed: false });
      }
    } catch {
      if (seq === requestSeq.current) {
        setState((current) => ({ ...current, loading: false, failed: true }));
      }
    }
  }, [query]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...state, reload };
};
