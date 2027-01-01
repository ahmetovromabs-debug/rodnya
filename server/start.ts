import { createServer, type Server } from 'node:http'
import { networkInterfaces, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import express from 'express'
import { Library } from './library'
import { application } from './app'
import { Issue } from './schema'

process.umask(0o077)
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || (dev ? 4316 : 4317))
const base = process.env.PUBLIC_URL?.replace(/\/$/, '')
const local = process.env.HOST || '127.0.0.1'
const root = resolve(process.env.RODNYA_DATA || join(homedir(), '.local', 'share', 'rodnya'))
const db = new Library(root)
await db.seed(process.env.RODNYA_IMPORT)
const addresses = Object.entries(networkInterfaces())
  .filter(([k]) => /^(en\d|wlan|eth|wl|eno)/.test(k))
  .flatMap(([, a]) => a || [])
  .filter(
    (a) =>
      !a.internal && a.family === 'IPv4' && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
  )
const lan =
  !dev && !base && local === '127.0.0.1' && process.env.RODNYA_LAN !== '0' ? addresses[0]?.address : null
const shared = lan ? 'http://' + lan + ':' + port : ''
const servers: Server[] = []
let starting: Promise<string> | null = null
async function enableLan() {
  if (!lan) return ''
  if (!starting)
    starting = new Promise<string>((ok, fail) => {
      const srv = createServer(app)
      srv.once('error', () => {
        starting = null
        fail(new Issue(503, 'Не получилось открыть доступ по Wi-Fi. Подключись к сети и попробуй снова.'))
      })
      srv.listen(port, lan, () => {
        servers.push(srv)
        ok(shared)
      })
    })
  return starting
}
const app = application(db, {
  desktop: !base && local === '127.0.0.1',
  publicUrl: base,
  onInvite: enableLan,
  lan: shared,
})
if (dev) {
  const vite = await import('vite')
  const server = await vite.createServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' })
  app.use(server.middlewares)
} else {
  const path = resolve('dist')
  if (!existsSync(join(path, 'index.html'))) throw Error('Сначала выполни npm run build')
  app.use((_req, res, next) => {
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    )
    next()
  })
  app.use(express.static(path, { index: false }))
  app.get(/.*/, (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.sendFile('index.html', { root: path, cacheControl: false })
  })
}
servers.push(app.listen(port, local, () => console.log('Родня открыта на http://' + local + ':' + port)))
if (lan && db.db.prepare('select 1 from invites limit 1').get())
  enableLan().catch((e) => console.warn(e.message))
function stop() {
  for (const server of servers) {
    server.close()
    server.closeAllConnections()
  }
  db.db.close()
  process.exit(0)
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
