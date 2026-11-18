CREATE TABLE IF NOT EXISTS app_users (
    id uuid PRIMARY KEY,
    username text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('Administrator', 'Cashier', 'Kitchen', 'Manager')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_categories (
    id uuid PRIMARY KEY,
    name text NOT NULL UNIQUE,
    sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_items (
    id uuid PRIMARY KEY,
    category_id uuid NOT NULL REFERENCES menu_categories(id),
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    price numeric(12, 2) NOT NULL CHECK (price >= 0),
    image_url text,
    is_available boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dining_tables (
    id uuid PRIMARY KEY,
    name text NOT NULL UNIQUE,
    seats integer NOT NULL DEFAULT 2 CHECK (seats > 0),
    is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS orders (
    id uuid PRIMARY KEY,
    order_number bigserial UNIQUE,
    order_type text NOT NULL CHECK (order_type IN ('DineIn', 'Takeaway', 'Delivery', 'QuickSale')),
    table_id uuid REFERENCES dining_tables(id),
    status text NOT NULL CHECK (status IN ('Pending', 'Preparing', 'Ready', 'Served', 'Completed', 'Cancelled')),
    subtotal numeric(12, 2) NOT NULL CHECK (subtotal >= 0),
    discount_type text CHECK (discount_type IN ('Fixed', 'Percent')),
    discount_value numeric(12, 2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
    discount_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    total numeric(12, 2) NOT NULL CHECK (total >= 0),
    created_by uuid NOT NULL REFERENCES app_users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    paid_at timestamptz,
    CHECK ((order_type = 'DineIn' AND table_id IS NOT NULL) OR (order_type <> 'DineIn' AND table_id IS NULL))
);

CREATE INDEX IF NOT EXISTS ix_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS ix_orders_status_created_at ON orders(status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id uuid NOT NULL REFERENCES menu_items(id),
    item_name text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
    notes text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS payments (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
    method text NOT NULL CHECK (method IN ('Cash', 'Card')),
    amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
    recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity_logs (
    id uuid PRIMARY KEY,
    actor_id uuid NOT NULL REFERENCES app_users(id),
    action text NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_activity_logs_created_at ON activity_logs(created_at DESC);
