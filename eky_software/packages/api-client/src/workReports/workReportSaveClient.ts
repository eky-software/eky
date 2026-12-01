import { EkyApiError } from '../http.js';
import { readBoundedJson } from './read/workReportsHttp.js';
import { createWorkReportPath, isWorkReportUuid } from './read/workReportsRequest.js';
import type { WorkReportViewContext } from './read/workReportsTypes.js';
import { parseSaveError } from './workReportSaveErrors.js';
import { invalidSaveResponse, isSaveSection, parseSaveClose, parseSaveReceipt, parseSaveResult, type SaveBinding } from './workReportSaveResponses.js';
import {
  workReportSaveLimits as limits,
  type WorkReportSaveClose, type WorkReportSaveCommand, type WorkReportSaveReceipt,
  type WorkReportSaveResult, type WorkReportSaveSection, type WorkReportWorkingContent,
} from './workReportSaveTypes.js';

export interface WorkReportSaveApi {
  saveWorkReportSection(reportId: string, command: WorkReportSaveCommand, context: WorkReportViewContext, signal?: AbortSignal): Promise<WorkReportSaveReceipt>;
  getWorkReportSaveResult(reportId: string, mutationId: string, section: WorkReportSaveSection, context: WorkReportViewContext, signal?: AbortSignal): Promise<WorkReportSaveResult>;
  closeWorkReportSave(reportId: string, mutationId: string, context: WorkReportViewContext, signal?: AbortSignal): Promise<WorkReportSaveClose>;
}

const sectionPath = { workingCopy: 'working-copy', officeNotes: 'office-notes', handlingState: 'handling-state' } as const;

export function createWorkReportSaveApi(fetchImplementation: typeof fetch, baseUrl: string): WorkReportSaveApi {
  async function request(
    path: string, method: 'GET' | 'PUT' | 'POST', context: WorkReportViewContext, expected: SaveBinding,
    timeoutMs: number, signal?: AbortSignal, write?: { body: string; command: WorkReportSaveCommand },
  ): Promise<unknown> {
    if (!isWorkReportUuid(context)) throw new EkyApiError('Invalid work report view context.');
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetchImplementation(baseUrl + path, {
      method,
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        'X-Eky-Work-Report-Context': context,
        ...(write === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
      ...(write === undefined ? {} : { body: write.body }),
    }).catch(() => { throw new EkyApiError('Work report request failed.'); });

    if (!/^application\/json(?:\s*;|$)/iu.test(response.headers.get('content-type') ?? '')) {
      void response.body?.cancel().catch(() => undefined);
      throw invalidSaveResponse(response.status);
    }
    const tooLarge = () => new EkyApiError('Work report save response exceeds its size limit.', {
      status: response.status, responseBody: { code: 'WR_CLIENT_RESPONSE_TOO_LARGE' },
    });
    const value = await readBoundedJson(response, response.ok ? limits.responseBytes : limits.errorBytes, tooLarge)
      .catch(error => { throw error instanceof EkyApiError && error.responseBody !== undefined
        ? error : invalidSaveResponse(response.status); });
    if (response.status !== 200) throw parseSaveError(value, response.status, expected, write?.command);
    return value;
  }

  return {
    async saveWorkReportSection(reportId, command, context, signal) {
      const { mutationId, expectedRevision, section } = command;
      if (!isSaveSection(section) || !isWorkReportUuid(mutationId) ||
        !(isWorkReportUuid(expectedRevision) || expectedRevision === null && section !== 'handlingState')) {
        throw new EkyApiError('Invalid work report save request.');
      }
      const path = `${createWorkReportPath(reportId, false)}/${sectionPath[section]}`;
      // Bind validation to the serialized request, never to the caller's live form object.
      const payload = projectCommand(command);
      const { section: _, ...fields } = payload;
      const body = JSON.stringify(fields);
      if (new TextEncoder().encode(body).length > limits[`${section}Bytes`]) {
        throw new EkyApiError('Work report save request exceeds its size limit.', {
          responseBody: { code: 'WR_CLIENT_REQUEST_TOO_LARGE' },
        });
      }
      const binding = { reportId, mutationId, section };
      const value = await request(path, 'PUT', context, binding, limits.putMs, signal, { body, command: payload });
      const receipt = parseSaveReceipt(value, binding);
      if ((receipt.revision === expectedRevision) !== (receipt.outcome === 'unchanged') ||
        (payload.section === 'officeNotes' && receipt.revision === null && payload.officeNotes !== '')) {
        throw invalidSaveResponse(200);
      }
      return receipt;
    },
    async getWorkReportSaveResult(reportId, mutationId, section, context, signal) {
      if (!isSaveSection(section)) throw new EkyApiError('Invalid work report save section.');
      const binding = { reportId, mutationId, section };
      const result = await request(resultPath(reportId, mutationId), 'GET', context, binding, limits.readMs, signal);
      return parseSaveResult(result, binding);
    },
    async closeWorkReportSave(reportId, mutationId, context, signal) {
      const binding = { reportId, mutationId };
      const result = await request(`${resultPath(reportId, mutationId)}/close`, 'POST', context, binding, limits.closeMs, signal);
      return parseSaveClose(result, binding);
    },
  };
}

function resultPath(reportId: string, mutationId: string): string {
  if (!isWorkReportUuid(mutationId)) throw new EkyApiError('Invalid work report mutation identifier.');
  return `${createWorkReportPath(reportId, false)}/save-results/${mutationId}`;
}

function projectCommand(command: WorkReportSaveCommand): WorkReportSaveCommand {
  const { mutationId, expectedRevision, section } = command;
  switch (section) {
    case 'workingCopy': return { mutationId, expectedRevision, section, content: projectContent(command.content) };
    case 'officeNotes': return { mutationId, expectedRevision, section, officeNotes: command.officeNotes };
    case 'handlingState': return { mutationId, expectedRevision: command.expectedRevision, section, handlingState: command.handlingState };
  }
}

function projectContent({ title, site, entries }: WorkReportWorkingContent): WorkReportWorkingContent {
  const { name, address, organizationName } = site;
  return {
    title,
    site: {
      ...(name === undefined ? {} : { name }),
      ...(address === undefined ? {} : { address }),
      ...(organizationName === undefined ? {} : { organizationName }),
    },
    entries: entries.map(({ entryId, workDate, description, workHoursHundredths, materials }) => ({
      entryId,
      ...(workDate === undefined ? {} : { workDate }),
      ...(description === undefined ? {} : { description }),
      ...(workHoursHundredths === undefined ? {} : { workHoursHundredths }),
      ...(materials === undefined ? {} : {
        materials: materials.map(({ materialId, name, quantityHundredths, unit }) => ({
          materialId, name, quantityHundredths, unit,
        })),
      }),
    })),
  };
}
