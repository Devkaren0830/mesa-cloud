ALTER TABLE restaurants
    ADD COLUMN IF NOT EXISTS floor_plan jsonb NOT NULL
    DEFAULT '{"objects":[]}'::jsonb;
