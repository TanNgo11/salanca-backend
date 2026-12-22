import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { mailLogTranslationId, type MailLogTranslate } from './mail-log.helper';
import { mailLogVietnameseTranslations } from './vi';

export const useMailLogTranslate = (): MailLogTranslate => {
  const { formatMessage } = useIntl();
  return useCallback(
    (key, values) =>
      formatMessage(
        { id: mailLogTranslationId(key), defaultMessage: mailLogVietnameseTranslations[key] },
        values,
      ),
    [formatMessage],
  );
};
