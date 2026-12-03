-- La política del directorio público (009) dejaba leer los restaurantes listados desde CUALQUIER conexión,
-- también las del personal de otro restaurante. Como varias consultas hacen "SELECT … FROM restaurants"
-- confiando en que RLS deja ver una sola fila, un restaurante podía recibir el plano, el nombre o la
-- dirección de otro que estuviera en el directorio.
-- Ahora solo aplica a conexiones sin restaurante fijado (directorio público, login y cuentas de cliente);
-- con app.restaurant_id fijado, únicamente restaurant_tenant_access decide.
BEGIN;

DROP POLICY IF EXISTS public_restaurant_directory_access ON restaurants;
CREATE POLICY public_restaurant_directory_access ON restaurants
    FOR SELECT USING (
        is_listed_in_directory = true
        AND NULLIF(current_setting('app.restaurant_id', true), '') IS NULL
    );

COMMIT;
