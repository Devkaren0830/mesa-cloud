CREATE TABLE IF NOT EXISTS customer_reservations (
    id uuid PRIMARY KEY,
    restaurant_id uuid NOT NULL REFERENCES restaurants(id),
    customer_identity_id uuid REFERENCES customer_identities(id),
    customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 120),
    customer_phone text NOT NULL CHECK (char_length(customer_phone) BETWEEN 7 AND 20),
    requested_at timestamptz NOT NULL,
    party_size integer NOT NULL CHECK (party_size BETWEEN 1 AND 20),
    notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
    status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Confirmed', 'Declined')),
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE customer_reservations ALTER COLUMN restaurant_id
    SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;

CREATE INDEX IF NOT EXISTS ix_customer_reservations_restaurant_status_date
    ON customer_reservations (restaurant_id, status, requested_at);

ALTER TABLE customer_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_reservations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_reservation_tenant_access ON customer_reservations;
CREATE POLICY customer_reservation_tenant_access ON customer_reservations
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);
