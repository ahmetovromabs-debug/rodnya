import { mkdirSync, openSync, closeSync, existsSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

process.umask(0o077)
const root = fileURLToPath(new URL('../', import.meta.url))
const data = join(homedir(), '.local', 'share', 'rodnya')
const site = 'http://127.0.0.1:4317/'
async function ready() {
  try {
    const response = await fetch(site, { signal: AbortSignal.timeout(850) })
    if (!response.ok) return false
    return (await response.text()).includes('<title>Родня — семейное древо</title>')
  } catch {
    return false
  }
}
async function start() {
  if (await ready()) return
  if (!existsSync(resolve(root, 'dist/index.html')))
    throw Error('Сначала выполни npm run build в папке проекта.')
  mkdirSync(data, { mode: 0o700, recursive: true })
  const log = join(data, 'server.log')
  const fd = openSync(log, 'a', 0o600)
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/start.ts'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', fd, fd],
    env: {
      ...process.env,
      PORT: '4317',
      HOST: '127.0.0.1',
      PUBLIC_URL: '',
      RODNYA_DATA: data,
      RODNYA_IMPORT: '',
    },
  })
  closeSync(fd)
  child.unref()
  for (let n = 0; n < 60; n++) {
    await delay(120)
    if (await ready()) {
      if (child.pid) writeFileSync(join(data, 'server.pid'), String(child.pid), { mode: 0o600 })
      return
    }
    if (child.exitCode !== null) break
  }
  throw Error('Не удалось запустить сайт. Подробности в ' + log)
}
try {
  await start()
  console.log('Родня запущена. Открой в браузере ' + site)
  console.log('Это окно можно закрыть.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
