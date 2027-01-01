import { basename } from 'node:path'
import express, { type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { Library } from './library'
import { Issue, check, parseTree } from './schema'
import type { Size } from './pictures'
import { archive, importFile } from './archive'
import { writeGed } from './gedcom'
import { printSchema, render } from './render'
import { portablePage } from './portable'
import { emptyTree } from '../src/data/model'

export function isDesktop(request: Request) {
  const addr = request.socket.remoteAddress
  return (
    (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1') &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(request.hostname)
  )
}
export type Options = {
  desktop?: boolean
  publicUrl?: string
  onInvite?: () => Promise<string>
  lan?: string
}
export function application(db: Library, options: Options = {}) {
  const app = express()
  app.disable('x-powered-by')
  const router = express.Router()
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Robots-Tag': 'noindex, nofollow',
    })
    next()
  })
  app.use('/api', router)
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store, max-age=0')
    const origin = req.get('origin')
    if (origin)
      check(
        origin === 'http://' + req.get('host') ||
          origin === 'https://' + req.get('host') ||
          origin === options.publicUrl,
        'Недопустимый адрес сайта.',
      )
    if (req.method !== 'GET') check(req.get('x-rodnya') === '1', 'Перезагрузи страницу.')
    next()
  })
  router.use(express.json({ limit: '16mb' }))
  const keyOf = (req: Request) =>
    /(?:^|; *)rodnya_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '')?.[1] || ''
  function identity(req: Request) {
    const who = db.identity(keyOf(req))
    check(who, 'Сеанс истёк. Открой сайт снова.', 401)
    if (who.user === 'desktop')
      check(isDesktop(req) && options.desktop, 'Сеанс владельца доступен только на этом Mac.')
    return who
  }
  router.post('/start', (req, res) => {
    const { invite, id } = z
      .object({ invite: z.string().max(128).optional(), id: z.string().max(128).optional() })
      .parse(req.body)
    const local = !!options.desktop && isDesktop(req)
    let who = db.identity(keyOf(req))
    if (who?.user === 'desktop' && !local) who = undefined
    if (options.desktop && !local && !who && !invite)
      throw new Issue(403, 'Для первого входа с другого устройства попроси владельца прислать приглашение.')
    if (!who) {
      const created = db.login('', local && !invite)
      res.cookie('rodnya_session', created.key, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.secure || !!options.publicUrl?.startsWith('https://'),
        path: '/',
        maxAge: 365 * 86400000,
      })
      who = created
    }
    const incoming = invite ? db.join(who.user, invite) : ''
    let trees = db.list(who.user)
    if (!trees.length) {
      db.create(who.user)
      trees = db.list(who.user)
    }
    const current = db.read(who.user, incoming || trees.find((t) => t.id === id)?.id || trees[0].id)
    res.json({ trees, current, name: who.name, local, sharedBase: options.publicUrl || options.lan || '' })
  })
  router.patch('/name', (req, res) => {
    identity(req)
    const name = z.string().trim().max(60).parse(req.body.name)

    db.rename(keyOf(req), name)
    res.json({ name })
  })
  router.post('/trees', (req, res) => {
    const who = identity(req)
    const tree = req.body.tree
      ? parseTree(req.body.tree)
      : emptyTree(z.string().trim().min(1).max(120).parse(req.body.title))
    const current = db.create(who.user, tree)
    res.json({ current, trees: db.list(who.user) })
  })
  router.post('/import', express.raw({ type: () => true, limit: '128mb' }), async (req, res) => {
    const who = identity(req)
    check(Buffer.isBuffer(req.body) && req.body.length, 'Выбери GEDCOM или архив с деревом.', 400)
    const title = z
      .string()
      .trim()
      .max(120)
      .parse(req.query.title || '')
    const { tree, missing } = await importFile(req.body, db.pictures, title || '')
    const current = db.create(who.user, tree, true)
    res.json({ current, trees: db.list(who.user), missing })
  })
  router.post('/trees/:id/download', async (req, res) => {
    const user = identity(req).user
    const { tree } = db.read(user, req.params.id)!
    const requested = printSchema
      .extend({
        editable: z.boolean().default(false),
        format: z.enum(['pdf', 'png', 'svg', 'html', 'ged', 'zip']),
      })
      .parse(req.body)
    const { options, format, all, focus } = requested
    if (!options.photos) for (const person of tree.people) person.photos = []
    const content =
      format === 'zip'
        ? archive(tree, db.pictures)
        : format === 'ged'
          ? writeGed(tree)
          : format === 'html'
            ? portablePage(tree, db.pictures, focus, all, requested.editable)
            : await render(tree, { format, options, all, focus }, db.pictures)
    res.set({
      'Content-Type': {
        zip: 'application/zip',
        ged: 'text/plain; charset=utf-8',
        html: 'text/html; charset=utf-8',
        pdf: 'application/pdf',
        png: 'image/png',
        svg: 'image/svg+xml',
      }[format],
      'Content-Disposition': 'attachment; filename="rodnya.' + format + '"',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    })
    res.send(content)
  })
  router.get('/trees/:id', (req, res) => {
    const user = identity(req).user
    const doc = db.read(
      user,
      req.params.id,
      req.query.after ? Number(req.query.after) : undefined,
      String(req.query.scope || ''),
    )
    if (doc) res.json(doc)
    else res.status(204).end()
  })
  router.put('/trees/:id', (req, res) => {
    const who = identity(req)
    db.edit(who.user, req.params.id)
    const version = z.number().int().min(1).parse(req.body.version)
    const tree = parseTree(req.body.tree)
    const label = z.string().trim().min(1).max(1500).parse(req.body.label)
    res.json(db.save(who, req.params.id, version, tree, label))
  })
  router.post('/trees/:id/photo', express.raw({ type: () => true, limit: '25mb' }), async (req, res) => {
    const who = identity(req)
    check(Buffer.isBuffer(req.body), 'Выбери файл с фотографией.', 400)
    res.json({ id: await db.upload(who.user, req.params.id, req.body) })
  })
  router.get('/photo/:key/:size', (req, res, next) => {
    const user = identity(req).user
    db.canReadPhoto(user, req.params.key)
    const name = db.pictures.path(req.params.key, req.params.size as Size)
    res
      .type('image/jpeg')
      .sendFile(basename(name), { root: db.pictures.folder, cacheControl: false }, (err) => {
        if (err) next(new Issue(404, 'Фотография недоступна.'))
      })
  })
  router.get('/trees/:id/links', (req, res) => {
    res.json(db.invitations(identity(req).user, req.params.id))
  })
  router.post('/trees/:id/links', async (req, res) => {
    const user = identity(req).user
    db.owner(user, req.params.id)
    const base = options.publicUrl || (await options.onInvite?.()) || ''
    const link = db.invite(user, req.params.id, req.body)
    res.json({ ...link, base })
  })
  router.delete('/trees/:id/links/:key', (req, res) => {
    db.revoke(identity(req).user, req.params.id, req.params.key)
    res.json({ ok: true })
  })
  router.get('/trees/:id/history', (req, res) => {
    res.json(db.history(identity(req).user, req.params.id))
  })
  router.post('/trees/:id/restore', (req, res) => {
    const body = z.object({ version: z.number().int(), past: z.number().int() }).parse(req.body)
    res.json(db.restore(identity(req), req.params.id, body.version, body.past))
  })
  router.use((_req, res) => {
    res.status(404).json({ error: 'Раздел не найден.' })
  })
  router.use((e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (e instanceof Issue) {
      res.status(e.status).json({ error: e.message })
      return
    }
    if (e instanceof z.ZodError) {
      res.status(400).json({ error: 'Проверь данные в полях. ' + e.issues[0]?.path.join('.') })
      return
    }
    if ((e as { status: number })?.status === 413) {
      res.status(413).json({ error: 'Слишком большой файл.' })
      return
    }
    if (e instanceof Error && /^(Связь|У человека|В дереве|Проверь|Такая|Этот человек)/.test(e.message)) {
      res.status(400).json({ error: e.message })
      return
    }
    console.error(e instanceof Error ? e.message : 'Ошибка сервера')
    res.status(500).json({ error: 'Не удалось сохранить данные. Повтори попытку.' })
  })
  return app
}
