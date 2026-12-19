import { createInvoiceListVisibilityApi } from './invoiceListVisibilityClient.js';
import { requestJson } from '../../http.js';
import {
  serializeApprovedInvoiceListQuery,
  serializeSentInvoiceGroupListQuery,
} from './approvedInvoiceListSerialization.js';
import { readInvoiceDraftResponse } from '../invoiceDrafts/invoiceDraftsResponse.js';
import {
  readApprovedInvoiceDocumentMetadataResponse,
  readApprovedInvoiceEmailDryRunSendResponse,
  readApprovedInvoiceEmailSmtpTestSendResponse,
  readApprovedInvoiceEmailSmtpTestPreparationResponse,
  readApprovedInvoiceEmailSmtpPreparationResponse,
  readApprovedInvoiceEmailSmtpSendResponse,
  readApprovedInvoiceEmailPreviewResponse,
  readInvoiceDeliveryEventListResponse,
  readInvoicePaymentResponse,
  readApprovedInvoiceListResponse,
  readApprovedInvoiceResponse,
  readInvoiceCreditContextResponse,
  readSentInvoiceGroupListResponse,
  readCancelledApprovedInvoiceResponse,
  readReopenedApprovedInvoiceResponse,
} from './approvedInvoicesResponse.js';
import type {
  CancelApprovedInvoiceInput,
  CancelledApprovedInvoice,
  ApprovedInvoiceDocumentMetadata,
  ApprovedInvoiceEmailDryRunSendInput,
  ApprovedInvoiceEmailDryRunSendResult,
  ApprovedInvoiceEmailSmtpTestSendInput,
  ApprovedInvoiceEmailSmtpTestSendResult,
  ApprovedInvoiceEmailSmtpPrepareInput,
  ApprovedInvoiceEmailSmtpSendInput,
  ApprovedInvoiceEmailSmtpSendResult,
  ApprovedInvoicesApi,
  ApprovedInvoiceListPage,
  ApprovedInvoiceView,
  InvoiceDeliveryEventSummary,
  InvoiceCreditContext,
  InvoicePaymentSummary,
  MarkInvoicePaidInput,
  ReopenedApprovedInvoice,
  SentInvoiceGroupListPage,
} from './approvedInvoicesTypes.js';
import type { InvoiceDraft } from '../invoiceDrafts/index.js';

export function createApprovedInvoicesApi(
  fetchImplementation: typeof fetch,
  baseUrl: string,
): ApprovedInvoicesApi {
  return {
    ...createInvoiceListVisibilityApi(fetchImplementation, baseUrl),
    async cancelApprovedInvoice(
      id,
      input: CancelApprovedInvoiceInput,
    ): Promise<CancelledApprovedInvoice> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/cancel`,
        {
          body: JSON.stringify({
            cancellationReason: input.cancellationReason,
            confirmationInvoiceNumber: input.confirmationInvoiceNumber,
          }),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readCancelledApprovedInvoiceResponse(responseBody);
    },

    async copyApprovedInvoiceToDraft(id): Promise<InvoiceDraft> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/copy-to-draft`,
        { method: 'POST' },
      );

      return readInvoiceDraftResponse(responseBody);
    },

    async createApprovedInvoicePdf(
      id,
    ): Promise<ApprovedInvoiceDocumentMetadata> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/pdf`,
        { method: 'POST' },
      );

      return readApprovedInvoiceDocumentMetadataResponse(responseBody);
    },

    async getApprovedInvoicePdfMetadata(
      id,
    ): Promise<ApprovedInvoiceDocumentMetadata> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/pdf/metadata`,
      );

      return readApprovedInvoiceDocumentMetadataResponse(responseBody);
    },

    async getApprovedInvoice(id): Promise<ApprovedInvoiceView> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}`,
      );

      return readApprovedInvoiceResponse(responseBody);
    },

    async getInvoiceCreditContext(id): Promise<InvoiceCreditContext> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/credit-context`,
      );

      return readInvoiceCreditContextResponse(responseBody);
    },

    getApprovedInvoicePdfUrl(id): string {
      return `${baseUrl}/invoices/${encodeURIComponent(id)}/pdf`;
    },

    getPreservedLegacyInvoicePdfUrl(id, documentId): string {
      return `${baseUrl}/invoices/${encodeURIComponent(id)}/preserved-documents/${encodeURIComponent(documentId)}/pdf`;
    },

    getInvoiceDeliveryEventPdfUrl(invoiceId, eventId): string {
      return `${baseUrl}/invoices/${encodeURIComponent(invoiceId)}/delivery-events/${encodeURIComponent(eventId)}/pdf`;
    },

    async listApprovedInvoices(query): Promise<ApprovedInvoiceListPage> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices?${serializeApprovedInvoiceListQuery(query)}`,
      );

      return readApprovedInvoiceListResponse(responseBody);
    },

    async listSentInvoiceGroups(query): Promise<SentInvoiceGroupListPage> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/sent-invoice-groups?${serializeSentInvoiceGroupListQuery(query)}`,
      );

      return readSentInvoiceGroupListResponse(responseBody);
    },

    async listInvoiceDeliveryEvents(
      id,
    ): Promise<InvoiceDeliveryEventSummary[]> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/delivery-events`,
      );

      return readInvoiceDeliveryEventListResponse(responseBody);
    },

    async markApprovedInvoiceSent(
      id,
      deliveryMethod,
    ): Promise<ApprovedInvoiceView> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/mark-sent`,
        {
          body: JSON.stringify({ deliveryMethod }),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readApprovedInvoiceResponse(responseBody);
    },

    async markInvoicePaid(
      id,
      input: MarkInvoicePaidInput,
    ): Promise<InvoicePaymentSummary> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/payment`,
        {
          body: JSON.stringify({ paidOn: input.paidOn }),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'PUT',
        },
      );

      return readInvoicePaymentResponse(responseBody);
    },

    async prepareApprovedInvoiceEmailDryRun(id) {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/email/dry-run`,
        { method: 'POST' },
      );

      return readApprovedInvoiceEmailPreviewResponse(responseBody);
    },

    async sendApprovedInvoiceEmailDryRun(
      id,
      input: ApprovedInvoiceEmailDryRunSendInput,
    ): Promise<ApprovedInvoiceEmailDryRunSendResult> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/email/dry-run/send`,
        {
          body: JSON.stringify(createApprovedInvoiceEmailSendBody(input)),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readApprovedInvoiceEmailDryRunSendResponse(responseBody);
    },

    async sendApprovedInvoiceEmailSmtpTest(
      id,
      input: ApprovedInvoiceEmailSmtpTestSendInput,
    ): Promise<ApprovedInvoiceEmailSmtpTestSendResult> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/email/smtp-test/send`,
        {
          body: JSON.stringify({
            ...createApprovedInvoiceEmailSendBody(input),
            attemptId: input.attemptId,
            authorizationToken: input.authorizationToken,
          }),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readApprovedInvoiceEmailSmtpTestSendResponse(responseBody);
    },

    async prepareApprovedInvoiceEmailSmtpTest(id, input) {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/email/smtp-test/prepare`,
        {
          body: JSON.stringify(createApprovedInvoiceEmailSendBody(input)),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readApprovedInvoiceEmailSmtpTestPreparationResponse(responseBody);
    },

    async prepareApprovedInvoiceEmailSmtp(id, input) {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/email/smtp/prepare`,
        {
          body: JSON.stringify(createApprovedInvoiceEmailSmtpBody(input)),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readApprovedInvoiceEmailSmtpPreparationResponse(responseBody);
    },

    async sendApprovedInvoiceEmailSmtp(
      id,
      input: ApprovedInvoiceEmailSmtpSendInput,
    ): Promise<ApprovedInvoiceEmailSmtpSendResult> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/email/smtp/send`,
        {
          body: JSON.stringify({
            ...createApprovedInvoiceEmailSmtpBody(input),
            attemptId: input.attemptId,
            authorizationToken: input.authorizationToken,
          }),
          headers: {
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
      );

      return readApprovedInvoiceEmailSmtpSendResponse(responseBody);
    },

    async reopenApprovedInvoiceForEditing(
      id,
    ): Promise<ReopenedApprovedInvoice> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/reopen-for-edit`,
        { method: 'POST' },
      );

      return readReopenedApprovedInvoiceResponse(responseBody);
    },

    async revertInvoicePaidMark(id): Promise<InvoicePaymentSummary> {
      const responseBody = await requestJson(
        fetchImplementation,
        baseUrl,
        `/invoices/${encodeURIComponent(id)}/payment`,
        { method: 'DELETE' },
      );

      return readInvoicePaymentResponse(responseBody);
    },
  };
}

function createApprovedInvoiceEmailSmtpBody(
  input: ApprovedInvoiceEmailSmtpPrepareInput,
): ApprovedInvoiceEmailSmtpPrepareInput {
  return {
    ...createApprovedInvoiceEmailSendBody(input),
    documentTarget: {
      kind: input.documentTarget.kind,
      documentId: input.documentTarget.documentId,
    },
  };
}

function createApprovedInvoiceEmailSendBody(
  input: ApprovedInvoiceEmailDryRunSendInput,
): ApprovedInvoiceEmailDryRunSendInput {
  const body: ApprovedInvoiceEmailDryRunSendInput = {
    body: input.body,
    subject: input.subject,
    to: input.to,
  };

  if (input.cc !== undefined) {
    body.cc = input.cc;
  }

  return body;
}
