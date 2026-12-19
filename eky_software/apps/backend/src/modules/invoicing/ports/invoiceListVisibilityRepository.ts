export interface InvoiceListChange {
  companyId: string;
  actorUserId: string;
  createdAt: string;
}

export interface InvoiceVisibilityChange extends InvoiceListChange {
  invoiceId: string;
  confirmationInvoiceNumber: string;
  hidden: boolean;
  eventId: string;
}

export interface InvoiceListVisibilityRepository {
  setVisibility(change: InvoiceVisibilityChange): Promise<void>;
  getShowHidden(companyId: string): Promise<boolean>;
  setShowHidden(change: InvoiceListChange, show: boolean): Promise<void>;
}
