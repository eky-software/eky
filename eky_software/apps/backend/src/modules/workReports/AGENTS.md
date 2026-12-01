# Work Reports module

Read the application AGENTS, the [module contract](../../../../../docs/modules/work-reports.md),
[ADR-0014](../../../../../docs/decisions/ADR-0014-desktop-work-reports-module.md)
and the applicable [Work Reports reading route](../../../../../docs/architecture/work-reports/README.md).
For writes and recovery, read the
[SQLite and restore contract](../../../../../docs/architecture/work-reports/desktop-storage-and-recovery.md).
Use the [quality and evidence rules](../../../../../docs/architecture/work-reports/quality-and-testing.md)
for receipts, audit, privacy and diagnostics.

- Own immutable worker originals, their receipt metadata, local working copies,
  office notes, handling state and their audit. Do not write another business
  module's data or import its repositories. Invoicing owns pricing and invoices.
- Keep domain independent of HTTP, SQLite, Electron and Firebase. Application
  owns use cases and narrow ports. Infrastructure owns SQL and bounded mapping.
- Only verified ActorContext identifies the active local company and actor.
  A cloud company binding is separate and does not give local view/write rights.
  Bind both company and report in SQL; do not take identity from a request.
- Replay never replaces original bytes, local state, an audit or a revision.
  A conflict, revoked authority or unknown write outcome does not grant a retry.
- Keep synthetic sources in tests. Do not copy original text, user or company
  identifiers, paths, tokens or raw errors into technical diagnostics.
- Verify changed company/session boundaries, preserved originals and rollback
  with synthetic tests. SQLite/restore work also needs the existing hardened
  Windows backup, inspect, restore, restart and comparison proof.
