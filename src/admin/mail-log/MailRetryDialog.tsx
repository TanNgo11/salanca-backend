import { useState, type ChangeEvent } from 'react';

import { Button, Field, Flex, Modal, TextInput, Typography } from '@strapi/design-system';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';

import type { ApiMailLogSummary } from '../../api/mail-log/mail-log.types';
import { DUPLICATE_RISK_STATUSES } from '../../domain/mail-log/mail-log.types';
import { safeVietnameseAdminMessage } from '../safe-admin-message.helper';
import type { MailLogTranslate } from './mail-log.helper';

interface RetryEnvelope {
  data?: { sent?: boolean };
}

interface RetryFailure {
  message?: string;
}

export interface MailRetryDialogProps {
  item: ApiMailLogSummary;
  onClose: () => void;
  onDone: () => void;
  translate: MailLogTranslate;
}

export const MailRetryDialog = ({ item, onClose, onDone, translate }: MailRetryDialogProps) => {
  const { post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [recipient, setRecipient] = useState(item.recipients);
  const [sending, setSending] = useState(false);
  const duplicateRisk =
    DUPLICATE_RISK_STATUSES.includes(item.status) && recipient.trim() === item.recipients;

  const submit = async () => {
    setSending(true);
    try {
      const response = await post<RetryEnvelope>(
        `/mail-log/${encodeURIComponent(item.logId)}/retry`,
        { recipient: recipient.trim(), confirmed: duplicateRisk },
      );
      const sent = response?.data?.data?.sent === true;
      toggleNotification({
        type: sent ? 'success' : 'warning',
        message: translate(sent ? 'retryDialog.sent' : 'retryDialog.notSent'),
      });
      onDone();
    } catch (error) {
      toggleNotification({
        type: 'danger',
        message: safeVietnameseAdminMessage(
          (error as RetryFailure | null)?.message,
          translate('retryDialog.error'),
        ),
      });
      setSending(false);
    }
  };

  return (
    <Modal.Root onOpenChange={(open: boolean) => (open || sending ? undefined : onClose())} open>
      <Modal.Content>
        <Modal.Header closeLabel={translate('retryDialog.cancel')}>
          <Modal.Title>{translate('retryDialog.title')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Flex alignItems="stretch" direction="column" gap={4}>
            <Typography fontWeight="semiBold">{item.subject}</Typography>
            <Field.Root hint={translate('retryDialog.recipientHint')} name="recipient">
              <Field.Label>{translate('retryDialog.recipient')}</Field.Label>
              <TextInput
                onChange={(event: ChangeEvent<HTMLInputElement>) => setRecipient(event.target.value)}
                value={recipient}
              />
              <Field.Hint />
            </Field.Root>
            {duplicateRisk ? (
              <Typography role="alert" textColor="danger600" variant="omega">
                {translate('retryDialog.duplicate')}
              </Typography>
            ) : null}
            <Typography textColor="neutral600" variant="pi">
              {translate('retryDialog.stale')}
            </Typography>
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Button disabled={sending} onClick={onClose} variant="tertiary">
            {translate('retryDialog.cancel')}
          </Button>
          <Button
            disabled={recipient.trim() === ''}
            loading={sending}
            onClick={() => void submit()}
            variant={duplicateRisk ? 'danger' : 'default'}
          >
            {translate(duplicateRisk ? 'retryDialog.submitAnyway' : 'retryDialog.submit')}
          </Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
};
