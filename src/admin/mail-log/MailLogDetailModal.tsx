import type { ReactNode } from 'react';

import { Button, Flex, LinkButton, Loader, Modal, Typography } from '@strapi/design-system';
import { Link as RouterLink } from 'react-router-dom';

import type { ApiMailLogDetail } from '../../api/mail-log/mail-log.types';
import { InformationStatusChip } from '../information-status-chip/InformationStatusChip';
import { informationStatusChipColor } from '../information-status-chip/information-status-chip.helper';
import { MailLogTimeline } from './MailLogTimeline';
import {
  formatMailDateTime,
  mailStatusTone,
  relatedEntryLink,
  type MailLogTranslate,
} from './mail-log.helper';
import { useMailLogDetail } from './useMailLogDetail';

const Fact = ({ label, value }: { label: string; value: ReactNode }) =>
  value ? (
    <div className="mail-log__fact">
      <Typography textColor="neutral600" variant="pi">
        {label}
      </Typography>
      <Typography variant="omega">{value}</Typography>
    </div>
  ) : null;

const MailContent = ({
  detail,
  translate,
}: {
  detail: ApiMailLogDetail;
  translate: MailLogTranslate;
}) => {
  if (!detail.bodyHtml && !detail.bodyText) {
    return (
      <Typography textColor="neutral600" variant="omega">
        {translate(detail.kind === 'system' ? 'detail.contentHidden' : 'detail.contentNone')}
      </Typography>
    );
  }
  return (
    <>
      {/* Empty sandbox: no scripts, no forms, no access to the Admin session. */}
      {detail.bodyHtml ? (
        <iframe
          className="mail-log__preview"
          sandbox=""
          srcDoc={detail.bodyHtml}
          title={translate('detail.content')}
        />
      ) : null}
      {detail.bodyText ? (
        <details open={!detail.bodyHtml}>
          <summary>{translate('detail.plainText')}</summary>
          <pre className="mail-log__text">{detail.bodyText}</pre>
        </details>
      ) : null}
    </>
  );
};

const MailLogDetailBody = ({
  detail,
  onOpen,
  translate,
}: {
  detail: ApiMailLogDetail;
  onOpen: (logId: string) => void;
  translate: MailLogTranslate;
}) => {
  const related = relatedEntryLink(detail.relatedUid, detail.relatedDocumentId);
  const originalId = detail.retryOf;
  return (
    <div className="mail-log__detail">
      <Flex alignItems="center" gap={3} wrap="wrap">
        <InformationStatusChip
          color={informationStatusChipColor(mailStatusTone(detail.status))}
          label={translate(`status.${detail.status}`)}
        />
        <Typography variant="omega">{translate(`kind.${detail.kind}`)}</Typography>
        <Typography textColor="neutral600" variant="omega">
          {formatMailDateTime(detail.loggedAt)}
        </Typography>
      </Flex>

      {detail.reasonCode ? (
        <div className="mail-log__why">
          <Typography fontWeight="bold">{translate(`reason.${detail.reasonCode}`)}</Typography>
          <Typography variant="omega">
            {translate('detail.whatToDo', { advice: translate(`advice.${detail.reasonCode}`) })}
          </Typography>
          {detail.reasonDetail ? (
            <>
              <Typography textColor="neutral600" variant="pi">
                {translate('detail.serverReply')}
              </Typography>
              <code className="mail-log__reply">{detail.reasonDetail}</code>
            </>
          ) : null}
        </div>
      ) : null}

      <div className="mail-log__facts">
        <Fact label={translate('column.recipient')} value={detail.recipients} />
        <Fact
          label={translate('detail.subject')}
          value={detail.subject ?? (detail.kind === 'system' ? translate('hiddenSubject') : null)}
        />
        <Fact label={translate('detail.sender')} value={detail.sender} />
        <Fact label={translate('detail.replyTo')} value={detail.replyTo} />
        <Fact label={translate('detail.messageId')} value={detail.messageId} />
        <Fact label={translate('detail.providerId')} value={detail.providerEmailId} />
      </div>

      {related || originalId ? (
        <Flex gap={2} wrap="wrap">
          {related ? (
            <LinkButton size="S" tag={RouterLink} to={related.path} variant="tertiary">
              {translate(related.labelKey)}
            </LinkButton>
          ) : null}
          {originalId ? (
            <Button onClick={() => onOpen(originalId)} size="S" variant="tertiary">
              {translate('detail.openOriginal')}
            </Button>
          ) : null}
        </Flex>
      ) : null}

      <section>
        <Typography tag="h3" variant="delta">
          {translate('detail.timeline')}
        </Typography>
        <MailLogTimeline entries={detail.timeline} translate={translate} />
      </section>

      <section>
        <Typography tag="h3" variant="delta">
          {translate('detail.content')}
        </Typography>
        <MailContent detail={detail} translate={translate} />
      </section>
    </div>
  );
};

export interface MailLogDetailModalProps {
  canRetry: boolean;
  logId: string | null;
  onClose: () => void;
  onOpen: (logId: string) => void;
  onRetry: (detail: ApiMailLogDetail) => void;
  translate: MailLogTranslate;
}

export const MailLogDetailModal = ({
  canRetry,
  logId,
  onClose,
  onOpen,
  onRetry,
  translate,
}: MailLogDetailModalProps) => {
  const { detail, failed } = useMailLogDetail(logId);

  const renderBody = (): ReactNode => {
    if (failed) {
      return (
        <Typography role="alert" textColor="danger600" variant="omega">
          {translate('detail.loadFailed')}
        </Typography>
      );
    }
    return detail ? (
      <MailLogDetailBody detail={detail} onOpen={onOpen} translate={translate} />
    ) : (
      <Flex justifyContent="center" padding={6}>
        <Loader small>{translate('detail.loading')}</Loader>
      </Flex>
    );
  };

  return (
    <Modal.Root onOpenChange={(open: boolean) => (open ? undefined : onClose())} open={Boolean(logId)}>
      <Modal.Content>
        <Modal.Header closeLabel={translate('detail.close')}>
          <Modal.Title>{translate('detail.title')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>{renderBody()}</Modal.Body>
        <Modal.Footer>
          <Modal.Close>
            <Button variant="tertiary">{translate('detail.close')}</Button>
          </Modal.Close>
          {canRetry && detail?.retryable && detail.status !== 'sending' ? (
            <Button onClick={() => onRetry(detail)}>{translate('retry')}</Button>
          ) : null}
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
};
