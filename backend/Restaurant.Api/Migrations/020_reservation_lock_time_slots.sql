ALTER TABLE reservation_table_locks
    ADD COLUMN IF NOT EXISTS requested_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'reservation_table_locks'::regclass
          AND contype = 'p'
          AND pg_get_constraintdef(oid) <> 'PRIMARY KEY (table_id, owner_key)'
    ) THEN
        ALTER TABLE reservation_table_locks
            DROP CONSTRAINT reservation_table_locks_pkey;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'reservation_table_locks'::regclass
          AND contype = 'p'
    ) THEN
        ALTER TABLE reservation_table_locks
            ADD CONSTRAINT reservation_table_locks_pkey PRIMARY KEY (table_id, owner_key);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_reservation_table_locks_table_time
    ON reservation_table_locks (restaurant_id, table_id, requested_at, expires_at);
