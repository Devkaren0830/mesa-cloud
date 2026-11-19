-- Limpieza de restos de pruebas: borra TODOS los restaurantes cuyo nombre empieza por "ZZ " y las cuentas de cliente de prueba.
-- Debe ejecutarlo un superusuario de PostgreSQL (el rol de la aplicación no ve estos restaurantes por RLS):
--   sudo -u postgres psql -d restaurante -f scripts/cleanup-test-data-admin.sql
-- Revisa antes con:  SELECT id, name FROM restaurants WHERE name LIKE 'ZZ %';
BEGIN;
CREATE TEMP TABLE zz_restaurants AS SELECT id FROM restaurants WHERE name LIKE 'ZZ %';
DELETE FROM customer_identity_restaurants WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM payments WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM order_items WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM orders WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM customer_accounts WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM customers WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM customer_reservations WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM activity_logs WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM menu_items WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM menu_categories WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM dining_tables WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM app_users WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM roles WHERE restaurant_id IN (SELECT id FROM zz_restaurants);
DELETE FROM restaurants WHERE id IN (SELECT id FROM zz_restaurants);
DELETE FROM customer_identities
 WHERE (email LIKE 'zz\_roles\_%' OR email LIKE 'cuenta\_%@example.com')
   AND NOT EXISTS (SELECT 1 FROM customer_reservations r WHERE r.customer_identity_id = customer_identities.id)
   AND NOT EXISTS (SELECT 1 FROM customer_identity_restaurants c WHERE c.customer_identity_id = customer_identities.id);
SELECT count(*) AS restaurantes_zz_restantes FROM restaurants WHERE name LIKE 'ZZ %';
COMMIT;
