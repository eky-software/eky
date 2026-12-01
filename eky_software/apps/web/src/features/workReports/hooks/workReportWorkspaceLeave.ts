import type { WorkReportViewContext } from '@eky/api-client';
import type { WorkReportEditor, WorkReportEditorLeaveGuard, WorkReportEditorLeaveReason } from './workReportEditor.js';

export function createWorkReportWorkspaceLeave(context: WorkReportViewContext) {
  let editor: WorkReportEditor | undefined;
  let active: { reason: WorkReportEditorLeaveReason; editor: WorkReportEditor | undefined } | undefined;

  const guard: WorkReportEditorLeaveGuard = {
    context,
    async prepareLeave(reason) {
      if (active || editor?.getSnapshot().leaving) return 'blocked';
      const attempt = { reason, editor };
      active = attempt;
      if (editor === undefined) return 'ready';
      const result = await editor.prepareLeave(reason);
      if (active !== attempt) return 'blocked';
      if (result === 'blocked') active = undefined;
      return result;
    },
    cancelPrepareLeave() {
      const attempt = active;
      active = undefined;
      attempt?.editor?.cancelPrepareLeave();
    },
  };

  return {
    guard,
    locked: () => active !== undefined,
    setEditor(next: WorkReportEditor | undefined) {
      editor = next;
      if (active && next && active.editor !== next) {
        // A report read may finish after the workspace already answered ready.
        // A newly hydrated editor is clean; acquire its lock before it can render.
        active.editor = next;
        void next.prepareLeave(active.reason);
      }
    },
  };
}
