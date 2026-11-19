// Comprueba los correos de reservas contra una API con SMTP configurado hacia scripts/smtp-sink.mjs.
//   1) node scripts/smtp-sink.mjs
//   2) API con Smtp__Host=localhost Smtp__Port=1025 Smtp__EnableSsl=false Smtp__From=reservas@mesa.test
//   3) API_URL=http://localhost:5081 node scripts/email-check.mjs
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
const logTestRestaurant = (id) => { try { appendFileSync(new URL('./.test-restaurants', import.meta.url), id + '\n') } catch { /* sin permiso de escritura */ } }

const base = process.env.API_URL ?? 'http://localhost:5080'
const sink = process.env.SINK_URL ?? 'http://localhost:1026'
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
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`  ok   ${name}`) }
  else { failures.push(name); console.log(`  FALLA ${name} ${detail}`) }
}
const inbox = async () => (await (await fetch(`${sink}/messages`)).json())
async function waitFor(predicate, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const found = (await inbox()).find(predicate)
    if (found) return found
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return null
}
const noMailFor = async (address, ms = 2000) => {
  await new Promise(resolve => setTimeout(resolve, ms))
  return !(await inbox()).some(message => message.to.includes(address))
}

await fetch(`${sink}/messages`, { method: 'DELETE' })
const config = (await call('GET', '/api/public/config')).json
check('La API tiene el correo activado', config?.emailEnabled === true, JSON.stringify(config))
if (!config?.emailEnabled) process.exit(1)

const password = `Contraseña-${run}-segura`
const reg = await call('POST', '/api/auth/register', null, { restaurantName: `ZZ Correo ${run}`, username: `zz_mail_${run}`, password })
if (reg.status !== 201) { console.error('No se pudo registrar:', reg.status, reg.text); process.exit(2) }
logTestRestaurant(reg.json.restaurantId)
const admin = reg.json.token
const restaurantId = reg.json.restaurantId
const table = (await call('POST', '/api/tables', admin, { name: 'Mesa C1', seats: 6, shape: 'round' })).json
// Mesas distintas para no chocar en horario entre reservas de prueba.
const tables = [table]
for (const n of [2, 3, 4, 5]) tables.push((await call('POST', '/api/tables', admin, { name: `Mesa C${n}`, seats: 6, shape: 'round' })).json)
const day = (n) => new Date(Date.now() + n * 24 * 3600 * 1000).toISOString()

console.log('\nReserva pública de un invitado')
const guestMail = `invitado_${run}@example.com`
const created = await call('POST', `/api/public/${restaurantId}/reservations`, null, {
  name: 'Ana Invitada', phone: '3001112233', requestedAt: day(3), partySize: 4, notes: 'Cerca de la ventana', tableId: tables[0].id, email: guestMail
})
check('Reserva con correo → 201', created.status === 201 && created.json.contactEmail === guestMail, `(${created.status} ${created.text.slice(0, 120)})`)
const confirmation = await waitFor(message => message.to.includes(guestMail))
check('Llega el correo de confirmación', !!confirmation)
check('El asunto menciona la reserva y el restaurante', /Reserva confirmada/.test(confirmation?.subject ?? '') && (confirmation?.subject ?? '').includes(`ZZ Correo ${run}`))
check('El cuerpo trae personas, mesa y notas', /Personas: 4/.test(confirmation?.body ?? '') && /Mesa: Mesa C1/.test(confirmation?.body ?? '') && /Cerca de la ventana/.test(confirmation?.body ?? ''))
const tzAt = new Date(Date.now() + 9 * 24 * 3600 * 1000); tzAt.setUTCHours(1, 0, 0, 0)
const tzGuest = `zona_${run}@example.com`
const tzRes = await call('POST', `/api/public/${restaurantId}/reservations`, null, { name: 'Zona', phone: '3001112233', requestedAt: tzAt.toISOString(), partySize: 2, tableId: tables[4].id, email: tzGuest, timeZone: 'America/Bogota' })
const tzMail = await waitFor(message => message.to.includes(tzGuest))
check('Con zona horaria, el correo usa la hora del cliente (01:00 UTC = 20:00 en Bogotá)', tzRes.status === 201 && /20:00/.test(tzMail?.body ?? ''), tzMail?.body?.split('\n').find(l => l.startsWith('Fecha')))
const badZone = await call('POST', `/api/public/${restaurantId}/reservations`, null, { name: 'Zona', phone: '3001112233', requestedAt: day(10), partySize: 2, tableId: tables[4].id, email: `mala_${run}@example.com`, timeZone: 'No/Existe' })
check('Una zona horaria inválida se ignora (no rompe la reserva)', badZone.status === 201)
check('El remitente es el configurado', confirmation?.from === 'reservas@mesa.test', confirmation?.from)

console.log('\nCorreos inválidos y reservas sin correo')
const bad = await call('POST', `/api/public/${restaurantId}/reservations`, null, {
  name: 'Mala', phone: '3001112233', requestedAt: day(4), partySize: 2, tableId: tables[1].id, email: 'esto-no-es-un-correo'
})
check('Correo inválido → 400', bad.status === 400, `(${bad.status})`)
const injected = await call('POST', `/api/public/${restaurantId}/reservations`, null, {
  name: 'Inyección', phone: '3001112233', requestedAt: day(4), partySize: 2, tableId: tables[1].id, email: 'a@b.co\r\nBcc: victima@example.com'
})
check('Correo con salto de línea → 400', injected.status === 400, `(${injected.status})`)
await waitFor(message => message.to.some(address => address.startsWith('mala_')))
const before = (await inbox()).length
const noMail = await call('POST', `/api/public/${restaurantId}/reservations`, null, {
  name: 'Sin Correo', phone: '3001112233', requestedAt: day(5), partySize: 2, tableId: tables[1].id
})
check('Reserva sin correo → 201 y sin correo enviado', noMail.status === 201 && await noMailFor('nadie') && (await inbox()).length === before)

console.log('\nReserva del personal')
const staffMail = `personal_${run}@example.com`
const staffRes = await call('POST', `/api/tables/${tables[2].id}/reservations`, admin, {
  name: 'Luis Personal', phone: '3004445566', requestedAt: day(6), partySize: 2, notes: null, email: staffMail
})
check('Reserva del personal con correo → 201', staffRes.status === 201 && staffRes.json.contactEmail === staffMail, `(${staffRes.status} ${staffRes.text.slice(0, 100)})`)
check('Llega su confirmación', !!(await waitFor(message => message.to.includes(staffMail))))
check('Correo inválido del personal → 400', (await call('POST', `/api/tables/${tables[2].id}/reservations`, admin, {
  name: 'X', phone: '3004445566', requestedAt: day(7), partySize: 2, email: 'x'
})).status === 400)

console.log('\nCancelar y rechazar')
const cancel = await call('POST', `/api/reservations/${staffRes.json.id}/cancel`, admin)
check('Cancelar → 204', cancel.status === 204)
const cancelMail = await waitFor(message => message.to.includes(staffMail) && /Reserva cancelada/.test(message.subject))
check('Llega el aviso de cancelación', !!cancelMail)
check('Cancelar otra vez → 404 y sin segundo correo', (await call('POST', `/api/reservations/${staffRes.json.id}/cancel`, admin)).status === 404
  && (await inbox()).filter(message => message.to.includes(staffMail) && /cancelada/.test(message.subject)).length === 1)
const declinePatch = await call('PATCH', `/api/reservations/${created.json.id}/status`, admin, { status: 'Declined' })
check('Rechazar → 204', declinePatch.status === 204)
check('Llega el aviso de rechazo', !!(await waitFor(message => message.to.includes(guestMail) && /no pudo aceptar/.test(message.body))))
const countBefore = (await inbox()).filter(message => message.to.includes(guestMail)).length
await call('PATCH', `/api/reservations/${created.json.id}/status`, admin, { status: 'Declined' })
await new Promise(resolve => setTimeout(resolve, 1500))
check('Repetir el mismo estado no reenvía el correo', (await inbox()).filter(message => message.to.includes(guestMail)).length === countBefore)
const reconfirm = await call('PATCH', `/api/reservations/${created.json.id}/status`, admin, { status: 'Confirmed' })
const reconfirmed = reconfirm.status === 204 && !!(await waitFor(() => false, 0)) === false
let confirmations = 0
for (let attempt = 0; attempt < 20 && confirmations < 2; attempt++) {
  confirmations = (await inbox()).filter(message => message.to.includes(guestMail) && /Reserva confirmada/.test(message.subject)).length
  if (confirmations < 2) await new Promise(resolve => setTimeout(resolve, 250))
}
check('Volver a confirmar envía confirmación otra vez', reconfirmed && confirmations >= 2)

console.log('\nCuenta de cliente')
const accountMail = `cuenta_${run}@example.com`
const account = await call('POST', '/api/public/customer/register', null, { name: 'Cuenta Cliente', phone: `31${Math.floor(10000000 + Math.random() * 89999999)}`, email: accountMail, password })
const accountToken = account.json?.token
if (accountToken) {
  const accountRes = await call('POST', `/api/public/${restaurantId}/reservations`, accountToken, { requestedAt: day(8), partySize: 2, tableId: tables[3].id })
  check('La cuenta reserva sin escribir correo → 201', accountRes.status === 201, `(${accountRes.status} ${accountRes.text.slice(0, 100)})`)
  check('Se usa el correo de la cuenta', !!(await waitFor(message => message.to.includes(accountMail))))
} else console.log(`  (sin cuenta de cliente: ${account.status}; se omite)`)

console.log('\nAislamiento')
const other = await call('POST', '/api/auth/register', null, { restaurantName: `ZZ Correo B ${run}`, username: `zz_mailb_${run}`, password })
if (other.status === 201) {
  logTestRestaurant(other.json.restaurantId)
  check('Otro restaurante no puede cancelar mi reserva', (await call('POST', `/api/reservations/${created.json.id}/cancel`, other.json.token)).status === 404)
  check('Otro restaurante no puede cambiar su estado', (await call('PATCH', `/api/reservations/${created.json.id}/status`, other.json.token, { status: 'Declined' })).status === 404)
  check('Su lista de reservas no muestra mi correo', !JSON.stringify((await call('GET', '/api/reservations', other.json.token)).json).includes(guestMail))
}

console.log(`\n${passed} comprobaciones correctas, ${failures.length} fallidas.`)
if (failures.length) { console.log('Fallos:\n - ' + failures.join('\n - ')); process.exit(1) }
