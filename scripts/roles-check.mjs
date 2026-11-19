// Comprueba la matriz de permisos por rol contra una API en marcha.
//   node scripts/roles-check.mjs            (usa http://localhost:5080)
// Crea un restaurante de prueba con un usuario por rol y una cuenta de cliente global.
// Límites de registro: 3 restaurantes/hora y 5 clientes/hora por IP; reinicia la API si los agotas.
import { randomUUID } from 'node:crypto'

const base = process.env.API_URL ?? 'http://localhost:5080'
const run = randomUUID().slice(0, 8)
let passed = 0
const failures = []

async function call(method, path, token, body) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await response.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* sin JSON */ }
  return { status: response.status, json, text }
}

const password = `Contraseña-${run}-segura`
const reg = await call('POST', '/api/auth/register', null, { restaurantName: `ZZ Roles ${run}`, username: `zz_roles_admin_${run}`, password })
if (reg.status !== 201) { console.error('No se pudo registrar el restaurante:', reg.status, reg.text); process.exit(2) }
const tokens = { Administrator: reg.json.token }
for (const role of ['Cashier', 'Kitchen', 'Manager']) {
  const username = `zz_roles_${role.toLowerCase()}_${run}`
  const created = await call('POST', '/api/users', tokens.Administrator, { username, password, role })
  if (created.status >= 300) { console.error(`No se pudo crear ${role}:`, created.status, created.text); process.exit(2) }
  const login = await call('POST', '/api/auth/login', null, { username, password })
  tokens[role] = login.json.token
}
const customer = await call('POST', '/api/public/customer/register', null, {
  name: 'Cliente Roles', phone: `31${Math.floor(10000000 + Math.random() * 89999999)}`, email: `zz_roles_${run}@example.com`, password
})
tokens.Customer = customer.json?.token
if (!tokens.Customer) console.log(`(Sin cuenta de cliente: ${customer.status}; se omite esa parte)`)

const table = (await call('POST', '/api/tables', tokens.Administrator, { name: 'Mesa R1', seats: 4, shape: 'round' })).json
const ghost = randomUUID()
const future = new Date(Date.now() + 4 * 24 * 3600 * 1000).toISOString()

// ruta → roles permitidos. Una petición "permitida" puede dar 400/404 por datos inválidos, pero nunca 401/403.
const ALL = ['Administrator', 'Cashier', 'Kitchen', 'Manager']
const matrix = [
  ['GET', '/api/users', undefined, ['Administrator']],
  ['POST', '/api/users', {}, ['Administrator']],
  ['GET', '/api/restaurant/directory', undefined, ['Administrator']],
  ['POST', '/api/menu/categories', {}, ['Administrator']],
  ['POST', '/api/menu/items', {}, ['Administrator']],
  ['POST', '/api/tables', {}, ['Administrator']],
  ['GET', '/api/floor-plan', undefined, ['Administrator']],
  ['GET', '/api/reports/daily', undefined, ['Administrator', 'Manager']],
  ['GET', '/api/customers', undefined, ['Administrator', 'Manager']],
  ['GET', '/api/activity', undefined, ['Administrator', 'Manager']],
  ['GET', '/api/reservations', undefined, ['Administrator', 'Manager']],
  ['PATCH', `/api/reservations/${ghost}/status`, { status: 'Confirmed' }, ['Administrator', 'Manager']],
  ['GET', '/api/orders', undefined, ALL],
  ['GET', '/api/menu', undefined, ALL],
  ['GET', '/api/tables', undefined, ALL],
  ['POST', '/api/orders', { type: 'TakeAway', tableId: null, items: [] }, ['Administrator', 'Cashier']],
  ['POST', `/api/orders/${ghost}/checkout`, { method: 'Cash' }, ['Administrator', 'Cashier']],
  ['PUT', `/api/tables/${ghost}/occupancy`, { isOccupied: true }, ['Administrator', 'Cashier']],
  ['PATCH', `/api/orders/${ghost}/status`, { status: 'Ready' }, ['Administrator', 'Kitchen']],
  ['GET', `/api/tables/${table.id}/reservations`, undefined, ['Administrator', 'Manager', 'Cashier']],
  ['POST', `/api/tables/${table.id}/reservations`, { name: 'X', phone: '', requestedAt: future, partySize: 99, notes: null }, ['Administrator', 'Manager', 'Cashier']],
  ['POST', `/api/reservations/${ghost}/cancel`, undefined, ['Administrator', 'Manager', 'Cashier']]
]

for (const [method, path, body, allowed] of matrix) {
  const label = `${method} ${path.replace(table.id, '{mesa}').replace(ghost, '{id}')}`
  for (const role of ALL) {
    const r = await call(method, path, tokens[role], body)
    const permitted = r.status !== 401 && r.status !== 403
    const expected = allowed.includes(role)
    const ok = permitted === expected && r.status < 500
    if (ok) passed++
    else { failures.push(`${label} con ${role}`); console.log(`  FALLA ${label} con ${role}: ${expected ? 'debía poder' : 'no debía poder'} (status ${r.status})`) }
  }
  const anon = await call(method, path, null, body)
  if (anon.status === 401) passed++
  else { failures.push(`${label} sin sesión`); console.log(`  FALLA ${label} sin sesión (status ${anon.status})`) }
  if (tokens.Customer) {
    const c = await call(method, path, tokens.Customer, body)
    if (c.status === 401 || c.status === 403) passed++
    else { failures.push(`${label} con cuenta de cliente`); console.log(`  FALLA ${label} con cuenta de cliente (status ${c.status})`) }
  }
}

console.log(`\n${passed} comprobaciones correctas, ${failures.length} fallidas.`)
if (failures.length) process.exit(1)
