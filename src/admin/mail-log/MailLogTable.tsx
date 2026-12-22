import {
  Button,
  Checkbox,
  Flex,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  Typography,
} from '@strapi/design-system';

import type { ApiMailLogSummary } from '../../api/mail-log/mail-log.types';
import { InformationStatusChip } from '../information-status-chip/InformationStatusChip';
import { informationStatusChipColor } from '../information-status-chip/information-status-chip.helper';
import {
  canBulkRetry,
  formatMailDateTime,
  mailStatusTone,
  showsRowRetry,
  type MailLogTranslate,
} from './mail-log.helper';
import type { MailLogTranslationKey } from './vi';

const COLUMNS: readonly MailLogTranslationKey[] = [
  'column.time',
  'column.kind',
  'column.recipient',
  'column.status',
  'column.reason',
  'column.actions',
];

export interface MailLogTableProps {
  canRetry: boolean;
  emptyLabel: string;
  failed: boolean;
  items: readonly ApiMailLogSummary[];
  onOpen: (logId: string) => void;
  onRetry: (item: ApiMailLogSummary) => void;
  onToggle: (logId: string) => void;
  selected: readonly string[];
  translate: MailLogTranslate;
}

export const MailLogTable = ({
  canRetry,
  emptyLabel,
  failed,
  items,
  onOpen,
  onRetry,
  onToggle,
  selected,
  translate,
}: MailLogTableProps) => (
  <div className="mail-log__table-wrap">
    <Table colCount={COLUMNS.length} rowCount={items.length}>
      <Thead>
        <Tr>
          {COLUMNS.map((key) => (
            <Th key={key}>
              <Typography variant="omega">{translate(key)}</Typography>
            </Th>
          ))}
        </Tr>
      </Thead>
      <Tbody>
        {items.length === 0 ? (
          <Tr>
            <Td colSpan={COLUMNS.length}>
              <div className="mail-log__empty">
                <Typography
                  role={failed ? 'alert' : undefined}
                  textColor={failed ? 'danger600' : 'neutral600'}
                  variant="omega"
                >
                  {emptyLabel}
                </Typography>
              </div>
            </Td>
          </Tr>
        ) : (
          items.map((item) => (
            <Tr key={item.logId}>
              <Td>
                <Flex alignItems="center" gap={3}>
                  {canRetry && canBulkRetry(item) ? (
                    <Checkbox
                      aria-label={translate('select', { recipient: item.recipients })}
                      checked={selected.includes(item.logId)}
                      onCheckedChange={() => onToggle(item.logId)}
                    />
                  ) : null}
                  <Typography variant="omega">{formatMailDateTime(item.loggedAt)}</Typography>
                </Flex>
              </Td>
              <Td>
                <div className="mail-log__kind">
                  <Typography variant="omega">{translate(`kind.${item.kind}`)}</Typography>
                </div>
              </Td>
              <Td>
                <div className="mail-log__recipient">
                  <Typography ellipsis fontWeight="semiBold" title={item.recipients} variant="omega">
                    {item.recipients || '—'}
                  </Typography>
                  <Typography
                    ellipsis
                    textColor="neutral600"
                    title={item.subject ?? undefined}
                    variant="pi"
                  >
                    {item.subject ?? (item.kind === 'system' ? translate('hiddenSubject') : '')}
                  </Typography>
                </div>
              </Td>
              <Td>
                <InformationStatusChip
                  color={informationStatusChipColor(mailStatusTone(item.status))}
                  label={translate(`status.${item.status}`)}
                />
              </Td>
              <Td>
                <div className="mail-log__reason">
                  <Typography variant="omega">
                    {item.reasonCode ? translate(`reason.${item.reasonCode}`) : '—'}
                  </Typography>
                  {item.nextAttemptAt || item.attemptCount > 1 ? (
                    <Typography textColor="neutral600" variant="pi">
                      {item.nextAttemptAt
                        ? translate('nextAttempt', { time: formatMailDateTime(item.nextAttemptAt) })
                        : translate('attempts', { count: item.attemptCount })}
                    </Typography>
                  ) : null}
                </div>
              </Td>
              <Td>
                <Flex gap={2}>
                  <Button onClick={() => onOpen(item.logId)} size="S" variant="tertiary">
                    {translate('openDetail')}
                  </Button>
                  {canRetry && showsRowRetry(item) ? (
                    <Button onClick={() => onRetry(item)} size="S" variant="secondary">
                      {translate('retry')}
                    </Button>
                  ) : null}
                </Flex>
              </Td>
            </Tr>
          ))
        )}
      </Tbody>
    </Table>
  </div>
);
