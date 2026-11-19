-- Permite desactivar cuentas del personal sin borrarlas (conservan su historial y su nombre de usuario).
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
