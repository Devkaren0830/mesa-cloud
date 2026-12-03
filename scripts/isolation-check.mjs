// Comprueba el aislamiento entre restaurantes (RLS) contra una API en marcha.
// Crea dos restaurantes de prueba (A y B) y verifica que B no puede ver ni modificar nada de A.
//   node scripts/isolation-check.mjs            (usa http://localhost:5080)
//   API_URL=http://host:puerto node scripts/isolation-check.mjs
// Nota: el registro tiene límite de 3 por hora y por IP; reinicia la API si lo agotaste.
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
const logTestRestaurant = (id) => { try { appendFileSync(new URL('./.test-restaurants', import.meta.url), id + '\n') } catch { /* sin permiso de escritura */ } }

const base = process.env.API_URL ?? 'http://localhost:5080'
const run = randomUUID().slice(0, 8)
let passed = 0
const failures = []

async function call(method, path, token, body, headers = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await response.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* sin cuerpo JSON */ }
  return { status: response.status, json, text }
}

function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  ok   ${name}`) }
  else { failures.push(name); console.log(`  FALLA ${name} ${detail}`) }
}

// Una petición de B sobre un recurso de A debe ser rechazada (4xx), nunca un 2xx.
async function denied(name, method, path, token, body) {
  const r = await call(method, path, token, body)
  check(name, r.status >= 400 && r.status < 500, `(status ${r.status}: ${r.text.slice(0, 120)})`)
}

async function register(label) {
  const username = `zz_iso_${label}_${run}`
  const password = `Contraseña-${run}-${label}`
  const r = await call('POST', '/api/auth/register', null, {
    restaurantName: `ZZ Aislamiento ${label} ${run}`, username, password
  })
  if (r.status !== 201) {
    console.error(`No se pudo registrar el restaurante ${label}: ${r.status} ${r.text}`)
    process.exit(2)
  }
  logTestRestaurant(r.json.restaurantId)
  return { token: r.json.token, restaurantId: r.json.restaurantId, restaurantName: `ZZ Aislamiento ${label} ${run}`, username, password }
}

const A = await register('A')
const B = await register('B')
console.log(`Restaurantes de prueba: A=${A.restaurantId} B=${B.restaurantId}`)

// --- Datos de A ---
const category = (await call('POST', '/api/menu/categories', A.token, { name: 'Cat A', sortOrder: 1 })).json
const item = (await call('POST', '/api/menu/items', A.token, {
  categoryId: category.id, name: 'Plato secreto de A', description: 'x', price: 10000, imageUrl: null, isAvailable: true
})).json
const table = (await call('POST', '/api/tables', A.token, { name: 'Mesa A1', seats: 4, shape: 'round' })).json
const when = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString()
const reservation = (await call('POST', `/api/tables/${table.id}/reservations`, A.token, {
  name: 'Cliente de A', phone: '3001234567', requestedAt: when, partySize: 2, notes: null
})).json
const order = (await call('POST', '/api/orders', A.token, {
  type: 'DineIn', tableId: table.id, items: [{ menuItemId: item.id, quantity: 1, notes: null }]
})).json
check('A creó categoría, plato, mesa, reserva y pedido', [category?.id, item?.id, table?.id, reservation?.id, order?.id].every(Boolean),
  JSON.stringify({ category, item, table, reservation, order }).slice(0, 300))
if (!order?.id) { console.error('Faltan datos de A; no se puede continuar.'); process.exit(2) }

const aIds = [category.id, item.id, table.id, reservation.id, order.id]
const leaks = (value) => aIds.some(id => JSON.stringify(value).includes(id)) || JSON.stringify(value).includes('Plato secreto de A')

// --- B no ve listas de A ---
console.log('\nListas vistas por B')
for (const path of ['/api/menu', '/api/tables', '/api/orders', '/api/reservations', '/api/customers', '/api/users',
  '/api/activity', '/api/floor-plan', '/api/reports/daily', `/api/tables/${table.id}/reservations`]) {
  const r = await call('GET', path, B.token)
  check(`GET ${path.replace(table.id, '{mesaA}')} no filtra datos de A`, !leaks(r.json ?? r.text) && r.status < 500, `(status ${r.status})`)
}
const bUsers = (await call('GET', '/api/users', B.token)).json
check('B solo ve a su propio usuario', Array.isArray(bUsers) && bUsers.length === 1 && bUsers[0].username === B.username)

// --- B no puede modificar recursos de A ---
console.log('\nEscrituras de B sobre recursos de A')
await denied('PUT plato de A', 'PUT', `/api/menu/items/${item.id}`, B.token,
  { categoryId: category.id, name: 'hackeado', description: null, price: 1, imageUrl: null, isAvailable: true })
await denied('POST plato en categoría de A', 'POST', '/api/menu/items', B.token,
  { categoryId: category.id, name: 'intruso', description: null, price: 1, imageUrl: null, isAvailable: true })
await denied('PUT mesa de A', 'PUT', `/api/tables/${table.id}`, B.token, { name: 'hackeada', seats: 2, shape: 'round' })
await denied('PUT ocupación de mesa de A', 'PUT', `/api/tables/${table.id}/occupancy`, B.token, { isOccupied: true })
await denied('PUT mesa de A en el plano', 'PUT', `/api/tables/${table.id}/floor-plan`, B.token, { roomId: null })
await denied('DELETE mesa de A del plano', 'DELETE', `/api/tables/${table.id}/floor-plan`, B.token)
await denied('POST reserva en mesa de A', 'POST', `/api/tables/${table.id}/reservations`, B.token,
  { name: 'Intruso', phone: '3009999999', requestedAt: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(), partySize: 2, notes: null })
await denied('POST cancelar reserva de A', 'POST', `/api/reservations/${reservation.id}/cancel`, B.token)
await denied('PATCH estado de reserva de A', 'PATCH', `/api/reservations/${reservation.id}/status`, B.token, { status: 'Declined' })
await denied('PATCH estado de pedido de A', 'PATCH', `/api/orders/${order.id}/status`, B.token, { status: 'Ready' })
await denied('POST cobrar pedido de A', 'POST', `/api/orders/${order.id}/checkout`, B.token, { method: 'Cash' })
await denied('POST pedido de B con mesa de A', 'POST', '/api/orders', B.token,
  { type: 'DineIn', tableId: table.id, items: [{ menuItemId: item.id, quantity: 1, notes: null }] })
await denied('POST pedido de B con plato de A', 'POST', '/api/orders', B.token,
  { type: 'TakeAway', tableId: null, items: [{ menuItemId: item.id, quantity: 1, notes: null }] })

// --- Roles propios ---
console.log('\nRoles propios de A vistos por B')
const roleA = (await call('POST', '/api/roles', A.token, { name: 'Rol secreto de A', permissions: ['pos'] })).json
check('A creó un rol propio', !!roleA?.id)
const rolesB = await call('GET', '/api/roles', B.token)
check('GET /api/roles de B no incluye el rol de A', !JSON.stringify(rolesB.json).includes('Rol secreto de A'))
await denied('PUT rol de A', 'PUT', `/api/roles/${roleA.id}`, B.token, { name: 'hackeado', permissions: [] })
await denied('DELETE rol de A', 'DELETE', `/api/roles/${roleA.id}`, B.token)
await denied('POST usuario en B con rol de A', 'POST', '/api/users', B.token, { username: `zz_iso_x_${run}`, password: `Contraseña-${run}-x`, roleId: roleA.id })
const bUser = (await call('GET', '/api/users', B.token)).json[0]
await denied('PUT rol de un usuario de B con rol de A', 'PUT', `/api/users/${bUser.id}/role`, B.token, { roleId: roleA.id })

await denied('Vista previa en B con el rol de A', 'POST', `/api/roles/${roleA.id}/preview`, B.token)

await denied('Desactivar a un usuario de A desde B', 'PUT', `/api/users/${bUser.id === undefined ? 'x' : (await call('GET', '/api/users', A.token)).json[0].id}/active`, B.token, { isActive: false })
await denied('Restablecer la contraseña de un usuario de A desde B', 'PUT', `/api/users/${(await call('GET', '/api/users', A.token)).json[0].id}/password`, B.token, { newPassword: 'OtraContraseña-123456' })

// --- Anónimo y sin token ---
console.log('\nAcceso público y sin sesión')
for (const path of ['/api/menu', '/api/tables', '/api/orders', '/api/users']) {
  const r = await call('GET', path, null)
  check(`GET ${path} sin token → 401`, r.status === 401, `(status ${r.status})`)
}
const publicB = await call('GET', `/api/public/${B.restaurantId}/menu`)
check('Menú público de B no incluye platos de A', publicB.status === 200 && !leaks(publicB.json))
const publicA = await call('GET', `/api/public/${A.restaurantId}/menu`)
check('Menú público de A sí incluye su plato', publicA.status === 200 && JSON.stringify(publicA.json).includes('Plato secreto de A'))
const planB = await call('GET', `/api/public/${B.restaurantId}/floor-plan`)
check('Plano público de B no incluye mesas de A', !leaks(planB.json ?? planB.text))

// A en el directorio público: la política del directorio no debe dejar que B lea la fila de A.
const secretRoom = 'Salón secreto de A'
await call('PUT', '/api/floor-plan', A.token, { objects: [{ id: randomUUID(), kind: 'room', x: 28, y: 30, width: 1040, height: 620, label: secretRoom, roomId: null }] })
await call('PUT', '/api/restaurant/directory', A.token, { isListed: true })
// B guarda su plano después: su fila pasa al final de la tabla y la de A queda delante, que es cuando
// un "SELECT … FROM restaurants" sin filtro por id devolvería la de A.
await call('PUT', '/api/floor-plan', B.token, { objects: [{ id: randomUUID(), kind: 'room', x: 28, y: 30, width: 1040, height: 620, label: 'Salón de B', roomId: null }] })
const ownPlanB = await call('GET', '/api/floor-plan', B.token)
check('Plano de B no trae el de A (A listado en el directorio)', ownPlanB.status === 200 && !JSON.stringify(ownPlanB.json).includes(secretRoom))
const pubPlanB = await call('GET', `/api/public/${B.restaurantId}/floor-plan`)
check('Plano público de B no trae el de A (A listado)', !JSON.stringify(pubPlanB.json ?? pubPlanB.text).includes(secretRoom))
const profileB = await call('GET', '/api/restaurant/profile', B.token)
check('Perfil de B no muestra el nombre de A (A listado)', profileB.status === 200 && !JSON.stringify(profileB.json).includes(A.restaurantName), JSON.stringify(profileB.json))
await call('PUT', '/api/restaurant/directory', A.token, { isListed: false })
await denied('Reserva pública en mesa de A usando el restaurante B', 'POST', `/api/public/${B.restaurantId}/reservations`, null,
  { name: 'Intruso', phone: '3009999999', requestedAt: new Date(Date.now() + 6 * 24 * 3600 * 1000).toISOString(), partySize: 2, tableId: table.id, notes: null })
const orderPublic = await call('POST', `/api/public/${B.restaurantId}/orders`, null,
  { name: 'Intruso', phone: '3009999999', type: 'TakeAway', deliveryAddress: null, items: [{ menuItemId: item.id, quantity: 1, notes: null }] },
  { 'Idempotency-Key': randomUUID() })
check('Pedido público en B con plato de A es rechazado', orderPublic.status >= 400 && orderPublic.status < 500, `(status ${orderPublic.status})`)

// --- A sigue intacto ---
console.log('\nDatos de A después de los ataques')
const aMenu = (await call('GET', '/api/menu', A.token)).json
check('Plato de A conserva nombre y precio', JSON.stringify(aMenu).includes('Plato secreto de A') && !JSON.stringify(aMenu).includes('hackeado') && !JSON.stringify(aMenu).includes('intruso'))
const aTables = (await call('GET', '/api/tables', A.token)).json
const aTable = aTables.find(t => t.id === table.id)
check('Mesa de A conserva nombre y no quedó ocupada manualmente', aTable?.name === 'Mesa A1' && !aTable.isManuallyOccupied)
const aOrders = (await call('GET', '/api/orders', A.token)).json
check('Pedido de A sigue activo y sin cobrar', JSON.stringify(aOrders).includes(order.id))
const aRes = (await call('GET', `/api/tables/${table.id}/reservations`, A.token)).json
check('A tiene una sola reserva y no fue cancelada', Array.isArray(aRes) && aRes.length === 1 && aRes[0].status !== 'Cancelled' && aRes[0].status !== 'Declined')

console.log(`\n${passed} comprobaciones correctas, ${failures.length} fallidas.`)
if (failures.length) { console.log('Fallos:\n - ' + failures.join('\n - ')); process.exit(1) }
console.log('Los restaurantes de prueba quedan anotados; bórralos con: bash scripts/cleanup-test-data.sh')
