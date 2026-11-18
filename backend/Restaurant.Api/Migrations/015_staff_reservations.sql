-- Reservas creadas por el personal y estado "Cancelled" (se conserva en el historial de la mesa).
DO $$
DECLARE
    constraint_name text;
BEGIN
    SELECT c.conname INTO constraint_name
    FROM pg_constraint c
    WHERE c.conrelid = 'customer_reservations'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%status%'
      AND pg_get_constraintdef(c.oid) NOT LIKE '%Cancelled%';
    IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE customer_reservations DROP CONSTRAINT %I', constraint_name);
        ALTER TABLE customer_reservations
            ADD CONSTRAINT customer_reservations_status_check
            CHECK (status IN ('Pending', 'Confirmed', 'Declined', 'Cancelled'));
    END IF;
END $$;

ALTER TABLE customer_reservations
    ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'Customer';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'customer_reservations'::regclass AND conname = 'customer_reservations_source_check'
    ) THEN
        ALTER TABLE customer_reservations
            ADD CONSTRAINT customer_reservations_source_check CHECK (source IN ('Customer', 'Staff'));
    END IF;
END $$;
