CREATE TABLE IF NOT EXISTS restaurants (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE menu_categories ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS restaurant_id uuid REFERENCES restaurants(id);

INSERT INTO restaurants (id, name)
SELECT gen_random_uuid(), 'Mi restaurante'
WHERE NOT EXISTS (SELECT 1 FROM restaurants)
  AND (
      EXISTS (SELECT 1 FROM app_users)
      OR EXISTS (SELECT 1 FROM menu_categories)
      OR EXISTS (SELECT 1 FROM dining_tables)
      OR EXISTS (SELECT 1 FROM orders)
  );

UPDATE app_users
SET restaurant_id = (SELECT id FROM restaurants ORDER BY created_at, id LIMIT 1)
WHERE restaurant_id IS NULL;

UPDATE menu_categories
SET restaurant_id = (SELECT id FROM restaurants ORDER BY created_at, id LIMIT 1)
WHERE restaurant_id IS NULL;

UPDATE menu_items
SET restaurant_id = (SELECT restaurant_id FROM menu_categories WHERE menu_categories.id = menu_items.category_id)
WHERE restaurant_id IS NULL;

UPDATE dining_tables
SET restaurant_id = (SELECT id FROM restaurants ORDER BY created_at, id LIMIT 1)
WHERE restaurant_id IS NULL;

UPDATE orders
SET restaurant_id = (SELECT restaurant_id FROM app_users WHERE app_users.id = orders.created_by)
WHERE restaurant_id IS NULL;

UPDATE order_items
SET restaurant_id = (SELECT restaurant_id FROM orders WHERE orders.id = order_items.order_id)
WHERE restaurant_id IS NULL;

UPDATE payments
SET restaurant_id = (SELECT restaurant_id FROM orders WHERE orders.id = payments.order_id)
WHERE restaurant_id IS NULL;

UPDATE activity_logs
SET restaurant_id = (SELECT restaurant_id FROM app_users WHERE app_users.id = activity_logs.actor_id)
WHERE restaurant_id IS NULL;

ALTER TABLE app_users ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE menu_categories ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE menu_items ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE dining_tables ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE orders ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE order_items ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE payments ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE activity_logs ALTER COLUMN restaurant_id SET NOT NULL;

ALTER TABLE app_users ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE menu_categories ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE menu_items ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE dining_tables ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE orders ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE order_items ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE payments ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;
ALTER TABLE activity_logs ALTER COLUMN restaurant_id SET DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid;

ALTER TABLE menu_categories DROP CONSTRAINT IF EXISTS menu_categories_name_key;
ALTER TABLE dining_tables DROP CONSTRAINT IF EXISTS dining_tables_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS ux_menu_categories_restaurant_name ON menu_categories (restaurant_id, name);
CREATE UNIQUE INDEX IF NOT EXISTS ux_dining_tables_restaurant_name ON dining_tables (restaurant_id, name);

CREATE INDEX IF NOT EXISTS ix_users_restaurant_id ON app_users (restaurant_id);
CREATE INDEX IF NOT EXISTS ix_menu_categories_restaurant_id ON menu_categories (restaurant_id);
CREATE INDEX IF NOT EXISTS ix_menu_items_restaurant_id ON menu_items (restaurant_id);
CREATE INDEX IF NOT EXISTS ix_dining_tables_restaurant_id ON dining_tables (restaurant_id);
CREATE INDEX IF NOT EXISTS ix_orders_restaurant_created_at ON orders (restaurant_id, created_at);
CREATE INDEX IF NOT EXISTS ix_activity_logs_restaurant_created_at ON activity_logs (restaurant_id, created_at DESC);

ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE dining_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE restaurants FORCE ROW LEVEL SECURITY;
ALTER TABLE app_users FORCE ROW LEVEL SECURITY;
ALTER TABLE menu_categories FORCE ROW LEVEL SECURITY;
ALTER TABLE menu_items FORCE ROW LEVEL SECURITY;
ALTER TABLE dining_tables FORCE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
ALTER TABLE activity_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS restaurant_tenant_access ON restaurants;
CREATE POLICY restaurant_tenant_access ON restaurants
    USING (
        id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM app_users u
            WHERE u.restaurant_id = restaurants.id
              AND u.username = NULLIF(current_setting('app.login_username', true), '')
        )
    )
    WITH CHECK (id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS user_tenant_access ON app_users;
CREATE POLICY user_tenant_access ON app_users
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS user_login_lookup ON app_users;
CREATE POLICY user_login_lookup ON app_users FOR SELECT
    USING (username = NULLIF(current_setting('app.login_username', true), ''));

DROP POLICY IF EXISTS category_tenant_access ON menu_categories;
CREATE POLICY category_tenant_access ON menu_categories
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS menu_item_tenant_access ON menu_items;
CREATE POLICY menu_item_tenant_access ON menu_items
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS table_tenant_access ON dining_tables;
CREATE POLICY table_tenant_access ON dining_tables
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS order_tenant_access ON orders;
CREATE POLICY order_tenant_access ON orders
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS order_item_tenant_access ON order_items;
CREATE POLICY order_item_tenant_access ON order_items
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS payment_tenant_access ON payments;
CREATE POLICY payment_tenant_access ON payments
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

DROP POLICY IF EXISTS activity_tenant_access ON activity_logs;
CREATE POLICY activity_tenant_access ON activity_logs
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);
