import { useEffect, useRef, useState } from 'react';

import { useFetchClient } from '@strapi/strapi/admin';

import type { ApiMailLogDetail } from '../../api/mail-log/mail-log.types';

interface DetailEnvelope {
  data?: ApiMailLogDetail;
}

interface DetailState {
  detail: ApiMailLogDetail | null;
  failed: boolean;
}

const EMPTY: DetailState = { detail: null, failed: false };

export const useMailLogDetail = (logId: string | null): DetailState => {
  const { get } = useFetchClient();
  const getRef = useRef(get);
  getRef.current = get;
  const [state, setState] = useState<DetailState>(EMPTY);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setState(EMPTY);
      if (!logId) return;
      try {
        const response = await getRef.current<DetailEnvelope>(
          `/mail-log/${encodeURIComponent(logId)}`,
        );
        const detail = response?.data?.data ?? null;
        if (active) setState({ detail, failed: !detail });
      } catch {
        if (active) setState({ detail: null, failed: true });
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [logId]);

  return state;
};
