ALTER TABLE restaurants
    ADD COLUMN IF NOT EXISTS latitude double precision,
    ADD COLUMN IF NOT EXISTS longitude double precision;

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS delivery_latitude double precision,
    ADD COLUMN IF NOT EXISTS delivery_longitude double precision;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'restaurants'::regclass
          AND conname = 'ck_restaurants_location_coordinates'
          AND position('latitude IS NOT NULL' IN pg_get_constraintdef(oid)) = 0
    ) THEN
        ALTER TABLE restaurants DROP CONSTRAINT ck_restaurants_location_coordinates;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'restaurants'::regclass
          AND conname = 'ck_restaurants_location_coordinates'
    ) THEN
        ALTER TABLE restaurants
            ADD CONSTRAINT ck_restaurants_location_coordinates
            CHECK (
                (latitude IS NULL AND longitude IS NULL) OR
                (latitude IS NOT NULL AND longitude IS NOT NULL AND
                    latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
            );
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'orders'::regclass
          AND conname = 'ck_orders_delivery_coordinates'
          AND position('delivery_latitude IS NOT NULL' IN pg_get_constraintdef(oid)) = 0
    ) THEN
        ALTER TABLE orders DROP CONSTRAINT ck_orders_delivery_coordinates;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'orders'::regclass
          AND conname = 'ck_orders_delivery_coordinates'
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT ck_orders_delivery_coordinates
            CHECK (
                (delivery_latitude IS NULL AND delivery_longitude IS NULL) OR
                (delivery_latitude IS NOT NULL AND delivery_longitude IS NOT NULL AND
                    delivery_latitude BETWEEN -90 AND 90 AND delivery_longitude BETWEEN -180 AND 180)
            );
    END IF;
END $$;
