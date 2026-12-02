BEGIN;

ALTER TABLE customer_identities
    ADD COLUMN IF NOT EXISTS department text;

COMMIT;
