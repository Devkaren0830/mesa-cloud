ALTER TABLE dining_tables
    ADD COLUMN IF NOT EXISTS layout_x integer,
    ADD COLUMN IF NOT EXISTS layout_y integer,
    ADD COLUMN IF NOT EXISTS layout_shape text NOT NULL DEFAULT 'round';

ALTER TABLE dining_tables
    DROP CONSTRAINT IF EXISTS dining_tables_layout_x_range,
    DROP CONSTRAINT IF EXISTS dining_tables_layout_y_range,
    DROP CONSTRAINT IF EXISTS dining_tables_layout_shape_valid;

ALTER TABLE dining_tables
    ADD CONSTRAINT dining_tables_layout_x_range CHECK (layout_x IS NULL OR layout_x BETWEEN 0 AND 980),
    ADD CONSTRAINT dining_tables_layout_y_range CHECK (layout_y IS NULL OR layout_y BETWEEN 0 AND 10000),
    ADD CONSTRAINT dining_tables_layout_shape_valid CHECK (layout_shape IN ('round', 'square'));
