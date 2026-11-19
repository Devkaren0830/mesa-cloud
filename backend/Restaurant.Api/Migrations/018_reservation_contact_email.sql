-- Correo opcional para avisar al cliente cuando su reserva se confirma, se rechaza o se cancela.
ALTER TABLE customer_reservations ADD COLUMN IF NOT EXISTS contact_email text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'customer_reservations'::regclass AND conname = 'customer_reservations_contact_email_check'
    ) THEN
        ALTER TABLE customer_reservations
            ADD CONSTRAINT customer_reservations_contact_email_check
            CHECK (contact_email IS NULL OR char_length(contact_email) BETWEEN 3 AND 254);
    END IF;
END $$;

-- Zona horaria (IANA, p. ej. America/Bogota) de quien reservó, para escribir la hora correcta en los correos.
ALTER TABLE customer_reservations ADD COLUMN IF NOT EXISTS time_zone text;
