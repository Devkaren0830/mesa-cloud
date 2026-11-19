-- Roles propios por restaurante con permisos configurables.
-- Las filas con system_key guardan los permisos editados de los roles de siempre (Cashier, Kitchen, Manager);
-- si no existe la fila, la API usa los valores por defecto del código. Administrator no es editable.
CREATE TABLE IF NOT EXISTS roles (
    id uuid PRIMARY KEY,
    restaurant_id uuid NOT NULL REFERENCES restaurants(id) DEFAULT NULLIF(current_setting('app.restaurant_id', true), '')::uuid,
    name text NOT NULL,
    system_key text,
    permissions text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT roles_system_key_check CHECK (system_key IS NULL OR system_key IN ('Administrator', 'Cashier', 'Kitchen', 'Manager'))
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_roles_restaurant_name ON roles (restaurant_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS ux_roles_restaurant_system_key ON roles (restaurant_id, system_key) WHERE system_key IS NOT NULL;

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS role_tenant_access ON roles;
CREATE POLICY role_tenant_access ON roles
    USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid)
    WITH CHECK (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid);

-- Los usuarios con un rol propio guardan 'Staff' en role y la referencia en role_id.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS role_id uuid REFERENCES roles(id) ON DELETE RESTRICT;

DO $$
DECLARE
    constraint_name text;
BEGIN
    SELECT c.conname INTO constraint_name
    FROM pg_constraint c
    WHERE c.conrelid = 'app_users'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%role%'
      AND pg_get_constraintdef(c.oid) NOT LIKE '%Staff%';
    IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE app_users DROP CONSTRAINT %I', constraint_name);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'app_users'::regclass AND conname = 'app_users_role_check'
    ) THEN
        ALTER TABLE app_users
            ADD CONSTRAINT app_users_role_check
            CHECK (role IN ('Administrator', 'Cashier', 'Kitchen', 'Manager', 'Staff'));
    END IF;
END $$;
