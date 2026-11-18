ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS public_submission_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_restaurant_public_submission
    ON orders (restaurant_id, public_submission_id)
    WHERE public_submission_id IS NOT NULL;
