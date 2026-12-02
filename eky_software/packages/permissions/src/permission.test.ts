import { describe, expect, it } from 'vitest';

import { isPermission, permissionValues } from './permission.js';

describe('permissionValues', () => {
  it('contains only the explicitly approved permission values', () => {
    expect(permissionValues).toEqual([
      'manageCompanySettings',
      'manageInvoiceSettings',
      'manageInvoiceNumberingSeries',
      'manageInvoiceCorrections',
      'manageInvoicePayments',
      'manageCompanyEmailSettings',
      'manageCompanyEmailSecret',
      'sendInvoices',
      'viewActivity',
      'viewDiagnostics',
      'createSupportBundle',
      'viewWorkReports',
      'manageWorkReports',
      'fetchWorkReports',
    ]);
  });

  it('recognizes only known permission values', () => {
    expect(isPermission('sendInvoices')).toBe(true);
    expect(isPermission('manageInvoiceSettings')).toBe(true);
    expect(isPermission('manageInvoiceNumberingSeries')).toBe(true);
    expect(isPermission('manageInvoiceCorrections')).toBe(true);
    expect(isPermission('manageInvoicePayments')).toBe(true);
    expect(isPermission('viewActivity')).toBe(true);
    expect(isPermission('viewDiagnostics')).toBe(true);
    expect(isPermission('createSupportBundle')).toBe(true);
    expect(isPermission('viewWorkReports')).toBe(true);
    expect(isPermission('manageWorkReports')).toBe(true);
    expect(isPermission('fetchWorkReports')).toBe(true);
    expect(isPermission('unknownPermission')).toBe(false);
    expect(isPermission(123)).toBe(false);
  });
});
