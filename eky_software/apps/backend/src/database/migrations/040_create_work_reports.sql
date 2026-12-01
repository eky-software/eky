-- Work Reports uses the same company-scoped SQLite snapshot as other business data.
-- Protected tables have no hidden rowid that REPLACE could target instead of the business key.
CREATE TABLE work_reports (
  company_id TEXT NOT NULL
    CONSTRAINT wr_company_id_check CHECK (typeof(company_id) = 'text' AND length(CAST(company_id AS BLOB)) BETWEEN 1 AND 600),
  report_id TEXT NOT NULL
    CONSTRAINT wr_report_id_check CHECK (report_id GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(report_id AS BLOB)) = 36
      AND length(replace(report_id, '-', '')) = 32
      AND replace(report_id, '-', '') NOT GLOB '*[^0-9a-f]*'),
  report_schema_version INTEGER NOT NULL
    CONSTRAINT wr_report_schema_version_check CHECK (typeof(report_schema_version) = 'integer' AND report_schema_version BETWEEN 1 AND 1),
  original_json TEXT NOT NULL
    CONSTRAINT wr_original_json_check CHECK (typeof(original_json) = 'text' AND length(CAST(original_json AS BLOB)) BETWEEN 1 AND 262144),
  source_environment_id TEXT NOT NULL
    CONSTRAINT wr_source_environment_id_check CHECK (typeof(source_environment_id) = 'text' AND length(CAST(source_environment_id AS BLOB)) BETWEEN 1 AND 64),
  source_cloud_company_id TEXT NOT NULL
    CONSTRAINT wr_source_cloud_company_id_check CHECK (typeof(source_cloud_company_id) = 'text' AND length(CAST(source_cloud_company_id AS BLOB)) BETWEEN 1 AND 128),
  submitted_by_uid TEXT NOT NULL
    CONSTRAINT wr_submitted_by_uid_check CHECK (typeof(submitted_by_uid) = 'text' AND length(CAST(submitted_by_uid AS BLOB)) BETWEEN 1 AND 512),
  cloud_received_at TEXT NOT NULL
    CONSTRAINT wr_cloud_received_at_check CHECK (typeof(cloud_received_at) = 'text' AND length(CAST(cloud_received_at AS BLOB)) BETWEEN 27 AND 27),
  local_imported_at TEXT NOT NULL
    CONSTRAINT wr_local_imported_at_check CHECK (typeof(local_imported_at) = 'text' AND length(CAST(local_imported_at AS BLOB)) BETWEEN 24 AND 24),
  original_title TEXT NOT NULL
    CONSTRAINT wr_original_title_check CHECK (typeof(original_title) = 'text' AND length(CAST(original_title AS BLOB)) BETWEEN 1 AND 600),
  original_site_name TEXT
    CONSTRAINT wr_original_site_name_check CHECK (original_site_name IS NULL OR (typeof(original_site_name) = 'text' AND length(CAST(original_site_name AS BLOB)) BETWEEN 0 AND 1500)),
  original_site_address TEXT
    CONSTRAINT wr_original_site_address_check CHECK (original_site_address IS NULL OR (typeof(original_site_address) = 'text' AND length(CAST(original_site_address AS BLOB)) BETWEEN 0 AND 1500)),
  original_site_organization_name TEXT
    CONSTRAINT wr_original_site_organization_name_check CHECK (original_site_organization_name IS NULL OR (typeof(original_site_organization_name) = 'text' AND length(CAST(original_site_organization_name AS BLOB)) BETWEEN 0 AND 1500)),
  PRIMARY KEY (company_id, report_id)
) WITHOUT ROWID;

CREATE TABLE work_report_working_copies (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  title TEXT NOT NULL
    CONSTRAINT wr_copy_title_check CHECK (typeof(title) = 'text' AND length(CAST(title AS BLOB)) BETWEEN 1 AND 600),
  site_name TEXT
    CONSTRAINT wr_copy_site_name_check CHECK (site_name IS NULL OR (typeof(site_name) = 'text' AND length(CAST(site_name AS BLOB)) BETWEEN 0 AND 1500)),
  site_address TEXT
    CONSTRAINT wr_copy_site_address_check CHECK (site_address IS NULL OR (typeof(site_address) = 'text' AND length(CAST(site_address AS BLOB)) BETWEEN 0 AND 1500)),
  site_organization_name TEXT
    CONSTRAINT wr_copy_site_organization_name_check CHECK (site_organization_name IS NULL OR (typeof(site_organization_name) = 'text' AND length(CAST(site_organization_name AS BLOB)) BETWEEN 0 AND 1500)),
  revision TEXT NOT NULL
    CONSTRAINT wr_copy_revision_check CHECK (revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(revision AS BLOB)) = 36
      AND length(replace(revision, '-', '')) = 32
      AND replace(revision, '-', '') NOT GLOB '*[^0-9a-f]*'),
  updated_by_actor_id TEXT NOT NULL
    CONSTRAINT wr_copy_updated_by_actor_id_check CHECK (typeof(updated_by_actor_id) = 'text' AND length(CAST(updated_by_actor_id AS BLOB)) BETWEEN 1 AND 600),
  updated_at TEXT NOT NULL
    CONSTRAINT wr_copy_updated_at_check CHECK (typeof(updated_at) = 'text' AND length(CAST(updated_at AS BLOB)) BETWEEN 24 AND 24),
  PRIMARY KEY (company_id, report_id),
  FOREIGN KEY (company_id, report_id) REFERENCES work_reports (company_id, report_id)
);

CREATE TABLE work_report_working_entries (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  entry_id TEXT NOT NULL
    CONSTRAINT wr_entry_entry_id_check CHECK (entry_id GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(entry_id AS BLOB)) = 36
      AND length(replace(entry_id, '-', '')) = 32
      AND replace(entry_id, '-', '') NOT GLOB '*[^0-9a-f]*'),
  position INTEGER NOT NULL
    CONSTRAINT wr_entry_position_check CHECK (typeof(position) = 'integer' AND position BETWEEN 0 AND 199),
  work_date TEXT
    CONSTRAINT wr_entry_work_date_check CHECK (work_date IS NULL OR (typeof(work_date) = 'text' AND length(CAST(work_date AS BLOB)) BETWEEN 10 AND 10)),
  description TEXT
    CONSTRAINT wr_entry_description_check CHECK (description IS NULL OR (typeof(description) = 'text' AND length(CAST(description AS BLOB)) BETWEEN 0 AND 15000)),
  work_hours_hundredths INTEGER
    CONSTRAINT wr_entry_work_hours_hundredths_check CHECK (work_hours_hundredths IS NULL OR (typeof(work_hours_hundredths) = 'integer' AND work_hours_hundredths BETWEEN 1 AND 2400)),
  PRIMARY KEY (company_id, report_id, entry_id),
  UNIQUE (company_id, report_id, position),
  FOREIGN KEY (company_id, report_id) REFERENCES work_report_working_copies (company_id, report_id)
);

CREATE TABLE work_report_working_materials (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  material_id TEXT NOT NULL
    CONSTRAINT wr_material_material_id_check CHECK (material_id GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(material_id AS BLOB)) = 36
      AND length(replace(material_id, '-', '')) = 32
      AND replace(material_id, '-', '') NOT GLOB '*[^0-9a-f]*'),
  entry_id TEXT NOT NULL,
  position INTEGER NOT NULL
    CONSTRAINT wr_material_position_check CHECK (typeof(position) = 'integer' AND position BETWEEN 0 AND 499),
  name TEXT NOT NULL
    CONSTRAINT wr_material_name_check CHECK (typeof(name) = 'text' AND length(CAST(name AS BLOB)) BETWEEN 1 AND 15000),
  quantity_hundredths INTEGER NOT NULL
    CONSTRAINT wr_material_quantity_hundredths_check CHECK (typeof(quantity_hundredths) = 'integer' AND quantity_hundredths BETWEEN 1 AND 99999999),
  unit TEXT NOT NULL
    CONSTRAINT wr_material_unit_check CHECK (typeof(unit) = 'text' AND length(CAST(unit AS BLOB)) BETWEEN 1 AND 24),
  PRIMARY KEY (company_id, report_id, material_id),
  UNIQUE (company_id, report_id, entry_id, position),
  FOREIGN KEY (company_id, report_id, entry_id)
    REFERENCES work_report_working_entries (company_id, report_id, entry_id)
);

CREATE TABLE work_report_office_notes (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  text TEXT NOT NULL
    CONSTRAINT wr_notes_text_check CHECK (typeof(text) = 'text' AND length(CAST(text AS BLOB)) BETWEEN 0 AND 30000),
  revision TEXT NOT NULL
    CONSTRAINT wr_notes_revision_check CHECK (revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(revision AS BLOB)) = 36
      AND length(replace(revision, '-', '')) = 32
      AND replace(revision, '-', '') NOT GLOB '*[^0-9a-f]*'),
  updated_by_actor_id TEXT NOT NULL
    CONSTRAINT wr_notes_updated_by_actor_id_check CHECK (typeof(updated_by_actor_id) = 'text' AND length(CAST(updated_by_actor_id AS BLOB)) BETWEEN 1 AND 600),
  updated_at TEXT NOT NULL
    CONSTRAINT wr_notes_updated_at_check CHECK (typeof(updated_at) = 'text' AND length(CAST(updated_at AS BLOB)) BETWEEN 24 AND 24),
  PRIMARY KEY (company_id, report_id),
  FOREIGN KEY (company_id, report_id) REFERENCES work_reports (company_id, report_id)
);

CREATE TABLE work_report_local_state (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  handling_state TEXT NOT NULL
    CONSTRAINT wr_state_handling_state_check CHECK (handling_state IN ('unhandled', 'handled')),
  revision TEXT NOT NULL
    CONSTRAINT wr_state_revision_check CHECK (revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(revision AS BLOB)) = 36
      AND length(replace(revision, '-', '')) = 32
      AND replace(revision, '-', '') NOT GLOB '*[^0-9a-f]*'),
  updated_by_actor_id TEXT NOT NULL
    CONSTRAINT wr_state_updated_by_actor_id_check CHECK (typeof(updated_by_actor_id) = 'text' AND length(CAST(updated_by_actor_id AS BLOB)) BETWEEN 1 AND 600),
  updated_at TEXT NOT NULL
    CONSTRAINT wr_state_updated_at_check CHECK (typeof(updated_at) = 'text' AND length(CAST(updated_at AS BLOB)) BETWEEN 24 AND 24),
  PRIMARY KEY (company_id, report_id),
  FOREIGN KEY (company_id, report_id) REFERENCES work_reports (company_id, report_id)
);

CREATE TABLE work_report_mutation_receipts (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  mutation_id TEXT NOT NULL
    CONSTRAINT wr_receipt_mutation_id_check CHECK (mutation_id GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(mutation_id AS BLOB)) = 36
      AND length(replace(mutation_id, '-', '')) = 32
      AND replace(mutation_id, '-', '') NOT GLOB '*[^0-9a-f]*'),
  section TEXT NOT NULL
    CONSTRAINT wr_receipt_section_check CHECK (section IN ('workingCopy', 'officeNotes', 'handlingState')),
  actor_id TEXT NOT NULL
    CONSTRAINT wr_receipt_actor_id_check CHECK (typeof(actor_id) = 'text' AND length(CAST(actor_id AS BLOB)) BETWEEN 1 AND 600),
  comparison_version INTEGER NOT NULL
    CONSTRAINT wr_receipt_comparison_version_check CHECK (typeof(comparison_version) = 'integer' AND comparison_version BETWEEN 1 AND 1),
  request_sha256 TEXT NOT NULL
    CONSTRAINT wr_receipt_request_sha256_check CHECK (typeof(request_sha256) = 'text' AND length(CAST(request_sha256 AS BLOB)) BETWEEN 64 AND 64
      AND request_sha256 NOT GLOB '*[^0-9a-f]*'),
  expected_revision TEXT
    CONSTRAINT wr_receipt_expected_revision_check CHECK (expected_revision IS NULL OR (expected_revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(expected_revision AS BLOB)) = 36
      AND length(replace(expected_revision, '-', '')) = 32
      AND replace(expected_revision, '-', '') NOT GLOB '*[^0-9a-f]*')),
  outcome TEXT NOT NULL
    CONSTRAINT wr_receipt_outcome_check CHECK (outcome IN ('changed', 'unchanged')),
  result_revision TEXT
    CONSTRAINT wr_receipt_result_revision_check CHECK (result_revision IS NULL OR (result_revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(result_revision AS BLOB)) = 36
      AND length(replace(result_revision, '-', '')) = 32
      AND replace(result_revision, '-', '') NOT GLOB '*[^0-9a-f]*')),
  committed_at TEXT NOT NULL
    CONSTRAINT wr_receipt_committed_at_check CHECK (typeof(committed_at) = 'text' AND length(CAST(committed_at AS BLOB)) BETWEEN 24 AND 24),
  PRIMARY KEY (company_id, report_id, mutation_id),
  FOREIGN KEY (company_id, report_id) REFERENCES work_reports (company_id, report_id),
  CONSTRAINT wr_receipt_revisions_check CHECK (
    (section <> 'handlingState' OR (expected_revision IS NOT NULL AND result_revision IS NOT NULL))
    AND ((outcome = 'unchanged' AND expected_revision IS result_revision)
      OR (outcome = 'changed' AND result_revision IS NOT NULL AND result_revision IS NOT expected_revision))
  )
) WITHOUT ROWID;

CREATE TABLE work_report_audit_events (
  company_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  event_id TEXT NOT NULL
    CONSTRAINT wr_audit_event_id_check CHECK (event_id GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(event_id AS BLOB)) = 36
      AND length(replace(event_id, '-', '')) = 32
      AND replace(event_id, '-', '') NOT GLOB '*[^0-9a-f]*'),
  action TEXT NOT NULL
    CONSTRAINT wr_audit_action_check CHECK (action IN ('reportImported', 'workingCopyChanged', 'officeNotesChanged', 'handlingStateChanged')),
  actor_id TEXT NOT NULL
    CONSTRAINT wr_audit_actor_id_check CHECK (typeof(actor_id) = 'text' AND length(CAST(actor_id AS BLOB)) BETWEEN 1 AND 600),
  occurred_at TEXT NOT NULL
    CONSTRAINT wr_audit_occurred_at_check CHECK (typeof(occurred_at) = 'text' AND length(CAST(occurred_at AS BLOB)) BETWEEN 24 AND 24),
  mutation_id TEXT
    CONSTRAINT wr_audit_mutation_id_check CHECK (mutation_id IS NULL OR (mutation_id GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(mutation_id AS BLOB)) = 36
      AND length(replace(mutation_id, '-', '')) = 32
      AND replace(mutation_id, '-', '') NOT GLOB '*[^0-9a-f]*')),
  previous_revision TEXT
    CONSTRAINT wr_audit_previous_revision_check CHECK (previous_revision IS NULL OR (previous_revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(previous_revision AS BLOB)) = 36
      AND length(replace(previous_revision, '-', '')) = 32
      AND replace(previous_revision, '-', '') NOT GLOB '*[^0-9a-f]*')),
  result_revision TEXT NOT NULL
    CONSTRAINT wr_audit_result_revision_check CHECK (result_revision GLOB '????????-????-4???-[89ab]???-????????????'
      AND length(CAST(result_revision AS BLOB)) = 36
      AND length(replace(result_revision, '-', '')) = 32
      AND replace(result_revision, '-', '') NOT GLOB '*[^0-9a-f]*'),
  PRIMARY KEY (company_id, event_id),
  FOREIGN KEY (company_id, report_id) REFERENCES work_reports (company_id, report_id),
  CONSTRAINT wr_audit_revisions_check CHECK (
    (action = 'reportImported' AND mutation_id IS NULL AND previous_revision IS NULL)
    OR (action <> 'reportImported' AND mutation_id IS NOT NULL AND result_revision IS NOT previous_revision
      AND (action <> 'handlingStateChanged' OR previous_revision IS NOT NULL))
  )
) WITHOUT ROWID;

CREATE INDEX work_reports_received_order
  ON work_reports (company_id, cloud_received_at, report_id);
CREATE INDEX work_report_state_group
  ON work_report_local_state (company_id, handling_state, report_id);
CREATE INDEX work_report_receipt_retention
  ON work_report_mutation_receipts (company_id, committed_at, report_id, mutation_id);
CREATE INDEX work_report_audit_report_order
  ON work_report_audit_events (company_id, report_id, occurred_at, event_id);
CREATE UNIQUE INDEX work_report_audit_one_import
  ON work_report_audit_events (company_id, report_id)
  WHERE action = 'reportImported';

-- Existing keys must not be overwritten even when recursive triggers are off.
CREATE TRIGGER work_reports_no_replace
BEFORE INSERT ON work_reports
WHEN EXISTS (
  SELECT 1 FROM work_reports
  WHERE company_id = NEW.company_id AND report_id = NEW.report_id
)
BEGIN
  SELECT RAISE(ABORT, 'work_reports_immutable');
END;

CREATE TRIGGER work_reports_no_update
BEFORE UPDATE ON work_reports
BEGIN
  SELECT RAISE(ABORT, 'work_reports_immutable');
END;

CREATE TRIGGER work_reports_no_delete
BEFORE DELETE ON work_reports
BEGIN
  SELECT RAISE(ABORT, 'work_reports_immutable');
END;

CREATE TRIGGER work_report_audit_events_no_replace
BEFORE INSERT ON work_report_audit_events
WHEN EXISTS (
  SELECT 1 FROM work_report_audit_events
  WHERE company_id = NEW.company_id AND event_id = NEW.event_id
)
OR (NEW.action = 'reportImported' AND EXISTS (
  SELECT 1 FROM work_report_audit_events
  WHERE company_id = NEW.company_id AND report_id = NEW.report_id AND action = 'reportImported'
))
BEGIN
  SELECT RAISE(ABORT, 'work_report_audit_events_append_only');
END;

CREATE TRIGGER work_report_audit_events_no_update
BEFORE UPDATE ON work_report_audit_events
BEGIN
  SELECT RAISE(ABORT, 'work_report_audit_events_append_only');
END;

CREATE TRIGGER work_report_audit_events_no_delete
BEFORE DELETE ON work_report_audit_events
BEGIN
  SELECT RAISE(ABORT, 'work_report_audit_events_append_only');
END;

CREATE TRIGGER work_report_mutation_receipts_no_replace
BEFORE INSERT ON work_report_mutation_receipts
WHEN EXISTS (
  SELECT 1 FROM work_report_mutation_receipts
  WHERE company_id = NEW.company_id AND report_id = NEW.report_id AND mutation_id = NEW.mutation_id
)
BEGIN
  SELECT RAISE(ABORT, 'work_report_mutation_receipts_immutable');
END;

CREATE TRIGGER work_report_mutation_receipts_no_update
BEFORE UPDATE ON work_report_mutation_receipts
BEGIN
  SELECT RAISE(ABORT, 'work_report_mutation_receipts_immutable');
END;
