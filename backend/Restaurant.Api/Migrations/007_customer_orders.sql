CREATE TABLE IF NOT EXISTS customers (
    id uuid PRIMARY KEY,
    restaurant_id uuid NOT NULL REFERENCES restaurants(id),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    phone text NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 20),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_customers_restaurant_phone
    ON customers (restaurant_id, phone);

CREATE INDEX IF NOT EXISTS ix_customers_restaurant_name
    ON customers (restaurant_id, name);

ALTER TABLE customers ALTER COLUMN restaurant_id
    SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;

ALTER TABLE orders ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS customer_id uuid,
    ADD COLUMN IF NOT EXISTS customer_name text,
    ADD COLUMN IF NOT EXISTS customer_phone text,
    ADD COLUMN IF NOT EXISTS fulfillment_details text NOT NULL DEFAULT '';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'orders'::regclass AND conname = 'orders_customer_tenant_fk'
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_customer_tenant_fk
            FOREIGN KEY (restaurant_id, customer_id)
            REFERENCES customers (restaurant_id, id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_orders_restaurant_customer_created_at
    ON orders (restaurant_id, customer_id, created_at DESC)
    WHERE customer_id IS NOT NULL;

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_tenant_access ON customers;
CREATE POLICY customer_tenant_access ON customers
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);
