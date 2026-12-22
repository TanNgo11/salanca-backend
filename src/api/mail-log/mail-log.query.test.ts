import { describe, expect, it } from 'vitest';

import { parseBulkRetryBody, parseMailLogListQuery, parseRetryBody } from './mail-log.query';

const id = (digit: number) => String(digit % 10).repeat(32);

describe('mail log request parsing', () => {
  it('reads filters and covers the whole last day in Vietnam time', () => {
    expect(
      parseMailLogListQuery({
        group: 'failed',
        kind: 'test',
        search: ' lan ',
        from: '2026-12-01',
        to: '2026-12-22',
        page: '2',
      }),
    ).toEqual({
      group: 'failed',
      kind: 'test',
      search: 'lan',
      from: new Date('2026-11-30T17:00:00.000Z'),
      toExclusive: new Date('2026-12-22T17:00:00.000Z'),
      page: 2,
    });
    expect(parseMailLogListQuery(undefined)).toMatchObject({ page: 1 });
  });

  it.each([
    { group: 'toString' },
    { kind: 'other' },
    { page: '0' },
    { from: 'yesterday' },
    { from: '2026-02-31' },
  ])('rejects %o', (query) => {
    expect(() => parseMailLogListQuery(query)).toThrow();
  });

  it('validates every retry address and needs an explicit confirmation', () => {
    expect(parseRetryBody({ recipient: 'a@b.vn,c@d.vn' })).toEqual({
      recipient: 'a@b.vn, c@d.vn',
      confirmed: false,
    });
    expect(parseRetryBody(undefined)).toEqual({ recipient: undefined, confirmed: false });
    expect(() => parseRetryBody({ recipient: 'a@b.vn, wrong' })).toThrow();
    expect(() => parseRetryBody({ recipient: 'a@b.vn\nBcc: c@d.vn' })).toThrow();
    const many = Array.from({ length: 11 }, (_, i) => `a${i}@b.vn`).join(',');
    expect(() => parseRetryBody({ recipient: many })).toThrow();
  });

  it('limits the bulk size and removes repeats', () => {
    expect(parseBulkRetryBody({ logIds: [id(1), id(1)] })).toEqual([id(1)]);
    expect(() => parseBulkRetryBody({ logIds: [] })).toThrow();
    expect(() => parseBulkRetryBody({ logIds: ['1; drop table'] })).toThrow();
    const many = Array.from({ length: 21 }, (_, i) => i.toString(16).padStart(32, '0'));
    expect(() => parseBulkRetryBody({ logIds: many })).toThrow();
  });
});
