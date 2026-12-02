#!/usr/bin/env bash
# Borra los restaurantes y cuentas de cliente que crean las pruebas (isolation-check, roles-check, email-check).
# Los restaurantes no están en el directorio, así que RLS los oculta: solo se pueden borrar por id, y las pruebas
# anotan cada id en scripts/.test-restaurants. Uso:  bash scripts/cleanup-test-data.sh [id-extra ...]
# Para limpiar restos antiguos sin anotar, un superusuario de Postgres puede ejecutar scripts/cleanup-test-data-admin.sql.
set -euo pipefail
cd "$(dirname "$0")/.."
LIST=scripts/.test-restaurants
# ENV_FILE elige otra base (p. ej. ENV_FILE=.env.neon para la de Neon); por defecto, .env.
set -a; . "${ENV_FILE:-./.env}"; set +a
export PGPASSWORD="$(node -e 'const m=(process.env.ConnectionStrings__RestaurantDb||"").match(/Password=([^;]*)/i);process.stdout.write(m?m[1]:"")')"
get() { node -e 'const m=(process.env.ConnectionStrings__RestaurantDb||"").match(new RegExp(process.argv[1]+"=([^;]*)","i"));process.stdout.write(m?m[1]:"")' "$1"; }
export PGHOST="$(get Host)" PGPORT="$(get Port)" PGDATABASE="$(get Database)" PGUSER="$(get Username)"
PGPORT="${PGPORT:-5432}"

ids=("$@")
if [ -f "$LIST" ]; then while read -r line; do [ -n "$line" ] && ids+=("$line"); done < "$LIST"; fi
# Primera pasada: los platos pueden apuntar a categorías de otro restaurante de prueba (de antes de la corrección de la llave foránea).
for id in "${ids[@]}"; do
  [[ "$id" =~ ^[0-9a-f-]{36}$ ]] || continue
  psql -q -v ON_ERROR_STOP=1 -v rid="$id" <<'SQL'
BEGIN;
SELECT set_config('app.restaurant_id', :'rid', true) \gset
DELETE FROM payments;
DELETE FROM order_items;
DELETE FROM orders;
DELETE FROM menu_items;
COMMIT;
SQL
done
count=0
for id in "${ids[@]}"; do
  [[ "$id" =~ ^[0-9a-f-]{36}$ ]] || continue
  psql -q -v ON_ERROR_STOP=1 -v rid="$id" <<'SQL'
BEGIN;
SELECT set_config('app.customer_auth', 'true', true) \gset
DELETE FROM customer_identity_restaurants WHERE restaurant_id = :'rid'::uuid;
SELECT set_config('app.customer_auth', 'false', true) \gset
SELECT set_config('app.restaurant_id', :'rid', true) \gset
DELETE FROM payments;
DELETE FROM order_items;
DELETE FROM orders;
DELETE FROM customer_accounts;
DELETE FROM customers;
DELETE FROM customer_reservations;
DELETE FROM activity_logs;
DELETE FROM menu_items;
DELETE FROM menu_categories;
DELETE FROM dining_tables;
DELETE FROM app_users;
DELETE FROM roles;
DELETE FROM restaurants WHERE id = :'rid'::uuid;
COMMIT;
SQL
  count=$((count + 1))
done
: > "$LIST"

# Cuentas de cliente de prueba (solo las que ya no tienen reservas ni pedidos).
psql -q <<'SQL'
DO $$
DECLARE i record;
BEGIN
  PERFORM set_config('app.customer_auth', 'true', true);
  FOR i IN SELECT id FROM customer_identities WHERE email LIKE 'zz\_roles\_%' OR email LIKE 'cuenta\_%@example.com' LOOP
    BEGIN
      DELETE FROM customer_identity_restaurants WHERE customer_identity_id = i.id;
      DELETE FROM customer_identities WHERE id = i.id;
    EXCEPTION WHEN foreign_key_violation THEN
      RAISE NOTICE 'La cuenta % sigue con datos asociados (de un restaurante sin anotar); se conserva.', i.id;
    END;
  END LOOP;
END $$;
SQL
echo "Restaurantes de prueba borrados: $count"
