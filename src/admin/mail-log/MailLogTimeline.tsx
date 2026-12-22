import { Typography } from '@strapi/design-system';

import type { MailTimelineEntry } from '../../domain/mail-log/mail-log.types';
import {
  describeTimelineEntry,
  formatMailDateTime,
  timelineFacts,
  type MailLogTranslate,
} from './mail-log.helper';

const toneOf = (entry: MailTimelineEntry): string => {
  if (entry.ok) return 'ok';
  return entry.ok === false ? 'failed' : 'neutral';
};

export interface MailLogTimelineProps {
  entries: readonly MailTimelineEntry[];
  translate: MailLogTranslate;
}

export const MailLogTimeline = ({ entries, translate }: MailLogTimelineProps) => (
  <ol className="mail-log__timeline">
    {[...entries]
      .sort((left, right) => left.at.localeCompare(right.at))
      .map((entry) => {
        const facts = timelineFacts(entry, translate);
        return (
          <li data-tone={toneOf(entry)} key={`${entry.at}-${entry.eventId ?? entry.type}`}>
            <Typography textColor="neutral600" variant="pi">
              {formatMailDateTime(entry.at)}
            </Typography>
            <Typography fontWeight="semiBold" variant="omega">
              {describeTimelineEntry(entry, translate)}
            </Typography>
            {entry.reasonCode ? (
              <Typography variant="omega">{translate(`reason.${entry.reasonCode}`)}</Typography>
            ) : null}
            {facts ? (
              <Typography textColor="neutral600" variant="pi">
                {facts}
              </Typography>
            ) : null}
            {entry.detail ? <code className="mail-log__reply">{entry.detail}</code> : null}
            {entry.rejected?.length ? (
              <Typography textColor="danger600" variant="pi">
                {translate('timeline.rejected', { addresses: entry.rejected.join(', ') })}
              </Typography>
            ) : null}
            {entry.nextAttemptAt ? (
              <Typography textColor="neutral600" variant="pi">
                {translate('nextAttempt', { time: formatMailDateTime(entry.nextAttemptAt) })}
              </Typography>
            ) : null}
          </li>
        );
      })}
  </ol>
);
