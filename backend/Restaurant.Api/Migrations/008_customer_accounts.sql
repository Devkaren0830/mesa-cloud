CREATE TABLE IF NOT EXISTS customer_accounts (
    id uuid PRIMARY KEY,
    restaurant_id uuid NOT NULL REFERENCES restaurants(id),
    customer_id uuid NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, id),
    CONSTRAINT customer_accounts_customer_tenant_fk
        FOREIGN KEY (restaurant_id, customer_id)
        REFERENCES customers (restaurant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_customer_accounts_restaurant_email
    ON customer_accounts (restaurant_id, lower(email));

ALTER TABLE customer_accounts ALTER COLUMN restaurant_id
    SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS customer_account_id uuid;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'orders'::regclass AND conname = 'orders_customer_account_tenant_fk'
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_customer_account_tenant_fk
            FOREIGN KEY (restaurant_id, customer_account_id)
            REFERENCES customer_accounts (restaurant_id, id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_orders_customer_account_created_at
    ON orders (restaurant_id, customer_account_id, created_at DESC)
    WHERE customer_account_id IS NOT NULL;

ALTER TABLE customer_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_accounts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_account_tenant_access ON customer_accounts;
CREATE POLICY customer_account_tenant_access ON customer_accounts
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);
