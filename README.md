# Mesa Cloud · Punto de venta

Sistema de punto de venta para un restaurante o cafetería. Incluye una aplicación web progresiva (PWA) adaptable a tabletas, una API de ASP.NET Core, persistencia en PostgreSQL, acceso por roles y actualizaciones de cocina en tiempo real mediante SignalR.

**Demo en vivo:** https://mesa-cloud-web.onrender.com/ (el plan gratuito de Render se duerme; la primera carga puede tardar unos 30 s).

![Pantalla de acceso de Mesa Cloud](docs/screenshots/01-acceso.jpg)

## Funciones principales

- Roles de administrador, cajero/a, cocina y gerente.
- Categorías y productos del menú, y administración sencilla de mesas.
- Pedidos en mesa, para llevar, a domicilio y ventas rápidas.
- Cantidades, notas por producto, descuentos fijos o porcentuales y registro de pagos en efectivo o con tarjeta.
- Menús públicos que se pueden explorar sin iniciar sesión, pedidos para recoger o a domicilio sin cobro en línea, y una cuenta global de cliente para usar en distintos restaurantes.
- Pedidos para consumir en el restaurante y reservas confirmadas inmediatamente con una mesa disponible.
- Directorio público de restaurantes con publicación voluntaria desde la configuración.
- Directorio de clientes con sus datos de contacto y el historial de pedidos asociados.
- Flujo de cocina en tiempo real: pendiente → en preparación → listo → entregado.
- Totales diarios de ventas y desglose por método de pago.

El procesamiento de pagos en línea, el almacenamiento de datos de tarjetas, la configuración de impuestos/cargos por servicio, la impresión ESC/POS, el inventario de recetas, las cuentas divididas, las integraciones de reparto y la operación de varias sucursales están fuera del alcance de esta versión.

## Requisitos

- SDK de .NET 10
- Node.js 20 o posterior
- PostgreSQL local o alojado
- DBeaver (opcional, para crear y administrar la base de datos)

## Configurar y ejecutar

1. En DBeaver, conéctate a PostgreSQL con una cuenta administradora y crea un rol de inicio de sesión llamado `mesa_app`, que **no sea superusuario**, tenga una contraseña segura y no tenga habilitado `BYPASSRLS`. Después crea la base de datos `restaurant` con propietario `mesa_app`. En versiones antiguas de PostgreSQL, concede también los permisos `USAGE` y `CREATE` sobre el esquema `public`. DBeaver no instala ni inicia el servidor; PostgreSQL debe estar ejecutándose previamente.
2. Desde la carpeta raíz del proyecto, copia la plantilla de variables de entorno y edítala:

   ```sh
   cp .env.example .env
   nano .env
   ```

   En `ConnectionStrings__RestaurantDb`, reemplaza `YOUR_MESA_DB_PASSWORD` por la contraseña de `mesa_app`. Configura una clave JWT privada de al menos 32 caracteres y conserva entre comillas los valores que puedan tener caracteres especiales para la terminal. El propietario de la base debe seguir siendo un usuario sin privilegios de superusuario: los superusuarios de PostgreSQL omiten la seguridad por filas (RLS) y anulan el aislamiento de datos entre restaurantes.
3. Instala una vez las dependencias para ejecutar el proyecto desde la carpeta raíz:

   ```sh
   npm install
   ```

4. Inicia la API y la PWA juntas desde la carpeta raíz:

   ```sh
   npm run dev
   ```

Abre `http://localhost:5175`, selecciona **Registrar tu restaurante** y crea el restaurante y la primera cuenta de administrador. Después, inicia sesión con ese usuario y contraseña. La API estará disponible en `http://localhost:5080`. Detén ambos servicios con `Ctrl+C`. La PWA usa siempre el puerto `5175` y muestra un error si está ocupado, en vez de cambiar de puerto silenciosamente.

Al iniciar, la API aplica las migraciones SQL del proyecto. El registro crea el restaurante y su administrador en una sola transacción. En esta versión, los nombres de usuario son únicos en toda la instalación. PostgreSQL RLS aísla los datos de cada restaurante y SignalR limita los eventos a su restaurante. Los datos creados antes del registro se asignan a un restaurante heredado llamado `Mi restaurante`; sus usuarios existentes pueden iniciar sesión con sus credenciales anteriores.

El administrador puede copiar el enlace de su menú público desde **Configuración** y activar, si lo desea, la publicación de su restaurante en el directorio. Cualquier persona puede abrir el enlace del menú o el directorio y explorar sin iniciar sesión; también puede pedir como invitado. Al hacer el pedido se elige si es para consumir en el restaurante, recoger o recibir a domicilio. En **Configuración → Plano de mesas**, selecciona una mesa para cambiar manualmente su estado a ocupada o disponible; un pedido activo mantiene la mesa ocupada hasta que se complete o cancele. **Reservar una mesa** es un flujo separado: el cliente elige fecha, hora, cantidad de personas y una mesa disponible; al confirmar, la mesa queda bloqueada desde una hora antes hasta una hora después del horario elegido y vuelve a estar disponible automáticamente al pasar ese intervalo. Las ventanas de bloqueo no pueden superponerse, por lo que se requieren al menos dos horas entre reservas de la misma mesa. El acceso para clientes tiene su propia página en `/cliente`, separada del panel del restaurante; también puedes entrar desde **¿Vienes a pedir?** en la pantalla principal. Allí puedes iniciar sesión o crear una cuenta global con correo y contraseña (mínimo 12 caracteres). La cuenta funciona en distintos menús y muestra pedidos hechos con esa sesión; los pedidos previos como invitado no se agregan automáticamente. La cocina recibe los pedidos en tiempo real y caja puede registrar el pago cuando se recoge o entrega. Los pedidos de invitados solicitan nombre y teléfono, y los pedidos a domicilio también requieren dirección. El directorio y el historial administrativo de clientes están disponibles para administradores y gerentes. No compartas el enlace interno del punto de venta: el enlace del menú abre solo la experiencia pública para clientes.

Los envíos de pedidos incluyen una clave de idempotencia: si se pierde la respuesta y se reintenta el mismo pedido, el sistema devuelve el pedido ya creado en lugar de duplicarlo. Si cambia el contenido del carrito o los datos de entrega, se genera una clave nueva.

Al migrar cuentas de cliente antiguas, solo se vinculan automáticamente las cuentas por restaurante cuyo correo aparece una sola vez en la instalación. Si el mismo correo estaba asociado a varias cuentas locales, no se fusionan por seguridad; el cliente puede crear una identidad global nueva, sin reclamar automáticamente los pedidos antiguos.

Si la API no está en `http://localhost:5080`, configura `VITE_API_URL` con su dirección base. Configura `CORS__Origins` con los orígenes de la PWA, separados por comas. En producción, usa HTTPS y un gestor seguro de secretos. Configura `VITE_CURRENCY` con el código ISO 4217 de la moneda del restaurante (por ejemplo, `LKR`, `EUR` o `USD`); el valor predeterminado es `USD`. Configura `Reports__TimeZone` con la zona horaria del restaurante (por ejemplo, `America/Bogota`) para que los informes diarios respeten su calendario local.

**Correos de reservas (opcional).** Configura `Smtp__Host`, `Smtp__Port`, `Smtp__User`, `Smtp__Password`, `Smtp__From` (y, si quieres, `Smtp__FromName` y `Smtp__EnableSsl`) con los datos del servicio de correo que uses. Con eso, las reservas que dejan un correo (el invitado lo escribe, el personal lo anota o se usa el de la cuenta del cliente) reciben un aviso al confirmarse, rechazarse o cancelarse, con la hora en la zona horaria de quien reservó. Sin `Smtp__Host` no se envía nada y los formularios no piden el correo. Los envíos van por una cola en segundo plano: si el servidor de correo falla, la reserva se guarda igual y el error queda en el registro de la API. Para probar sin enviar nada real: `node scripts/smtp-sink.mjs` levanta un servidor SMTP falso en el puerto 1025.

## Despliegue en la nube

- Prepara una base de datos PostgreSQL administrada, exige TLS en la cadena de conexión (por ejemplo, `SSL Mode=Require;Trust Server Certificate=false` cuando sea compatible) y guarda `ConnectionStrings__RestaurantDb` y `Jwt__Key` como secretos privados de la aplicación.
- Ejecuta las migraciones con un propietario dedicado que no sea superusuario y tenga `BYPASSRLS` deshabilitado. Los superusuarios de PostgreSQL omiten RLS.
- **No uses un pooler en modo transacción** (PgBouncer: el host `-pooler` de Neon o el puerto 6543 de Supabase). La API fija el restaurante con `set_config(..., false)` a nivel de sesión, y con ese pooler una consulta podría ejecutarse con el restaurante de otra conexión. Usa la conexión directa; Npgsql ya agrupa conexiones por su cuenta.

### Base de datos gratis en Neon

1. Crea un proyecto en [neon.tech](https://neon.tech) (plan gratuito, PostgreSQL 17) y copia la cadena de conexión **directa** (sin `-pooler` en el host) del usuario administrador (`neondb_owner`). Ese usuario pertenece a `neon_superuser`, que omite RLS: no lo uses para la API.
2. Crea el rol y la base de la aplicación:

   ```sh
   psql "postgresql://neondb_owner:...@ep-xxxx.<región>.aws.neon.tech/neondb?sslmode=require" \
     -v pwd='<contraseña nueva para mesa_app>' -f scripts/cloud-db-setup.sql
   ```

   La última consulta debe mostrar `rolsuper = f` y `rolbypassrls = f`.
3. Configura la API con el rol `mesa_app` y la base `restaurant`:

   ```
   ConnectionStrings__RestaurantDb="Host=ep-xxxx.<región>.aws.neon.tech;Database=restaurant;Username=mesa_app;Password=...;SSL Mode=Require"
   ```

4. Arranca la API una vez (crea las tablas) y comprueba el aislamiento con `node scripts/isolation-check.mjs` y `node scripts/roles-check.mjs`. Después borra los restaurantes de prueba con `bash scripts/cleanup-test-data.sh`.

El plan gratuito de Neon suspende la base tras unos minutos sin uso; la primera petición después de eso tarda un poco más.

### API y PWA gratis en Render

El archivo [render.yaml](render.yaml) es un *Blueprint* de Render que crea dos servicios del plan gratuito a partir de este repositorio:

- `mesa-cloud-api`: la API, construida con [backend/Restaurant.Api/Dockerfile](backend/Restaurant.Api/Dockerfile). Escucha en el puerto 8080, Render comprueba `/health` y la imagen activa `ASPNETCORE_FORWARDEDHEADERS_ENABLED` para que el límite de peticiones por IP vea la IP real del cliente y no la del proxy de Render.
- `mesa-cloud-web`: la PWA como sitio estático (`npm run build` en `frontend/`), con reescritura de cualquier ruta a `index.html`.

Pasos:

1. Sube el repositorio a GitHub y, en Render, ve a **New → Blueprint**, conecta el repositorio y deja la ruta `render.yaml`.
2. Rellena las variables que el Blueprint deja en blanco:
   - `ConnectionStrings__RestaurantDb` (API): **solo** el texto que va entre comillas en `.env.neon`, desde `Host=` hasta `SSL Mode=Require`. No incluyas las comillas ni la línea siguiente: si se cuela `Require"` la API se detiene con `Couldn't set ssl mode`, y si la contraseña es incorrecta, con `28P01: password authentication failed`.
   - `CORS__Origins` (API): la URL `https://` exacta de la PWA, por ejemplo `https://mesa-cloud-web.onrender.com`.
   - `VITE_API_URL` (PWA): la URL `https://` de la API, sin barra final, por ejemplo `https://mesa-cloud-api.onrender.com`. Se incrusta al compilar, así que si cambia hay que volver a desplegar la PWA.
   - `Jwt__Key` la genera Render y `Reports__TimeZone` vale `UTC` por defecto; cámbiala en **Environment** a la zona del restaurante (por ejemplo `America/Bogota`).
3. Cuando la API responda en `/health`, comprueba el despliegue con `API_URL=https://<api>.onrender.com node scripts/isolation-check.mjs` y borra después los restaurantes de prueba con `ENV_FILE=.env.neon bash scripts/cleanup-test-data.sh`.

Cada `git push` a `main` vuelve a desplegar los dos servicios. En el plan gratuito la API se suspende tras unos 15 minutos sin tráfico y la primera petición siguiente tarda alrededor de un minuto.
- La primera persona registra el restaurante y la cuenta de administrador desde la PWA; no hay credenciales predeterminadas ni usuarios precargados.
- Publica la API con `dotnet publish backend/Restaurant.Api/Restaurant.Api.csproj -c Release`. Despliega el resultado en un host compatible con ASP.NET Core y configura `ASPNETCORE_URLS` o el puerto del host.
- Compila la PWA con `VITE_API_URL=https://<api-host> VITE_CURRENCY=<ISO-4217> npm run build` desde `frontend/` y sirve `frontend/dist/` desde un host estático con HTTPS.
- Configura `CORS__Origins` con el origen HTTPS exacto de la PWA y `Reports__TimeZone` con la zona horaria local del restaurante. Usa HTTPS en ambos hosts.

## Aplicación Android

La app Android empaqueta la interfaz de Mesa Cloud dentro del APK y abre directamente, sin pedir una URL ni abrir el navegador. Requiere Node.js 20+, Java 21+ y Android SDK Platform 35. El proyecto Android queda en `frontend/android/`.

Para probar por USB con la API local, inicia API y PostgreSQL en el computador, configura el túnel ADB y genera el APK:

```sh
adb reverse tcp:5080 tcp:5080
VITE_API_URL=http://localhost:5080 npm run android:debug
```

El APK de depuración se genera en `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. El túnel USB es solo para desarrollo; también debes incluir `https://localhost` en `CORS__Origins` de la API. Para usarla sin computador, publica la API en HTTPS y compila con su dirección fija:

```sh
VITE_API_URL=https://<api-host> VITE_CURRENCY=USD npm run android:release
```

La versión release requiere firma con una clave privada propia antes de distribuirse; no guardes contraseñas ni archivos de firma en Git. La app necesita acceso a la API. El permiso Android de ubicación por sí solo no activa el rastreo: la asignación de pedidos a repartidores y el envío/visualización de posiciones GPS requieren su flujo de aplicación y servidor antes de usarlo con repartidores.

Los mapas de ubicaciones usan Leaflet con teselas de OpenStreetMap y se muestran dentro de la PWA y del APK; requieren conexión a Internet. Se pueden ampliar a pantalla completa y el mapa de entrega dispone de más espacio en el formulario. El registro de cliente solicita país, departamento/estado (opcional) y ciudad; al enfocar un campo se despliega su catálogo completo y al escribir se filtra, con departamentos y ciudades dependientes de la selección anterior (CountriesNow). Cada vez que el cliente selecciona “A domicilio”, se intenta detectar su ubicación actual para centrar el mapa, poner el pin inicial y completar país/departamento/ciudad; si no se obtiene GPS se conserva la zona del perfil y, si falta, se intenta con la ubicación del restaurante. La zona y el pin se pueden cambiar manualmente. Las búsquedas de direcciones consideran esa zona y usan Photon/OpenStreetMap. Al elegir un resultado se mueve el pin, que todavía se puede ajustar manualmente. En Configuración → Restaurante, el administrador también puede centrar el punto en la ubicación aproximada del dispositivo. Al elegir domicilio, el cliente puede buscar su dirección, usar su ubicación actual o tocar/arrastrar el marcador para seleccionar el destino; ambas ubicaciones quedan guardadas y aparecen en el seguimiento del pedido, tanto para el cliente como para el restaurante. El botón de ubicación solicita permiso al dispositivo y muestra la precisión estimada; son puntos seleccionados, no la posición GPS en vivo de un repartidor.

## Roles

| Rol | Acceso |
| --- | --- |
| Administrador | Menú, mesas, punto de venta, cocina e informes |
| Cajero/a | Punto de venta, menú y mesas |
| Cocina | Pantalla de pedidos y actualización de estados |
| Gerente | Seguimiento de cocina e informes diarios |

## Validación

La GitHub Action `.github/workflows/ci.yml` compila el frontend, ejecuta las pruebas del backend y valida el aislamiento multi-tenant y la matriz de permisos contra un PostgreSQL temporal en cada push y pull request. Para validarlo localmente, ejecuta la compilación del frontend con `cd frontend && npm run build`. Valida el backend con `dotnet build backend/Restaurant.Api/Restaurant.Api.csproj` y `dotnet test backend/Restaurant.Api.Tests/Restaurant.Api.Tests.csproj`. En una base de datos de prueba, comprueba manualmente que ocultar una mesa conserve sus pedidos y permita restaurarla tras recargar o cambiar de salón; prueba figuras circulares, rectangulares y triangulares con capacidades pequeñas y grandes; y valida que menús y directorio carguen sin sesión, visibilidad voluntaria del restaurante, cuenta global, pedidos de invitado/autenticados sin duplicación al enviar dos veces, selección entre comer en el restaurante y recoger/domicilio, solicitud/confirmación de reservas, privacidad del historial y distribución móvil en escritorio y tableta.
