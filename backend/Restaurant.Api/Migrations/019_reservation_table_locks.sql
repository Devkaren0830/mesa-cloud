CREATE TABLE IF NOT EXISTS reservation_table_locks (
    restaurant_id uuid NOT NULL DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid REFERENCES restaurants(id),
    table_id uuid NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
    owner_key text NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (table_id)
);

CREATE INDEX IF NOT EXISTS ix_reservation_table_locks_expiry
    ON reservation_table_locks (restaurant_id, expires_at);

ALTER TABLE reservation_table_locks ALTER COLUMN restaurant_id
    SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;

ALTER TABLE reservation_table_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_table_locks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reservation_table_lock_tenant_access ON reservation_table_locks;
CREATE POLICY reservation_table_lock_tenant_access ON reservation_table_locks
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);
