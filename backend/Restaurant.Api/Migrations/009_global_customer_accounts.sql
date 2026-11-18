BEGIN;

CREATE TABLE IF NOT EXISTS customer_identities (
    id uuid PRIMARY KEY,
    email text NOT NULL,
    password_hash text NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    phone text NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 20),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_customer_identities_email
    ON customer_identities (lower(email));

CREATE TABLE IF NOT EXISTS customer_identity_restaurants (
    customer_identity_id uuid NOT NULL REFERENCES customer_identities(id),
    restaurant_id uuid NOT NULL REFERENCES restaurants(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (customer_identity_id, restaurant_id)
);

ALTER TABLE restaurants
    ADD COLUMN IF NOT EXISTS is_listed_in_directory boolean NOT NULL DEFAULT false;

ALTER TABLE customer_accounts
    ADD COLUMN IF NOT EXISTS global_customer_id uuid REFERENCES customer_identities(id);

ALTER TABLE customer_accounts DISABLE ROW LEVEL SECURITY;
ALTER TABLE customers DISABLE ROW LEVEL SECURITY;
ALTER TABLE orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE customer_identities DISABLE ROW LEVEL SECURITY;
ALTER TABLE customer_identity_restaurants DISABLE ROW LEVEL SECURITY;

INSERT INTO customer_identities (id, email, password_hash, name, phone)
SELECT gen_random_uuid(), min(a.email), min(a.password_hash), min(c.name), min(c.phone)
FROM customer_accounts a
JOIN customers c ON c.id = a.customer_id AND c.restaurant_id = a.restaurant_id
GROUP BY lower(a.email)
HAVING count(*) = 1
ON CONFLICT DO NOTHING;

UPDATE customer_accounts a
SET global_customer_id = i.id
FROM customer_identities i
WHERE a.global_customer_id IS NULL
  AND lower(a.email) = lower(i.email)
  AND (SELECT count(*) FROM customer_accounts duplicate WHERE lower(duplicate.email) = lower(a.email)) = 1;

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS customer_identity_id uuid REFERENCES customer_identities(id);

UPDATE orders o
SET customer_identity_id = a.global_customer_id
FROM customer_accounts a
WHERE o.customer_identity_id IS NULL
  AND o.customer_account_id = a.id
  AND o.restaurant_id = a.restaurant_id
  AND a.global_customer_id IS NOT NULL;

INSERT INTO customer_identity_restaurants (customer_identity_id, restaurant_id)
SELECT global_customer_id, restaurant_id
FROM customer_accounts
WHERE global_customer_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO customer_identity_restaurants (customer_identity_id, restaurant_id)
SELECT DISTINCT customer_identity_id, restaurant_id
FROM orders
WHERE customer_identity_id IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS ix_orders_customer_identity_created_at
    ON orders (restaurant_id, customer_identity_id, created_at DESC)
    WHERE customer_identity_id IS NOT NULL;

ALTER TABLE customer_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_identity_restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_identity_restaurants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_identity_access ON customer_identities;
CREATE POLICY customer_identity_access ON customer_identities
    USING (
        id = NULLIF(current_setting('app.customer_identity_id', true), '')::uuid
        OR current_setting('app.customer_auth', true) = 'true'
    )
    WITH CHECK (current_setting('app.customer_auth', true) = 'true');

DROP POLICY IF EXISTS customer_identity_restaurant_access ON customer_identity_restaurants;
CREATE POLICY customer_identity_restaurant_access ON customer_identity_restaurants
    USING (
        customer_identity_id = NULLIF(current_setting('app.customer_identity_id', true), '')::uuid
        OR current_setting('app.customer_auth', true) = 'true'
    )
    WITH CHECK (
        customer_identity_id = NULLIF(current_setting('app.customer_identity_id', true), '')::uuid
        OR current_setting('app.customer_auth', true) = 'true'
    );

DROP POLICY IF EXISTS public_restaurant_directory_access ON restaurants;
CREATE POLICY public_restaurant_directory_access ON restaurants
    FOR SELECT USING (is_listed_in_directory = true);

COMMIT;
