ALTER TABLE dining_tables
    ADD COLUMN IF NOT EXISTS manually_occupied boolean NOT NULL DEFAULT false;
