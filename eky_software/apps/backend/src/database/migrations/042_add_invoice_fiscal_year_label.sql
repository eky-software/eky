ALTER TABLE invoice_numbering_settings
ADD COLUMN fiscal_year_label TEXT NOT NULL DEFAULT 'start'
  CHECK (
    fiscal_year_label = 'start'
    OR (fiscal_year_label = 'end' AND mode = 'fiscalYearSequence')
  );
