ALTER TABLE work_report_mutation_receipts
  ADD COLUMN retention_not_before_ms INTEGER
    CONSTRAINT wr_receipt_retention_not_before_ms_check CHECK (
      retention_not_before_ms IS NULL OR (
        typeof(retention_not_before_ms) = 'integer'
        AND retention_not_before_ms BETWEEN 604800000 AND 9007199254740991
      )
    );

CREATE TABLE work_report_receipt_elapsed_clock (
  singleton_key INTEGER PRIMARY KEY CHECK (singleton_key = 1),
  observed_ms INTEGER NOT NULL
    CONSTRAINT wr_receipt_clock_observed_ms_check CHECK (
      -- MAX_SAFE_INTEGER minus one seven-day window, leaving room for a new guard.
      typeof(observed_ms) = 'integer' AND observed_ms BETWEEN 0 AND 9007198649940991
    )
) WITHOUT ROWID;

INSERT INTO work_report_receipt_elapsed_clock (singleton_key, observed_ms) VALUES (1, 0);

DROP INDEX work_report_receipt_retention;

CREATE INDEX work_report_receipts_unprotected_utc
  ON work_report_mutation_receipts (company_id, committed_at, report_id, mutation_id)
  WHERE retention_not_before_ms IS NULL;

CREATE INDEX work_report_receipts_protected_utc
  ON work_report_mutation_receipts (company_id, committed_at, report_id, mutation_id)
  WHERE retention_not_before_ms IS NOT NULL;
