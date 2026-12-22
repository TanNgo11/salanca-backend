import { describe, expect, it } from 'vitest';

import {
  MAIL_KINDS,
  MAIL_REASON_CODES,
  MAIL_STATUSES,
} from '../../domain/mail-log/mail-log.types';
import {
  buildMailLogQuery,
  describeTimelineEntry,
  readMailLogFilters,
  relatedEntryLink,
  timelineFacts,
  type MailLogTranslate,
} from './mail-log.helper';
import { mailLogVietnameseTranslations } from './vi';

const translate: MailLogTranslate = (key, values = {}) =>
  Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    mailLogVietnameseTranslations[key],
  );

describe('mail log helpers', () => {
  it('has Vietnamese copy for every kind, status and reason', () => {
    const expected = [
      ...MAIL_KINDS.map((kind) => `kind.${kind}`),
      ...MAIL_STATUSES.map((status) => `status.${status}`),
      ...MAIL_REASON_CODES.flatMap((code) => [`reason.${code}`, `advice.${code}`]),
    ];
    expect(expected.filter((key) => !(key in mailLogVietnameseTranslations))).toEqual([]);
  });

  it('round-trips filters through the URL and drops invalid ones', () => {
    const query = 'group=failed&kind=test&search=lan&from=2026-12-01&page=3';
    expect(buildMailLogQuery(readMailLogFilters(new URLSearchParams(query)))).toBe(query);
    expect(readMailLogFilters(new URLSearchParams('group=x&from=abc&page=-1'))).toEqual({
      group: undefined,
      kind: undefined,
      search: '',
      from: '',
      to: '',
      page: 1,
    });
  });

  it('describes who sent and how it went', () => {
    const entry = {
      at: '',
      type: 'attempt',
      trigger: 'manual',
      actor: 'Lan',
      ok: false,
      durationMs: 1240,
      errorCode: 'EMESSAGE',
      responseCode: 550,
    } as const;
    expect(describeTimelineEntry(entry, translate)).toBe('Lan bấm gửi lại: không thành công');
    expect(timelineFacts(entry, translate)).toBe('1.2 giây · EMESSAGE · 550');
  });

  it('links only to known collections', () => {
    expect(relatedEntryLink('api::contact-message.contact-message', 'd1')?.path).toContain('/d1');
    expect(relatedEntryLink('api::other.other', 'd1')).toBeNull();
  });
});
