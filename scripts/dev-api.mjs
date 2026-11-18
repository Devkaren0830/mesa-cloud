// Ejecuta la API y la reinicia al guardar cambios en backend/Restaurant.Api (.cs, .sql, .json, .csproj).
// Mata todo el grupo de procesos antes de relanzar, así no queda ninguna API vieja ocupando el puerto
// (con `dotnet watch` en Linux el proceso hijo quedaba huérfano).
import { spawn } from 'node:child_process'
import { watch } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const apiDir = path.join(root, 'backend', 'Restaurant.Api')
const watched = /\.(cs|sql|json|csproj)$/
const ignored = /[\\/](bin|obj)[\\/]/

let child = null
let restarting = false
let pending = false
let timer = null

function start() {
  child = spawn('dotnet', ['run', '--project', path.join(apiDir, 'Restaurant.Api.csproj'), '--no-launch-profile'], {
    stdio: 'inherit',
    detached: true // grupo de procesos propio, para poder cerrarlo entero
  })
  child.on('exit', () => { child = null })
}

function stop() {
  return new Promise(resolve => {
    if (!child) return resolve()
    const current = child
    const force = setTimeout(() => { try { process.kill(-current.pid, 'SIGKILL') } catch {} }, 5000)
    current.once('exit', () => { clearTimeout(force); resolve() })
    try { process.kill(-current.pid, 'SIGTERM') } catch { clearTimeout(force); resolve() }
  })
}

async function restart() {
  if (restarting) { pending = true; return }
  restarting = true
  console.log('[dev-api] Cambios detectados, reiniciando la API…')
  await stop()
  start()
  restarting = false
  if (pending) { pending = false; void restart() }
}

watch(apiDir, { recursive: true }, (_event, filename) => {
  if (!filename || ignored.test(`${path.sep}${filename}`) || !watched.test(filename)) return
  clearTimeout(timer)
  timer = setTimeout(() => void restart(), 400)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => { await stop(); process.exit(0) })
}
process.on('exit', () => { if (child) try { process.kill(-child.pid, 'SIGKILL') } catch {} })

start()
