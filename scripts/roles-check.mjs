// Comprueba la matriz de permisos por rol contra una API en marcha.
//   node scripts/roles-check.mjs            (usa http://localhost:5080)
// Crea un restaurante de prueba con un usuario por rol y una cuenta de cliente global.
// Límites de registro: 3 restaurantes/hora y 5 clientes/hora por IP; reinicia la API si los agotas.
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
const logTestRestaurant = (id) => { try { appendFileSync(new URL('./.test-restaurants', import.meta.url), id + '\n') } catch { /* sin permiso de escritura */ } }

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
logTestRestaurant(reg.json.restaurantId)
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
  ['GET', '/api/activity', undefined, ['Administrator']],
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


// --- Roles propios y permisos configurables ---
console.log('\nRoles propios')
const check = (name, ok, detail = '') => {
  if (ok) passed++
  else { failures.push(name); console.log(`  FALLA ${name} ${detail}`) }
}
const admin = tokens.Administrator
const forbidden = (r) => r.status === 403
const rolesList = (await call('GET', '/api/roles', admin)).json
check('GET /api/roles lista los 4 roles de siempre', Array.isArray(rolesList) && ['Administrator', 'Manager', 'Cashier', 'Kitchen'].every(k => rolesList.some(r => r.systemKey === k)))
check('El Administrador tiene todos los permisos', rolesList.find(r => r.systemKey === 'Administrator')?.permissions.length >= 10)
for (const role of ['Manager', 'Cashier', 'Kitchen']) {
  check(`GET /api/roles con ${role} → 403`, forbidden(await call('GET', '/api/roles', tokens[role])))
  check(`POST /api/roles con ${role} → 403`, forbidden(await call('POST', '/api/roles', tokens[role], { name: 'X', permissions: [] })))
}
check('Permiso desconocido → 400', (await call('POST', '/api/roles', admin, { name: 'Raro', permissions: ['volar'] })).status === 400)
check('Nombre de rol de siempre → 400', (await call('POST', '/api/roles', admin, { name: 'Cashier', permissions: [] })).status === 400)
const created = await call('POST', '/api/roles', admin, { name: 'Mesero', permissions: ['tables.occupy', 'reservations.table'] })
check('Crear rol propio → 201', created.status === 201, `(${created.status} ${created.text})`)
check('Nombre duplicado → 409', (await call('POST', '/api/roles', admin, { name: 'mesero', permissions: [] })).status === 409)
const roleId = created.json.id
const meseroUser = `zz_roles_mesero_${run}`
const newUser = await call('POST', '/api/users', admin, { username: meseroUser, password, roleId })
check('Crear usuario con rol propio → 201', newUser.status === 201, `(${newUser.status} ${newUser.text})`)
const meseroToken = (await call('POST', '/api/auth/login', null, { username: meseroUser, password })).json?.token
const me = (await call('GET', '/api/auth/me', meseroToken)).json
check('/api/auth/me muestra rol propio y permisos', me?.role === 'Staff' && me.roleName === 'Mesero' && me.permissions.includes('tables.occupy') && !me.permissions.includes('pos'), JSON.stringify(me))
const status = async (method, path, body) => (await call(method, path, meseroToken, body)).status
check('Mesero sin "pos" no puede crear pedidos', await status('POST', '/api/orders', { type: 'TakeAway', tableId: null, items: [] }) === 403)
check('Mesero puede marcar mesas', await status('PUT', `/api/tables/${ghost}/occupancy`, { isOccupied: true }) !== 403)
check('Mesero no ve la lista de reservas de clientes', await status('GET', '/api/reservations') === 403)
check('Mesero no edita el menú', await status('POST', '/api/menu/categories', {}) === 403)
check('Mesero ve pedidos (personal)', await status('GET', '/api/orders') === 200)
check('Mesero no gestiona equipo', await status('GET', '/api/users') === 403)

// activar y desactivar permisos: efecto inmediato
check('Activar "pos"', (await call('PUT', `/api/roles/${roleId}`, admin, { name: 'Mesero', permissions: ['pos', 'tables.occupy', 'reservations.table'] })).status === 204)
check('Con "pos" activado el pedido ya no da 403', await status('POST', '/api/orders', { type: 'TakeAway', tableId: null, items: [] }) !== 403)
check('Desactivar "tables.occupy"', (await call('PUT', `/api/roles/${roleId}`, admin, { name: 'Mesero', permissions: ['pos', 'reservations.table'] })).status === 204)
check('Sin "tables.occupy" ya da 403', await status('PUT', `/api/tables/${ghost}/occupancy`, { isOccupied: true }) === 403)
check('Dependencia: kitchen.update añade kitchen.view', (await call('PUT', `/api/roles/${roleId}`, admin, { name: 'Mesero', permissions: ['kitchen.update'] })).status === 204
  && JSON.stringify((await call('GET', '/api/roles', admin)).json.find(r => r.id === roleId).permissions) === JSON.stringify(['kitchen.view', 'kitchen.update']))
check('Cocina propia puede cambiar estados', await status('PATCH', `/api/orders/${ghost}/status`, { status: 'Ready' }) !== 403)

// roles de siempre: permisos editables
const cashierRole = (await call('GET', '/api/roles', admin)).json.find(r => r.systemKey === 'Cashier')
check('Quitar "pos" al Cajero', (await call('PUT', `/api/roles/${cashierRole.id}`, admin, { permissions: ['tables.occupy'] })).status === 204)
check('Cajero sin "pos" recibe 403 al cobrar', (await call('POST', `/api/orders/${ghost}/checkout`, tokens.Cashier, { method: 'Cash' })).status === 403)
check('Restaurar permisos del Cajero', (await call('PUT', `/api/roles/${cashierRole.id}`, admin, { permissions: ['pos', 'tables.occupy', 'reservations.table'] })).status === 204)
const adminRole = (await call('GET', '/api/roles', admin)).json.find(r => r.systemKey === 'Administrator')
check('El rol Administrador no se edita', (await call('PUT', `/api/roles/${adminRole.id}`, admin, { permissions: [] })).status === 400)
check('Los roles de siempre no se borran', (await call('DELETE', `/api/roles/${cashierRole.id}`, admin)).status === 400)

// borrar rol con miembros y reasignar
check('Borrar rol con miembros → 409', (await call('DELETE', `/api/roles/${roleId}`, admin)).status === 409)
const memberId = (await call('GET', '/api/users', admin)).json.find(u => u.username === meseroUser).id
check('Reasignar al usuario a Cocina', (await call('PUT', `/api/users/${memberId}/role`, admin, { role: 'Kitchen' })).status === 204)
check('Tras reasignar, el usuario pierde el rol propio al instante', await status('PATCH', `/api/orders/${ghost}/status`, { status: 'Ready' }) !== 403 && await status('GET', '/api/reservations') === 403)
check('No se puede cambiar el propio rol', (await call('PUT', `/api/users/${(await call('GET', '/api/users', admin)).json.find(u => u.username.startsWith('zz_roles_admin')).id}/role`, admin, { role: 'Cashier' })).status === 400)
check('Borrar rol sin miembros → 204', (await call('DELETE', `/api/roles/${roleId}`, admin)).status === 204)


// --- Vista previa ("Ver como este rol") ---
console.log('\nVista previa de un rol')
const previewRole = (await call('POST', '/api/roles', admin, { name: 'Previsualizar', permissions: ['pos'] })).json.id
for (const role of ['Manager', 'Cashier', 'Kitchen']) {
  check(`Vista previa con ${role} → 403`, forbidden(await call('POST', `/api/roles/${previewRole}/preview`, tokens[role])))
}
check('Vista previa sin sesión → 401', (await call('POST', `/api/roles/${previewRole}/preview`, null)).status === 401)
check('Vista previa del rol Administrador → 404', (await call('POST', `/api/roles/${adminRole.id}/preview`, admin)).status === 404)
check('Vista previa de un rol inexistente → 404', (await call('POST', `/api/roles/${ghost}/preview`, admin)).status === 404)
const preview = await call('POST', `/api/roles/${previewRole}/preview`, admin)
check('Admin abre la vista previa → 200', preview.status === 200 && preview.json.isPreview === true && preview.json.roleName === 'Previsualizar', `(${preview.status} ${preview.text.slice(0, 120)})`)
const pt = preview.json?.token
const pStatus = async (method, path, body) => (await call(method, path, pt, body)).status
const pMe = (await call('GET', '/api/auth/me', pt)).json
check('/api/auth/me con vista previa muestra el rol probado', pMe?.role === 'Staff' && pMe.roleName === 'Previsualizar' && JSON.stringify(pMe.permissions) === '["pos"]', JSON.stringify(pMe))
check('En vista previa no se gestiona el equipo', await pStatus('GET', '/api/users') === 403)
check('En vista previa no se editan roles', await pStatus('GET', '/api/roles') === 403)
check('En vista previa no se puede abrir otra vista previa (sin escalar)', await pStatus('POST', `/api/roles/${previewRole}/preview`) === 403)
check('En vista previa sí se puede lo permitido ("pos")', await pStatus('POST', '/api/orders', { type: 'TakeAway', tableId: null, items: [] }) !== 403)
check('En vista previa se rechaza lo no permitido (ocupar mesa)', await pStatus('PUT', `/api/tables/${ghost}/occupancy`, { isOccupied: true }) === 403)
check('Quitar "pos" al rol afecta a la vista previa abierta', (await call('PUT', `/api/roles/${previewRole}`, admin, { name: 'Previsualizar', permissions: [] })).status === 204
  && await pStatus('POST', '/api/orders', { type: 'TakeAway', tableId: null, items: [] }) === 403)
check('El administrador sigue con todos sus permisos', (await call('GET', '/api/users', admin)).status === 200)
check('Borrar el rol invalida la vista previa abierta', (await call('DELETE', `/api/roles/${previewRole}`, admin)).status === 204 && await pStatus('GET', '/api/orders') === 403)


// --- Desactivar cuentas y restablecer contraseñas ---
console.log('\nAdministrar personas')
const staffName = `zz_roles_baja_${run}`
await call('POST', '/api/users', admin, { username: staffName, password, role: 'Cashier' })
const staffId = (await call('GET', '/api/users', admin)).json.find(u => u.username === staffName).id
const staffToken = (await call('POST', '/api/auth/login', null, { username: staffName, password })).json?.token
check('La cuenta nueva entra y su listado dice activa', !!staffToken && (await call('GET', '/api/users', admin)).json.find(u => u.id === staffId).isActive === true)
check('Con su token puede ver pedidos', (await call('GET', '/api/orders', staffToken)).status === 200)
for (const role of ['Manager', 'Cashier', 'Kitchen']) {
  check(`Desactivar con ${role} → 403`, forbidden(await call('PUT', `/api/users/${staffId}/active`, tokens[role], { isActive: false })))
  check(`Restablecer contraseña con ${role} → 403`, forbidden(await call('PUT', `/api/users/${staffId}/password`, tokens[role], { newPassword: 'OtraContraseña-123456' })))
}
const adminId = (await call('GET', '/api/users', admin)).json.find(u => u.username.startsWith('zz_roles_admin')).id
check('No puedes desactivar tu propia cuenta', (await call('PUT', `/api/users/${adminId}/active`, admin, { isActive: false })).status === 400)
check('No restableces tu propia contraseña por aquí', (await call('PUT', `/api/users/${adminId}/password`, admin, { newPassword: 'OtraContraseña-123456' })).status === 400)
check('Contraseña nueva demasiado corta → 400', (await call('PUT', `/api/users/${staffId}/password`, admin, { newPassword: 'corta' })).status === 400)
check('Desactivar usuario inexistente → 404', (await call('PUT', `/api/users/${ghost}/active`, admin, { isActive: false })).status === 404)
check('Desactivar la cuenta → 204', (await call('PUT', `/api/users/${staffId}/active`, admin, { isActive: false })).status === 204)
check('Su token deja de servir al instante', (await call('GET', '/api/orders', staffToken)).status === 403)
check('Ya no puede iniciar sesión', (await call('POST', '/api/auth/login', null, { username: staffName, password })).status === 401)
check('El listado la marca inactiva', (await call('GET', '/api/users', admin)).json.find(u => u.id === staffId).isActive === false)
const newPassword = `Nueva-${run}-contraseña`
check('Restablecer contraseña → 204', (await call('PUT', `/api/users/${staffId}/password`, admin, { newPassword })).status === 204)
check('Reactivar la cuenta → 204', (await call('PUT', `/api/users/${staffId}/active`, admin, { isActive: true })).status === 204)
check('La contraseña vieja ya no sirve', (await call('POST', '/api/auth/login', null, { username: staffName, password })).status === 401)
check('La contraseña nueva sí', (await call('POST', '/api/auth/login', null, { username: staffName, password: newPassword })).status === 200)

console.log(`\n${passed} comprobaciones correctas, ${failures.length} fallidas.`)
if (failures.length) process.exit(1)
