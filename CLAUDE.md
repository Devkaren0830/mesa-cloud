# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es

Mesa Cloud: POS multi-restaurante (multi-tenant) para restaurantes/cafeterías. API ASP.NET Core (.NET 10) + PostgreSQL + PWA en React 19/Vite, con SignalR para cocina en tiempo real. La UI y los mensajes visibles están en español. El README.md tiene el detalle funcional (roles, menús públicos, reservas, cuentas globales de cliente).

## Comandos

Desde la raíz (requiere PostgreSQL en marcha y un `.env`; copia `.env.example` y rellena `ConnectionStrings__RestaurantDb` y `Jwt__Key` ≥ 32 caracteres):

```sh
npm install                 # una vez; instala concurrently + dotenv-cli
npm run dev                 # API (http://localhost:5080) + PWA (http://localhost:5175) juntas, cargando .env
npm run build               # build del frontend (tsc -b && vite build)
npm run test:api            # dotnet test del backend
```

- Un solo test: `dotnet test backend/Restaurant.Api.Tests/Restaurant.Api.Tests.csproj --filter "FullyQualifiedName~OrderPricing"`
- Build del backend: `dotnet build backend/Restaurant.Api/Restaurant.Api.csproj`
- Solo la PWA: `cd frontend && npm run dev` (puerto 5175 fijo con `strictPort`).
- `docker-compose.yml` solo levanta un Postgres 17 (usuario `restaurant`), pero el README y `.env.example` esperan el rol `mesa_app`.
- Con la API en marcha: `node scripts/isolation-check.mjs` (un restaurante no ve ni toca datos de otro) y `node scripts/roles-check.mjs` (matriz de permisos por rol, incluida la cuenta de cliente). Crean restaurantes `ZZ …` de prueba y el registro permite 3 por hora y por IP (reinicia la API para reiniciar el límite); las pruebas anotan sus ids en `scripts/.test-restaurants` y se borran con `bash scripts/cleanup-test-data.sh` (RLS oculta los restaurantes no listados: un `DELETE … WHERE name LIKE 'ZZ %'` con el rol de la app NO borra nada; para restos sin anotar hay `scripts/cleanup-test-data-admin.sql`, que exige superusuario).
- No hay linter ni tests de frontend configurados; la validación del frontend es `tsc -b` vía `npm run build`.

## Arquitectura

**Backend: un único archivo.** Toda la API vive en [backend/Restaurant.Api/Program.cs](backend/Restaurant.Api/Program.cs) (~2.500 líneas): configuración de DI/JWT/rate limiting, todos los endpoints minimal-API, los hubs de SignalR, helpers estáticos y los DTOs (`record`s al final del archivo). No hay controladores ni capas. Los endpoints se agrupan en:
- `/api/auth/*` y `/api/public/*` (anónimo: menú, plano de mesas, pedidos/reservas de invitados, registro/login de cliente, directorio). Con rate-limit por IP (`login`, `register`, `public-order`, `public-menu`, `customer-register`).
- `/api/*` con `RequireAuthorization()` (personal del restaurante y cuentas de cliente globales, distinguidos por claim de rol, p. ej. política `CustomerOnly`).
- Algunos endpoints `/api/public/{restaurantId}/customer/*` se registran con `app.Map*` en vez de `publicApi`/`api` (más abajo en el archivo); tenlo en cuenta al buscar rutas.
- Autorización por **permisos**, no por rol fijo: la clase `Permissions` (en `Program.cs`) define los permisos (`pos`, `tables.occupy`, `reservations.table`, `reservations.manage`, `floorplan.edit`, `kitchen.view`, `kitchen.update`, `reports.view`, `customers.view`, `menu.edit`) y sus valores por defecto para los roles integrados. `PermissionClaimsTransformation` carga el rol *actual* del usuario desde la BD en cada petición (caché de 10 s, `PermissionCache.Clear()` al editar roles) y añade claims `perm`/`staff`; las políticas (`Pos`, `TablesOccupy`, `Reservations`, `ReservationsManage`, `FloorPlanEdit`, `MenuEdit`, `Kitchen*`, `ReportsView`, `CustomersView`) solo comprueban esos claims. `Orders` = cualquier personal, `AdministratorOnly` = claim `perm=admin` (solo el rol Administrator), `CustomerOnly` = cuenta de cliente. Las cuentas del personal se desactivan (`app_users.is_active`, `PUT /users/{id}/active`) en vez de borrarse: `UserAccess.LoadAsync` y el login las ignoran, así que pierden acceso al instante; el administrador restablece contraseñas con `PUT /users/{id}/password`. Los roles propios viven en la tabla `roles` (migración 016; usuarios con `role='Staff'` + `role_id`); los roles integrados solo guardan fila cuando se editan sus permisos. El frontend usa `userCan(user, permiso)` y refresca permisos con `GET /api/auth/me` cada 30 s. "Ver como este rol" (`POST /api/roles/{id}/preview`, solo Administrator) emite un JWT de 1 h del propio administrador con el claim `preview_role_id`: la transformación de claims le da los permisos de ese rol (nunca `admin`) y el frontend guarda la sesión original en `sessionStorage['mesa-session-admin']` para volver. Si añades un permiso: constante + `All` + política en el backend, `PERMISSION_GROUPS`/`DEFAULT_PERMISSIONS` en `App.tsx`, y amplía `scripts/roles-check.mjs`.
- **Correos de reservas**: `EmailSettings` (`Smtp__*`; sin `Smtp__Host` queda desactivado y `GET /api/public/config` devuelve `emailEnabled:false`, con lo que el frontend oculta el campo de correo), `EmailQueue` (cola en memoria) + `EmailWorker` (envío con **MailKit** en segundo plano, 3 intentos; STARTTLS en 587, SSL directo en 465) y `ReservationEmails` (plantillas en texto plano y `NotifyAsync`, que nunca lanza). Se avisa al crear (cliente o personal), confirmar/rechazar (`PATCH /reservations/{id}/status`, solo si el estado cambia) y cancelar. `customer_reservations.contact_email` (para cuentas de cliente se copia el correo de la cuenta) y `time_zone` (IANA del navegador de quien reservó; si falta, `Reports__TimeZone`). Pruebas: `node scripts/smtp-sink.mjs`, arranca una API aparte (p. ej. `ASPNETCORE_URLS=http://localhost:5081 Smtp__Host=localhost Smtp__Port=1025 Smtp__EnableSsl=false Smtp__From=reservas@mesa.test`) y `API_URL=http://localhost:5081 node scripts/email-check.mjs`.
- Al validar claves foráneas entre tablas con RLS recuerda que PostgreSQL las comprueba **sin** aplicar RLS: valida con un `SELECT` bajo RLS (ver `RoleAssignment.ResolveAsync` y `POST /menu/items`).

**Aislamiento multi-tenant con RLS de PostgreSQL (lo más importante).** No se filtra por `restaurant_id` a mano en cada consulta: toda conexión se abre con `TenantDatabase.Open*Async`, que hace `set_config('app.restaurant_id' | 'app.login_username' | 'app.customer_identity_id' | 'app.customer_auth', …)` y las políticas RLS (migración `002_tenant_isolation.sql` y posteriores) filtran con esos valores. Elige el `Open*` adecuado al contexto (`OpenAsync(principal)` para personal, `OpenForLoginAsync`, `OpenForCustomerAuthAsync`, `OpenForPublicDirectoryAsync`, `OpenForCustomerIdentityAsync`, `OpenForCustomerAsync`). Nunca abras conexiones con `db.OpenConnectionAsync()` directamente en un endpoint. Esto solo funciona si el rol de BD **no** es superusuario ni tiene `BYPASSRLS`; no cambies eso en la configuración. Los nombres de usuario del personal son únicos en toda la instalación (el login resuelve el restaurante por usuario).

**Migraciones.** Archivos SQL numerados en `backend/Restaurant.Api/Migrations/` (`001_…` a `018_…`), copiados al output por el csproj. `Database.InitializeAsync` ejecuta **todos** los `.sql`, en orden alfabético, **en cada arranque** (no hay tabla de versiones), así que cada migración debe ser idempotente (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`, etc.). Añade cambios de esquema como un nuevo archivo con el siguiente número; no edites los antiguos salvo que sigan siendo idempotentes.

**Tiempo real.** Dos hubs: `/hubs/kitchen` (política `KitchenDisplay`) y `/hubs/updates` (política `Orders`). Al conectar, cada cliente entra a un grupo por restaurante (`TenantGroups.Kitchen/Workspace`), de modo que los eventos nunca cruzan tenants. Los endpoints que mutan pedidos/mesas/menú reciben `IHubContext<…>` y emiten a esos grupos. El token JWT llega por query `access_token` solo para rutas `/hubs/*`.

**Lógica de dominio testeable.** Las reglas puras son clases estáticas `public` en `Program.cs` (`OrderPricing`, `PasswordHash`, `AccountIdentity`, `CustomerContactRules`, `CustomerAccountRules`, `FloorPlanPlacementRules`, `PublicOrderIdempotency`) y el proyecto de tests las usa vía `ProjectReference` (`public partial class Program { }` está declarado). Los tests de [backend/Restaurant.Api.Tests/CoreRulesTests.cs](backend/Restaurant.Api.Tests/CoreRulesTests.cs) son xUnit puros, **sin base de datos**; el comportamiento con RLS/Postgres solo se valida a mano (ver sección Validación del README).

**Idempotencia de pedidos públicos.** El cliente genera un UUID por envío y lo manda en el header `Idempotency-Key`; el backend (`PublicOrderIdempotency`) toma un advisory lock sobre ese id y devuelve el pedido existente (`orders.public_submission_id`) si se reintenta. El frontend reutiliza el UUID solo mientras el payload (`fingerprint` = JSON del carrito/entrega, guardado en `sessionStorage` bajo `pendingKey` en `CustomerPortal`) no cambie. Si cambias el payload del pedido, mantén ambos lados coherentes.

**Frontend: también un solo archivo.** [frontend/src/App.tsx](frontend/src/App.tsx) (~2.500 líneas) contiene todos los tipos, componentes y helpers; `main.tsx` solo monta `AppRoot`. `AppRoot` enruta **sin router**, por URL: `/cliente` o `?customer` → `CustomerAccountPortal`; `?menu=<restaurantId>` → `CustomerPortal` (menú público/pedidos/reservas); en otro caso → `App` (panel del personal, con `FloorPlanPanel`, `SetupPanel`, `CustomersPanel`, `AccountPanel`). Estilos en un único `style.css`.
- Las llamadas HTTP pasan por el helper `api<T>(path, token, init)`; la base es `VITE_API_URL` (por defecto `http://localhost:5080`). Moneda con `VITE_CURRENCY`.
- Las sesiones (personal y cliente) y pagos/envíos pendientes se guardan en `sessionStorage`; el borrador del plano de mesas, en `localStorage`.
- Los mensajes de error del backend están en inglés y se traducen en el cliente con los mapas `errorTranslations`/`translateError` (y etiquetas `roleLabels`, `statusLabels`, `activityLabels`). Si añades o cambias un mensaje de error o evento de auditoría en el backend, añade su traducción aquí.
- Los tipos TS reflejan a mano los DTOs de C# (p. ej. `Order`, `DiningTable`, `FloorShape`); al cambiar un `record` en `Program.cs`, actualiza el tipo correspondiente.
- La PWA (`vite-plugin-pwa`, `registerType: 'autoUpdate'`) excluye `/api/` y `/hubs/` del fallback de navegación del service worker.

## Notas

- Tiene `.env` real en la raíz (ignorado por git, aunque el directorio aún no es un repo git); no lo muestres ni lo copies a otros archivos.
- Zona horaria de los informes diarios: `Reports__TimeZone`; orígenes CORS: `CORS__Origins` (lista separada por comas).
- Fuera de alcance por diseño (no añadir sin pedirlo): pagos en línea, impuestos/cargos por servicio, ESC/POS, inventario de recetas, cuentas divididas, repartos, multi-sucursal.
- Existe `graphify-out/` (grafo de conocimiento generado con `graphify extract . --code-only`; los `.sql` no se indexan porque falta `tree_sitter_sql`). Regenera con `graphify update .` tras cambios de código.
