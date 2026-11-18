ALTER TABLE customer_reservations
    ADD COLUMN IF NOT EXISTS table_id uuid REFERENCES dining_tables(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ix_customer_reservations_table_date
    ON customer_reservations (restaurant_id, table_id, status, requested_at);
