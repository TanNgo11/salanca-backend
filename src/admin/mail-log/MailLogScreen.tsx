import { useState } from 'react';

import { Button, Flex, Typography } from '@strapi/design-system';
import { Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { useSearchParams } from 'react-router-dom';

import type { ApiMailLogSummary } from '../../api/mail-log/mail-log.types';
import { MAIL_BULK_RETRY_LIMIT } from '../../domain/mail-log/mail-log.types';
import { MailLogDetailModal } from './MailLogDetailModal';
import { MailLogFilters } from './MailLogFilters';
import { MailLogTable } from './MailLogTable';
import { MailRetryDialog } from './MailRetryDialog';
import {
  buildMailLogQuery,
  hasMailLogFilters,
  mailLogPermissions,
  readMailLogFilters,
  type MailLogFilterValues,
} from './mail-log.helper';
import { useMailLogList } from './useMailLogList';
import { useMailLogTranslate } from './useMailLogTranslate';

import './mail-log.css';

const DETAIL_PARAM = 'mail';

interface BulkEnvelope {
  data?: { queued?: number };
}

const MailLogScreen = () => {
  const translate = useMailLogTranslate();
  const { post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC(mailLogPermissions.retry);
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<string[]>([]);
  const [retryItem, setRetryItem] = useState<ApiMailLogSummary | null>(null);

  const canRetry = allowedActions?.canRetry === true;
  const filters = readMailLogFilters(searchParams);
  const { result, loading, failed, reload } = useMailLogList(buildMailLogQuery(filters));
  const pageCount = result?.pageCount ?? 1;

  const onFilterChange = (patch: Partial<MailLogFilterValues>) => {
    setSelected([]);
    setSearchParams(buildMailLogQuery({ ...filters, page: 1, ...patch }));
  };

  const openDetail = (logId: string | null) =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (logId) next.set(DETAIL_PARAM, logId);
      else next.delete(DETAIL_PARAM);
      return next;
    });

  const onToggle = (logId: string) => {
    if (selected.includes(logId)) {
      setSelected(selected.filter((id) => id !== logId));
    } else if (selected.length < MAIL_BULK_RETRY_LIMIT) {
      setSelected([...selected, logId]);
    } else {
      toggleNotification({
        type: 'warning',
        message: translate('bulkLimit', { count: MAIL_BULK_RETRY_LIMIT }),
      });
    }
  };

  const onBulkRetry = async () => {
    try {
      const response = await post<BulkEnvelope>('/mail-log/retry-bulk', { logIds: selected });
      const queued = response?.data?.data?.queued ?? 0;
      toggleNotification({
        type: queued > 0 ? 'success' : 'warning',
        message: queued > 0 ? translate('bulkQueued', { count: queued }) : translate('bulkNone'),
      });
      setSelected([]);
      await reload();
    } catch {
      toggleNotification({ type: 'danger', message: translate('retryDialog.error') });
    }
  };

  const emptyKey = hasMailLogFilters(filters) ? 'emptyFiltered' : 'empty';

  return (
    <Page.Protect permissions={mailLogPermissions.read}>
      <Page.Title>{translate('title')}</Page.Title>
      <Page.Main className="mail-log">
        <Layouts.Header
          primaryAction={
            <Button loading={loading} onClick={() => void reload()} variant="secondary">
              {translate('reload')}
            </Button>
          }
          subtitle={translate('subtitle')}
          title={translate('title')}
        />
        <Layouts.Content>
          {result && !result.deliveryTracking ? (
            <div className="mail-log__notice">
              <Typography variant="omega">{translate('trackingOff')}</Typography>
            </div>
          ) : null}
          <div aria-busy={loading} className="mail-log__card">
            <MailLogFilters
              counts={result?.counts}
              filters={filters}
              onChange={onFilterChange}
              translate={translate}
            />
            {selected.length > 0 ? (
              <div className="mail-log__bulk">
                <Button onClick={() => void onBulkRetry()} size="S">
                  {translate('bulkRetry', { count: selected.length })}
                </Button>
              </div>
            ) : null}
            {result || failed ? (
              <MailLogTable
                canRetry={canRetry}
                emptyLabel={translate(failed ? 'loadFailed' : emptyKey)}
                failed={failed}
                items={failed ? [] : (result?.items ?? [])}
                onOpen={openDetail}
                onRetry={setRetryItem}
                onToggle={onToggle}
                selected={selected}
                translate={translate}
              />
            ) : null}
          </div>

          {pageCount > 1 ? (
            <Flex alignItems="center" gap={3} justifyContent="flex-end" paddingTop={4}>
              <Typography textColor="neutral600" variant="omega">
                {translate('pagination.summary', {
                  page: filters.page,
                  pageCount,
                  total: result?.total ?? 0,
                })}
              </Typography>
              <Button
                disabled={filters.page <= 1 || loading}
                onClick={() => onFilterChange({ page: filters.page - 1 })}
                size="S"
                variant="secondary"
              >
                {translate('pagination.prev')}
              </Button>
              <Button
                disabled={filters.page >= pageCount || loading}
                onClick={() => onFilterChange({ page: filters.page + 1 })}
                size="S"
                variant="secondary"
              >
                {translate('pagination.next')}
              </Button>
            </Flex>
          ) : null}
        </Layouts.Content>
        <MailLogDetailModal
          canRetry={canRetry}
          logId={searchParams.get(DETAIL_PARAM)}
          onClose={() => openDetail(null)}
          onOpen={openDetail}
          onRetry={(detail) => {
            openDetail(null);
            setRetryItem(detail);
          }}
          translate={translate}
        />
        {retryItem ? (
          <MailRetryDialog
            item={retryItem}
            key={retryItem.logId}
            onClose={() => setRetryItem(null)}
            onDone={() => {
              setRetryItem(null);
              void reload();
            }}
            translate={translate}
          />
        ) : null}
      </Page.Main>
    </Page.Protect>
  );
};

export default MailLogScreen;
