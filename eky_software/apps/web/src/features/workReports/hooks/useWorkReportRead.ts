import { getWorkReportReadErrorCode } from '@eky/api-client';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';

import { uiText } from '../../../i18n/fi.js';

type ReadState<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'error'; message: string };

export type WorkReportRead<T> = ReadState<T> & { retry(): void };

export function useWorkReportRead<T>(
  load: ((signal: AbortSignal) => Promise<T>) | null,
  onContextChanged: () => void,
  fallback: string,
): WorkReportRead<T> {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(current => current + 1), []);
  const request = useMemo(() => ({ load, attempt }), [load, attempt]);
  const [result, setResult] = useState<{ request: typeof request; read: ReadState<T> }>();

  useLayoutEffect(() => {
    if (request.load === null) return;
    const controller = new AbortController();
    void request.load(controller.signal).then(value => {
      if (!controller.signal.aborted) setResult({ request, read: { status: 'ready', value } });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const code = getWorkReportReadErrorCode(error);
      if (code === 'WR_CONTEXT_CHANGED') {
        onContextChanged();
        return;
      }
      const message = code === 'WR_FORBIDDEN' ? uiText.workReports.forbidden
        : code === 'WR_NOT_FOUND' ? uiText.workReports.notFound : fallback;
      setResult({ request, read: { status: 'error', message } });
    });
    return () => controller.abort();
  }, [request, fallback, onContextChanged]);

  return {
    ...(load !== null && result?.request === request ? result.read : { status: 'loading' as const }),
    retry,
  };
}
