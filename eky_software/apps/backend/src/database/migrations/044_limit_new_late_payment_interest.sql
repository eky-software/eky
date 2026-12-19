-- Validate new input without rewriting historical settings, drafts or invoice snapshots.
-- AFTER INSERT lets an upsert keep the original rate when only the reminder period changes.
CREATE TRIGGER invoice_payment_settings_limit_interest_insert
AFTER INSERT ON invoice_payment_settings
WHEN typeof(NEW.default_late_payment_interest_basis_points) <> 'integer'
  OR NEW.default_late_payment_interest_basis_points NOT BETWEEN 0 AND 10000
BEGIN
  SELECT RAISE(ABORT, 'Invalid default late payment interest');
END;

CREATE TRIGGER invoice_payment_settings_limit_interest_update
BEFORE UPDATE OF company_id, default_late_payment_interest_basis_points ON invoice_payment_settings
WHEN (NEW.company_id IS NOT OLD.company_id
      OR NEW.default_late_payment_interest_basis_points IS NOT OLD.default_late_payment_interest_basis_points)
  AND (typeof(NEW.default_late_payment_interest_basis_points) <> 'integer'
       OR NEW.default_late_payment_interest_basis_points NOT BETWEEN 0 AND 10000)
BEGIN
  SELECT RAISE(ABORT, 'Invalid default late payment interest');
END;

CREATE TRIGGER invoice_drafts_limit_interest_insert
AFTER INSERT ON invoice_drafts
WHEN typeof(NEW.late_payment_interest_basis_points) <> 'integer'
  OR NEW.late_payment_interest_basis_points NOT BETWEEN 0 AND 10000
BEGIN
  SELECT RAISE(ABORT, 'Invalid draft late payment interest');
END;

CREATE TRIGGER invoice_drafts_limit_interest_update
BEFORE UPDATE OF company_id, id, late_payment_interest_basis_points ON invoice_drafts
WHEN (NEW.company_id IS NOT OLD.company_id OR NEW.id IS NOT OLD.id
      OR NEW.late_payment_interest_basis_points IS NOT OLD.late_payment_interest_basis_points)
  AND (typeof(NEW.late_payment_interest_basis_points) <> 'integer'
       OR NEW.late_payment_interest_basis_points NOT BETWEEN 0 AND 10000)
BEGIN
  SELECT RAISE(ABORT, 'Invalid draft late payment interest');
END;
