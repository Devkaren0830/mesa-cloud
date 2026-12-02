BEGIN;

ALTER TABLE customer_identities
    ADD COLUMN IF NOT EXISTS city text,
    ADD COLUMN IF NOT EXISTS country text;

COMMIT;
