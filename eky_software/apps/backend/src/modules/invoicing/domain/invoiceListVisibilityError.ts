export class InvoiceListVisibilityError extends Error {
  constructor(readonly code: 'invalid' | 'conflict' | 'notFound') {
    super('Invoice list visibility request could not be completed.');
    this.name = 'InvoiceListVisibilityError';
  }
}
