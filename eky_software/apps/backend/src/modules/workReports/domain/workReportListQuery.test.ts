import { describe, expect, it } from 'vitest';

import { parseWorkReportListQuery } from './workReportListQuery.js';

describe('work report list request', () => {
  const prefix = '/work-reports?handlingState=unhandled';
  it('supplies only missing defaults and normalizes query words for Finnish search', () => {
    expect(parseWorkReportListQuery(prefix)).toEqual({
      handlingState: 'unhandled', searchWords: [], sort: 'cloudReceivedAtDesc', page: 1, pageSize: 20, offset: 0,
    });
    expect(parseWorkReportListQuery(prefix + '&search=%20A%CC%88%20++ASUNTO&page=2&pageSize=5&sort=siteAsc'))
      .toMatchObject({ searchWords: ['ä', 'asunto'], page: 2, pageSize: 5, offset: 5, sort: 'siteAsc' });
  });
  it.each([
    '&page=01', '&page=1e0', '&page=1000001', '&pageSize=', '&pageSize=10', '&search=%C0%80',
    '&search=%00', '&search=%ED%A0%80', '&sort=other', '&unknown=x', '&companyId=forged',
    '&handling%53tate=handled', '&search=' + 'a'.repeat(201), '&search=' + '%20'.repeat(1_400),
  ])('rejects a malformed, repeated or unowned parameter: %s', query => {
    expect(parseWorkReportListQuery(prefix + query)).toBeUndefined();
  });
});
