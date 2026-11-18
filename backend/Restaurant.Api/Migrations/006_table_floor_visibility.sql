ALTER TABLE dining_tables
    ADD COLUMN IF NOT EXISTS layout_visible boolean NOT NULL DEFAULT true;
