CREATE TABLE invoice_list_hidden (
  company_id TEXT NOT NULL CHECK (length(trim(company_id)) > 0),
  invoice_id TEXT NOT NULL CHECK (length(trim(invoice_id)) > 0),
  hidden_at TEXT NOT NULL CHECK (length(trim(hidden_at)) > 0),
  hidden_by TEXT NOT NULL CHECK (length(trim(hidden_by)) > 0 AND length(hidden_by) <= 200),
  PRIMARY KEY (company_id, invoice_id),
  FOREIGN KEY (company_id, invoice_id) REFERENCES invoices (company_id, id) ON DELETE RESTRICT
);

CREATE TABLE invoice_list_preferences (
  company_id TEXT NOT NULL PRIMARY KEY CHECK (length(trim(company_id)) > 0),
  show_hidden_sent_invoices INTEGER NOT NULL DEFAULT 0
    CHECK (typeof(show_hidden_sent_invoices) = 'integer' AND show_hidden_sent_invoices IN (0, 1)),
  updated_at TEXT NOT NULL CHECK (length(trim(updated_at)) > 0),
  updated_by TEXT NOT NULL CHECK (length(trim(updated_by)) > 0 AND length(updated_by) <= 200)
);

CREATE TABLE invoice_list_visibility_events (
  id TEXT NOT NULL PRIMARY KEY CHECK (length(trim(id)) > 0),
  company_id TEXT NOT NULL CHECK (length(trim(company_id)) > 0),
  invoice_id TEXT NOT NULL CHECK (length(trim(invoice_id)) > 0),
  actor_user_id TEXT NOT NULL CHECK (length(trim(actor_user_id)) > 0 AND length(actor_user_id) <= 200),
  created_at TEXT NOT NULL CHECK (length(trim(created_at)) > 0),
  hidden INTEGER NOT NULL CHECK (typeof(hidden) = 'integer' AND hidden IN (0, 1)),
  FOREIGN KEY (company_id, invoice_id) REFERENCES invoices (company_id, id) ON DELETE RESTRICT
) WITHOUT ROWID;

CREATE INDEX invoice_list_visibility_events_company_created_index
ON invoice_list_visibility_events (company_id, created_at DESC, id DESC);

CREATE INDEX invoice_list_visibility_events_company_invoice_index
ON invoice_list_visibility_events (company_id, invoice_id, created_at DESC, id DESC);

CREATE TRIGGER invoice_list_hidden_require_sent_standard
BEFORE INSERT ON invoice_list_hidden
WHEN NOT EXISTS (
  SELECT 1 FROM invoices
  WHERE company_id = NEW.company_id AND id = NEW.invoice_id
    AND status = 'sent' AND invoice_kind = 'standard' AND credited_invoice_id IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'Only sent standard invoices can be hidden');
END;

CREATE TRIGGER invoice_list_hidden_prevent_update
BEFORE UPDATE ON invoice_list_hidden
BEGIN
  SELECT RAISE(ABORT, 'Remove the visibility marker to restore an invoice');
END;

CREATE TRIGGER invoice_list_visibility_events_require_sent_standard
BEFORE INSERT ON invoice_list_visibility_events
WHEN NOT EXISTS (
  SELECT 1 FROM invoices
  WHERE company_id = NEW.company_id AND id = NEW.invoice_id
    AND status = 'sent' AND invoice_kind = 'standard' AND credited_invoice_id IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'Visibility events require a sent standard invoice');
END;

CREATE TRIGGER invoice_list_visibility_events_prevent_replace
BEFORE INSERT ON invoice_list_visibility_events
WHEN EXISTS (SELECT 1 FROM invoice_list_visibility_events WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'invoice list visibility events are append-only');
END;

CREATE TRIGGER invoice_list_visibility_events_prevent_update
BEFORE UPDATE ON invoice_list_visibility_events
BEGIN
  SELECT RAISE(ABORT, 'invoice list visibility events are append-only');
END;

CREATE TRIGGER invoice_list_visibility_events_prevent_delete
BEFORE DELETE ON invoice_list_visibility_events
BEGIN
  SELECT RAISE(ABORT, 'invoice list visibility events are append-only');
END;
