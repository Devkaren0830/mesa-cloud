-- Prepara una base PostgreSQL administrada (Neon, Aiven, etc.) para Mesa Cloud.
-- Ejecútalo con el usuario ADMINISTRADOR que te da el proveedor (p. ej. neondb_owner):
--
--   psql "<cadena de conexión del administrador>" -v pwd='<contraseña nueva para mesa_app>' -f scripts/cloud-db-setup.sql
--
-- Crea el rol mesa_app SIN superusuario ni BYPASSRLS (si no, RLS no aísla a los restaurantes)
-- y la base "restaurant" con mesa_app como propietario. Es idempotente: puedes repetirlo.
-- Las tablas las crea la propia API (migraciones) al arrancar, conectada como mesa_app.

\set ON_ERROR_STOP on

SELECT format('CREATE ROLE mesa_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEROLE', :'pwd')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mesa_app') \gexec

-- Solo la contraseña: los proveedores administrados no dejan tocar SUPERUSER/BYPASSRLS (ni para quitarlos).
SELECT format('ALTER ROLE mesa_app LOGIN PASSWORD %L', :'pwd') \gexec

-- PostgreSQL 16+: para poner a mesa_app como propietario, el administrador debe pertenecer a ese rol.
GRANT mesa_app TO CURRENT_USER;

SELECT 'CREATE DATABASE restaurant OWNER mesa_app'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'restaurant') \gexec

ALTER DATABASE restaurant OWNER TO mesa_app;

-- Si alguna columna sale "t", el aislamiento entre restaurantes NO funcionaría: no arranques la API.
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'mesa_app';
