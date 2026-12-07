import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DiagnosticEventDetail } from './DiagnosticEventDetail.js';

describe('DiagnosticEventDetail', () => {
  it('renders only explicitly modelled safe technical context', () => {
    const html = renderToStaticMarkup(
      <DiagnosticEventDetail
        event={{
          appVersion: '0.1.0-alpha.1',
          buildRevision: 'abcdef123456',
          category: 'smtp',
          component: 'backend',
          correlationId: '11111111-1111-4111-8111-111111111111',
          durationMs: 120,
          errorCode: 'SMTP_TLS_FAILED',
          eventName: 'smtp.tlsFailed',
          fingerprint: 'smtp.tlsFailed:SMTP_TLS_FAILED',
          id: 'backend:event-1',
          level: 'error',
          occurredAt: '2026-07-27T12:00:00.000Z',
          operationId: 'send-attempt-1',
          outcome: 'failure',
          retryable: true,
          runtimeInstanceId: '22222222-2222-4222-8222-222222222222',
          sideEffectState: 'none',
          stage: 'tlsHandshake',
        }}
      />,
    );

    expect(html).toContain('<details');
    expect(html).toContain('Näytä tiedot');
    expect(html).toContain('11111111-1111-4111-8111-111111111111');
    expect(html).toContain('120 ms');
    expect(html).toContain('tlsHandshake');
    expect(html).not.toContain('companyId');
    expect(html).not.toContain('actorUserId');
    expect(html).not.toContain('entityId');
    expect(html).not.toContain('responseBody');
  });

  it('shows the safe technical cause of a work report opening failure', () => {
    const html = renderToStaticMarkup(
      <DiagnosticEventDetail event={{
        category: 'workReportFetch', component: 'backend',
        completionErrorCode: null, errorCode: 'WR_FETCH_RESPONSE_INVALID',
        eventName: 'workReportFetch.failed', id: 'backend:11111111-1111-4111-8111-111111111111',
        level: 'error', occurredAt: '2026-07-27T10:00:00.000Z', outcome: 'failure',
        primaryReasonCode: 'WR_FETCH_RESPONSE_INVALID', sideEffectState: 'none', stage: 'cloudSession',
      }}/>,
    );
    expect(html).toContain('Ensisyy');
    expect(html).toContain('WR_FETCH_RESPONSE_INVALID');
    expect(html).toContain('cloudSession');
    expect(html).toContain('Ei lisävirhettä');
  });

  it('omits optional context that is not available', () => {
    const html = renderToStaticMarkup(
      <DiagnosticEventDetail
        event={{
          category: 'runtime',
          component: 'desktop',
          errorCode: null,
          eventName: 'desktop.started',
          id: 'desktop:event-1',
          level: 'info',
          occurredAt: '2026-07-27T12:00:00.000Z',
          outcome: 'success',
        }}
      />,
    );

    expect(html).toContain('Luokka');
    expect(html).not.toContain('Korrelaatiotunniste');
    expect(html).not.toContain('Kesto');
  });

  it('renders the public TLS summary without peer network metadata', () => {
    const html = renderToStaticMarkup(
      <DiagnosticEventDetail
        event={{
          category: 'smtp',
          cipherName: 'TLS_AES_256_GCM_SHA384',
          component: 'backend',
          errorCode: null,
          eventName: 'smtp.connectionSecured',
          id: 'backend:event-1',
          level: 'info',
          occurredAt: '2026-07-27T12:00:00.000Z',
          outcome: 'success',
          peerCertificateFingerprint256:
            '00:01:02:03:04:05:06:07:08:09:0A:0B:0C:0D:0E:0F:10:11:12:13:14:15:16:17:18:19:1A:1B:1C:1D:1E:1F',
          smtpProfile: 'dnaSmtp',
          tlsVersion: 'TLSv1.3',
        }}
      />,
    );

    expect(html).toContain('TLS-versio');
    expect(html).toContain('TLSv1.3');
    expect(html).toContain('TLS_AES_256_GCM_SHA384');
    expect(html).toContain('Palvelinsertifikaatin SHA-256-sormenjälki');
    expect(html).not.toContain('remoteAddress');
    expect(html).not.toContain('192.0.2.10');
  });
});
