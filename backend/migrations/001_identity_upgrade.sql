-- Identity role upgrade: link new identity to predecessor + support lifecycle transitions and email reuse.
-- Run after base schema.sql.

-- 1. Cross-reference from new identity back to the upgraded-from record
ALTER TABLE identities
  ADD COLUMN IF NOT EXISTS upgraded_from_id VARCHAR(15)
    REFERENCES identities (identity_id);

CREATE INDEX IF NOT EXISTS idx_identities_upgraded_from
  ON identities (upgraded_from_id)
  WHERE upgraded_from_id IS NOT NULL;

-- 2. Allow pending -> inactive (upgrade before activation)
CREATE OR REPLACE FUNCTION validate_status_transition(
    p_old   identity_status,
    p_new   identity_status
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN CASE
        WHEN p_old = 'pending'   AND p_new = 'active'     THEN TRUE
        WHEN p_old = 'pending'   AND p_new = 'inactive'   THEN TRUE   -- role upgrade
        WHEN p_old = 'active'    AND p_new = 'suspended'  THEN TRUE
        WHEN p_old = 'suspended' AND p_new = 'active'     THEN TRUE
        WHEN p_old = 'active'    AND p_new = 'inactive'   THEN TRUE
        WHEN p_old = 'inactive'  AND p_new = 'archived'   THEN TRUE
        ELSE FALSE
    END;
END;
$$;

-- 3. Same person may reuse personal_email on the new row while the old row stays inactive (audit).
-- Drop old uniqueness enforcement (handle both constraint and index variants)
ALTER TABLE identities DROP CONSTRAINT IF EXISTS uq_identities_personal_email_active_lifecycle;
ALTER TABLE identities DROP CONSTRAINT IF EXISTS uq_identitites_email;
DROP INDEX IF EXISTS uq_identities_personal_email_active_lifecycle;

-- New partial unique index: email must be unique only among non-inactive/non-archived identities.
-- This enables upgrades to reuse the same email once the old row is marked inactive.
DROP INDEX IF EXISTS uq_identities_email_active;
CREATE UNIQUE INDEX uq_identities_email_active
  ON identities (personal_email)
  WHERE status NOT IN ('inactive', 'archived');
