import { isAbsolute, relative, resolve } from 'node:path';

export const maximumBackendRequestBodyBytes = 1_048_576;
export const localRuntimeSessionHeaderName = 'x-eky-local-session';

const resourceId = '[A-Za-z0-9_-]{1,100}';
const resourceIdPattern = new RegExp(`^${resourceId}$`);

export function isValidResourceId(value: unknown): value is string {
  return typeof value === 'string' && resourceIdPattern.test(value);
}

const backendRoutes: ReadonlyArray<{
  methods: ReadonlySet<string>;
  pathname: RegExp;
}> = [
  { methods: new Set(['GET']), pathname: /^\/health$/ },
  { methods: new Set(['GET']), pathname: /^\/activity$/ },
  { methods: new Set(['GET']), pathname: /^\/diagnostics\/events$/ },
  { methods: new Set(['GET']), pathname: /^\/diagnostics\/summary$/ },
  { methods: new Set(['GET', 'POST']), pathname: /^\/customers$/ },
  {
    methods: new Set(['GET', 'PUT']),
    pathname: new RegExp(`^/customers/${resourceId}$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(`^/customers/${resourceId}/activity$`),
  },
  { methods: new Set(['GET', 'PUT']), pathname: /^\/company-settings$/ },
  {
    methods: new Set(['DELETE', 'GET', 'PUT']),
    pathname: /^\/company-settings\/email-secret$/,
  },
  { methods: new Set(['GET', 'POST']), pathname: /^\/invoice-drafts$/ },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(`^/invoice-drafts/${resourceId}/delivery-history$`),
  },
  {
    methods: new Set(['DELETE', 'GET', 'PUT']),
    pathname: new RegExp(`^/invoice-drafts/${resourceId}$`),
  },
  {
    methods: new Set(['POST']),
    pathname: new RegExp(`^/invoice-drafts/${resourceId}/approve$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(
      `^/invoice-drafts/${resourceId}/issuance-readiness$`,
    ),
  },
  {
    methods: new Set(['GET', 'PUT']),
    pathname: new RegExp(`^/invoice-drafts/${resourceId}/credit$`),
  },
  {
    methods: new Set(['POST']),
    pathname: new RegExp(`^/invoice-drafts/${resourceId}/approve-credit$`),
  },
  { methods: new Set(['GET']), pathname: /^\/invoices$/ },
  { methods: new Set(['GET']), pathname: /^\/sent-invoice-groups$/ },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(`^/invoices/${resourceId}$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(`^/invoices/${resourceId}/credit-context$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(`^/invoices/${resourceId}/delivery-events$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(
      `^/invoices/${resourceId}/delivery-events/${resourceId}/pdf$`,
    ),
  },
  {
    methods: new Set(['DELETE', 'PUT']),
    pathname: new RegExp(`^/invoices/${resourceId}/payment$`),
  },
  {
    methods: new Set(['GET', 'POST']),
    pathname: new RegExp(`^/invoices/${resourceId}/pdf$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(`^/invoices/${resourceId}/pdf/metadata$`),
  },
  {
    methods: new Set(['GET']),
    pathname: new RegExp(
      `^/invoices/${resourceId}/preserved-documents/${resourceId}/pdf$`,
    ),
  },
  {
    methods: new Set(['POST']),
    pathname: new RegExp(
      `^/invoices/${resourceId}/(?:cancel|credit-draft|reopen-for-edit|mark-sent|copy-to-draft|list-visibility)$`,
    ),
  },
  {
    methods: new Set(['POST']),
    pathname: new RegExp(
      `^/invoices/${resourceId}/email/dry-run(?:/send)?$`,
    ),
  },
  {
    methods: new Set(['POST']),
    pathname: new RegExp(
      `^/invoices/${resourceId}/email/smtp-test/(?:prepare|send)$`,
    ),
  },
  {
    methods: new Set(['POST']),
    pathname: new RegExp(
      `^/invoices/${resourceId}/email/smtp/(?:prepare|send)$`,
    ),
  },
  {
    methods: new Set(['GET', 'PUT']),
    pathname: /^\/invoice-numbering-settings$/,
  },
  {
    methods: new Set(['GET']),
    pathname: /^\/invoice-numbering-series(?:\/activation-preview)?$/,
  },
  {
    methods: new Set(['POST']),
    pathname: /^\/invoice-numbering-series\/activate$/,
  },
  {
    methods: new Set(['GET', 'PUT']),
    pathname: /^\/invoice-list-preferences$/,
  },
  {
    methods: new Set(['GET', 'PUT']),
    pathname: /^\/invoice-payment-settings$/,
  },
  {
    methods: new Set(['GET', 'PUT']),
    pathname: /^\/invoice-vat-rates$/,
  },
];

export function isAllowedBackendRequest(method: string, pathname: string): boolean {
  if (pathname.length > 256 || pathname.includes('%')) {
    return false;
  }

  const normalizedMethod = method.toUpperCase();

  return getWorkReportReadResponseLimit(method, pathname) !== undefined ||
    getWorkReportSaveRequestLimit(method, pathname) !== undefined ||
    getWorkReportFetchRequestLimit(method, pathname) !== undefined || backendRoutes.some(
    (route) =>
      route.methods.has(normalizedMethod) && route.pathname.test(pathname),
  );
}

const canonicalWorkReportUuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const workReportUuidPattern = new RegExp(`^${canonicalWorkReportUuid}$`);
const workReportByIdPath = new RegExp(`^/work-reports/${canonicalWorkReportUuid}(/original)?$`);
const workReportSavePath = new RegExp(`^/work-reports/${canonicalWorkReportUuid}/(working-copy|office-notes|handling-state)$`);
const workReportSaveResultPath = new RegExp(`^/work-reports/${canonicalWorkReportUuid}/save-results/${canonicalWorkReportUuid}(/close)?$`);
const kibibyte = 1024;
export const workReportSaveResponseLimit = 4 * kibibyte;

export function isCanonicalWorkReportUuid(value: string | null): value is string {
  return value?.length === 36 && workReportUuidPattern.test(value);
}

const fetchRoot = '/work-report-fetches';
const fetchOperationPath = new RegExp(`^/work-report-fetches/(${canonicalWorkReportUuid})(/cancel)?$`);

export function getWorkReportFetchRequestLimit(method: string, pathname: string): number | undefined {
  if (method === 'POST' && (pathname === fetchRoot || pathname === fetchRoot + '/start-permit')) return kibibyte;
  if (method === 'GET' && pathname === fetchRoot + '/current') return 0;
  const operation = fetchOperationPath.exec(pathname);
  if (operation?.[0] !== pathname) return undefined;
  return method === (operation[2] === undefined ? 'GET' : 'POST') ? 0 : undefined;
}

export function getWorkReportReadResponseLimit(method: string, pathname: string): number | undefined {
  if (method !== 'GET') return undefined;
  if (pathname === '/work-reports') return 1024 * kibibyte;
  const report = workReportByIdPath.exec(pathname);
  if (report?.[0] !== pathname) return undefined;
  return report[1] === undefined ? 768 * kibibyte : 384 * kibibyte;
}

// Zero is the bodyless command/read contract, not an unbounded request.
export function getWorkReportSaveRequestLimit(method: string, pathname: string): number | undefined {
  if (method === 'PUT') {
    const save = workReportSavePath.exec(pathname);
    if (save?.[0] !== pathname) return undefined;
    if (save[1] === 'working-copy') return 384 * kibibyte;
    if (save[1] === 'office-notes') return 64 * kibibyte;
    return kibibyte;
  }
  if (method === 'GET' || method === 'POST') {
    const result = workReportSaveResultPath.exec(pathname);
    if (result?.[0] === pathname && (result[1] === undefined ? method === 'GET' : method === 'POST')) return 0;
  }
  return undefined;
}

export function createBackendRequestHeaders(
  source: Headers,
  runtimeSessionSecret: string,
): Headers {
  const headers = new Headers();

  for (const headerName of ['accept', 'content-type']) {
    const value = source.get(headerName);

    if (value !== null) {
      headers.set(headerName, value);
    }
  }

  headers.set(localRuntimeSessionHeaderName, runtimeSessionSecret);

  return headers;
}

export function createBackendResponseHeaders(source: Headers): Headers {
  const headers = new Headers();

  for (const headerName of ['content-disposition', 'content-length', 'content-type']) {
    const value = source.get(headerName);

    if (value !== null) {
      headers.set(headerName, value);
    }
  }

  headers.set('cache-control', 'no-store');
  headers.set('x-content-type-options', 'nosniff');

  return headers;
}

export function resolveStaticResourcePath(
  webRoot: string,
  pathname: string,
): string | undefined {
  let decodedPathname: string;

  try {
    decodedPathname = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }

  const resourcePathname = decodedPathname === '/' ? '/index.html' : decodedPathname;

  if (
    resourcePathname.includes('\0') ||
    resourcePathname.includes('\\') ||
    !resourcePathname.startsWith('/')
  ) {
    return undefined;
  }

  const rootPath = resolve(webRoot);
  const resourcePath = resolve(rootPath, `.${resourcePathname}`);
  const relativePath = relative(rootPath, resourcePath);

  if (
    relativePath === '' ||
    relativePath.startsWith('..') ||
    isAbsolute(relativePath)
  ) {
    return undefined;
  }

  return resourcePath;
}

export function getStaticContentType(filePath: string): string {
  const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();

  return (
    {
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.ico': 'image/x-icon',
      '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
    }[extension] ?? 'application/octet-stream'
  );
}
