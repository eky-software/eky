import { useId } from 'react';
import type { WorkReportField } from '@eky/api-client';
import { uiText } from '../../../i18n/fi.js';
import type { WorkReportEditor } from '../hooks/workReportEditor.js';
import {
  editorLimits, hasEditorText, inspectWorkingDraft, validDate, type EntryDraft, type FieldIssue, type MaterialDraft, type WorkingDraft,
} from '../hooks/workReportEditorForm.js';
import type { SaveSectionSnapshot } from '../hooks/workReportSaveSection.js';
import { WorkReportTime } from './WorkReportTime.js';
import { WorkReportTotals } from './WorkReportContentView.js';
import styles from './WorkReportDetailView.module.css';

const labels = uiText.workReports;
const copy = labels.editor;

export function WorkReportEditorFields({ state, editor, disabled, createId }: {
  state: SaveSectionSnapshot<WorkingDraft>;
  editor: Pick<WorkReportEditor, 'changeWorking'>;
  disabled: boolean;
  createId(): string;
}): React.JSX.Element {
  const { value, confirmed } = state;
  const { content, issues } = inspectWorkingDraft(value);
  const allIssues: FieldIssue[] = [...issues, ...state.fields.map(issue => ({ ...issue, reason: 'server' as const }))];
  const issue = (field: WorkReportField, entryId?: string, materialId?: string) =>
    allIssues.find(candidate => candidate.field === field && candidate.entryId === entryId && candidate.materialId === materialId);
  const setEntry = (entryId: string, update: (entry: EntryDraft) => EntryDraft) =>
    editor.changeWorking(previous => ({
      ...previous, entries: previous.entries.map(entry => entry.entryId === entryId ? update(entry) : entry),
    }));
  const materialCount = value.entries.reduce((sum, entry) => sum + (entry.materials?.length ?? 0), 0);

  return (
    <fieldset className={styles.editorFields} disabled={disabled}>
      <legend>{copy.localVersion}</legend>
      <div className={styles.fieldGrid}>
        <WorkReportFieldInput label={labels.title} value={value.title} issue={issue('title')}
          onChange={title => editor.changeWorking(previous => ({ ...previous, title }))} />
        {(['name', 'address', 'organizationName'] as const).map((key, index) => (
          <WorkReportFieldInput key={key} label={[copy.siteName, labels.address, labels.organization][index] ?? key}
            value={value.site[key] ?? ''} issue={issue(`site.${key}`) ?? (key === 'organizationName' ? undefined : issue('site'))}
            onChange={text => editor.changeWorking(previous => ({ ...previous, site: { ...previous.site, [key]: text } }))} />
        ))}
      </div>
      <WorkReportTotals entries={content.entries} />
      <section>
        <h3>{labels.entries}</h3>
        {issue('entries') || issue('form') ? <p role="alert">{copy.invalid}</p> : null}
        <ol className={styles.entries}>
          {value.entries.map((entry, index) => {
            const { entryId } = entry;
            const saved = confirmed.entries.find(row => row.entryId === entryId);
            return (
              <li key={entryId}>
                <details open>
                  <summary>{labels.entry(index + 1)}{entry.workDate ? <> · {validDate(entry.workDate) ? <WorkReportTime value={entry.workDate} calendarDate /> : entry.workDate}</> : null}</summary>
                  <div className={styles.editorFields}>
                    <div className={styles.fieldGrid}>
                      <WorkReportFieldInput type="date" label={copy.date} value={entry.workDate ?? ''} issue={issue('entry.workDate', entryId)}
                        onChange={workDate => setEntry(entryId, row => ({ ...row, workDate }))} />
                      <WorkReportFieldInput label={copy.hours} value={entry.hours} inputMode="decimal"
                        issue={issue('entry.workHoursHundredths', entryId)} onChange={hours => setEntry(entryId, row => ({ ...row, hours }))} />
                    </div>
                    <WorkReportFieldInput multiline label={copy.description} value={entry.description ?? ''}
                      issue={issue('entry.description', entryId)} onChange={description => setEntry(entryId, row => ({ ...row, description }))} />
                    {entry.materials?.map(material => {
                      const { materialId } = material;
                      const setMaterial = (update: Partial<MaterialDraft>) => setEntry(entryId, row => ({
                        ...row, materials: (row.materials ?? []).map(item => item.materialId === materialId ? { ...item, ...update } : item),
                      }));
                      return (
                        <div className={styles.materialFields} key={materialId}>
                          <WorkReportFieldInput label={labels.material} value={material.name} issue={issue('material.name', entryId, materialId)}
                            onChange={name => setMaterial({ name })} />
                          <WorkReportFieldInput label={labels.quantity} value={material.quantity} inputMode="decimal"
                            issue={issue('material.quantityHundredths', entryId, materialId)} onChange={quantity => setMaterial({ quantity })} />
                          <WorkReportFieldInput label={copy.unit} value={material.unit} issue={issue('material.unit', entryId, materialId)}
                            onChange={unit => setMaterial({ unit })} />
                          <button type="button" className="secondary-action" onClick={() => {
                            const hasValue = saved?.materials?.some(row => row.materialId === materialId) ||
                              hasEditorText(material.name) || material.quantity !== '' || hasEditorText(material.unit);
                            if (!hasValue || window.confirm(copy.confirmMaterialRemoval)) {
                              setEntry(entryId, ({ materials, ...row }) => {
                                const remaining = materials?.filter(item => item.materialId !== materialId) ?? [];
                                return remaining.length === 0 && saved?.materials === undefined ? row : { ...row, materials: remaining };
                              });
                            }
                          }}>{copy.removeMaterial}</button>
                        </div>
                      );
                    })}
                    {issue('entry.materials', entryId) ? <p role="alert">{copy.invalid}</p> : null}
                    <div className={styles.actions}>
                      <button type="button" className="secondary-action" disabled={materialCount >= editorLimits.materials} onClick={() => {
                        const material: MaterialDraft = { materialId: createId(), name: '', quantity: '', unit: '' };
                        setEntry(entryId, row => ({ ...row, materials: [...(row.materials ?? []), material] }));
                      }}>{copy.addMaterial}</button>
                      <button type="button" className="secondary-action" onClick={() => {
                        if (!saved && !entry.workDate && !hasEditorText(entry.description) && !entry.hours && !entry.materials?.length ||
                          window.confirm(copy.confirmEntryRemoval)) {
                          editor.changeWorking(previous => ({ ...previous, entries: previous.entries.filter(row => row.entryId !== entryId) }));
                        }
                      }}>{copy.removeEntry}</button>
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
        <button type="button" className="secondary-action" disabled={value.entries.length >= editorLimits.entries} onClick={() => {
          const entry: EntryDraft = { entryId: createId(), hours: '' };
          editor.changeWorking(previous => ({ ...previous, entries: [...previous.entries, entry] }));
        }}>{copy.addEntry}</button>
      </section>
    </fieldset>
  );
}

export function WorkReportFieldInput({ label, value, issue, onChange, multiline = false, inputMode, type = 'text' }: {
  label: string;
  value: string;
  issue: FieldIssue | undefined;
  onChange(value: string): void;
  multiline?: boolean;
  inputMode?: 'decimal';
  type?: 'text' | 'date';
}): React.JSX.Element {
  const id = useId();
  const errorId = `${id}-error`;
  const attributes = { id, value, 'aria-invalid': issue !== undefined, 'aria-describedby': issue ? errorId : undefined };
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...attributes} rows={3} onChange={event => onChange(event.currentTarget.value)} />
        : <input {...attributes} type={type} max={type === 'date' ? '9999-12-31' : undefined} inputMode={inputMode} onChange={event => onChange(event.currentTarget.value)} />}
      {issue === undefined ? null : <p className="error-message" id={errorId}>
        {issue.field === 'site' && issue.reason === 'required' ? copy.siteRequired : copy.errors[issue.reason]}
      </p>}
    </div>
  );
}
