DO $$
DECLARE
    existing_constraint record;
BEGIN
    FOR existing_constraint IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'orders'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%DineIn%'
          AND pg_get_constraintdef(oid) ILIKE '%table_id%'
    LOOP
        EXECUTE format('ALTER TABLE orders DROP CONSTRAINT %I', existing_constraint.conname);
    END LOOP;
END $$;

ALTER TABLE orders
    ADD CONSTRAINT orders_table_assignment_check
    CHECK (
        (order_type = 'DineIn' AND (created_by IS NULL OR table_id IS NOT NULL))
        OR (order_type <> 'DineIn' AND table_id IS NULL)
    );
