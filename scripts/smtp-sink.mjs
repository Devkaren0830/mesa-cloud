// Servidor SMTP de prueba: recibe correos y los guarda en memoria, sin enviar nada a Internet.
//   node scripts/smtp-sink.mjs            (SMTP en el puerto 1025 y consulta HTTP en el 1026)
// Consulta:  GET http://localhost:1026/messages   ·   Vaciar: DELETE http://localhost:1026/messages
import net from 'node:net'
import http from 'node:http'

const smtpPort = Number(process.env.SMTP_PORT ?? 1025)
const httpPort = Number(process.env.SINK_HTTP_PORT ?? 1026)
const messages = []

function decodeBody(raw) {
  const split = raw.indexOf('\n\n')
  const head = split === -1 ? raw : raw.slice(0, split)
  const body = split === -1 ? '' : raw.slice(split + 2)
  const headers = {}
  for (const line of head.replace(/\n[ \t]+/g, ' ').split('\n')) {
    const colon = line.indexOf(':')
    if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim()
  }
  const subject = (headers.subject ?? '').replace(/(\?=)\s+(=\?utf-8\?[bq]\?)/gi, '$1$2').replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_m, kind, text) =>
    kind.toLowerCase() === 'b' ? Buffer.from(text, 'base64').toString('utf8')
      : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8'))
  const encoding = (headers['content-transfer-encoding'] ?? '').toLowerCase()
  const text = encoding === 'base64' ? Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8')
    : encoding === 'quoted-printable' ? Buffer.from(body.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8')
    : body
  return { headers, subject, body: text }
}

net.createServer(socket => {
  socket.setEncoding('utf8')
  let buffer = ''
  let inData = false
  let current = { from: '', to: [], data: '' }
  const reply = line => socket.write(line + '\r\n')
  reply('220 smtp-sink listo')
  socket.on('data', chunk => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\r\n')) !== -1) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      if (inData) {
        if (line === '.') {
          inData = false
          messages.push({ ...current, ...decodeBody(current.data), receivedAt: new Date().toISOString() })
          current = { from: '', to: [], data: '' }
          reply('250 recibido')
        } else {
          current.data += (line.startsWith('..') ? line.slice(1) : line) + '\n'
        }
        continue
      }
      const command = line.slice(0, 4).toUpperCase()
      if (command === 'EHLO' || command === 'HELO') reply('250 smtp-sink')
      else if (command === 'MAIL') { current.from = line.slice(10).replace(/[<>]/g, '').trim(); reply('250 ok') }
      else if (command === 'RCPT') { current.to.push(line.slice(8).replace(/[<>]/g, '').trim()); reply('250 ok') }
      else if (command === 'DATA') { inData = true; reply('354 adelante, termina con .') }
      else if (command === 'QUIT') { reply('221 adiós'); socket.end() }
      else if (command === 'RSET' || command === 'NOOP') reply('250 ok')
      else reply('250 ok')
    }
  })
  socket.on('error', () => {})
}).listen(smtpPort, 'localhost', () => console.log(`SMTP de prueba en localhost:${smtpPort}`))

http.createServer((request, response) => {
  if (request.url === '/messages' && request.method === 'DELETE') { messages.length = 0; response.writeHead(204).end(); return }
  if (request.url === '/messages') { response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(messages)); return }
  response.writeHead(404).end()
}).listen(httpPort, 'localhost', () => console.log(`Consulta en http://localhost:${httpPort}/messages`))
