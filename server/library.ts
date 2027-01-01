import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  emptyTree,
  type Tree,
  type Snapshot,
  type TreeInfo,
  type Role,
  type Invite,
  type Change,
} from '../src/data/model'
import { check, Issue, parseTree } from './schema'
import { Pictures, token } from './pictures'
import { z } from 'zod'
export const digest = (secret: string) => createHash('sha256').update(secret).digest('hex')
const stamp = () => new Date().toISOString()
const photoIds = (tree: Tree) => new Set(tree.people.flatMap((p) => p.photos.map((photo) => photo.id)))
type Access = { id: string; role: Role; withPhotos: boolean }
type Stored = { id: string; owner: string; title: string; version: number; count: number; doc: string }
type Member = { user: string; name: string }
export class Library {
  db: DatabaseSync
  pictures: Pictures
  constructor(readonly folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(folder, 'rodnya.sqlite'))
    this.pictures = new Pictures(join(folder, 'photos'))
    this.db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS trees (id TEXT PRIMARY KEY,owner TEXT NOT NULL,version INTEGER NOT NULL, title TEXT NOT NULL,count INTEGER NOT NULL,doc TEXT NOT NULL,changed TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, tree TEXT NOT NULL REFERENCES trees(id), label TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL, photos INTEGER NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS guests (user TEXT NOT NULL,invite TEXT NOT NULL REFERENCES invites(id) ON DELETE CASCADE, PRIMARY KEY(user,invite));
    CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, user TEXT NOT NULL, tree TEXT NOT NULL,at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS photos (id TEXT NOT NULL, tree TEXT NOT NULL REFERENCES trees(id), PRIMARY KEY(id,tree));
    CREATE TABLE IF NOT EXISTS history (tree TEXT NOT NULL REFERENCES trees(id), version INTEGER NOT NULL, date TEXT NOT NULL, author TEXT NOT NULL,text TEXT NOT NULL,doc TEXT NOT NULL,PRIMARY KEY(tree,version));
    CREATE INDEX IF NOT EXISTS treephotos ON photos(tree);
    CREATE INDEX IF NOT EXISTS peopleaccess ON guests(user);
    `)
  }
  transaction<T>(work: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  async seed(file?: string) {
    if (!file || !existsSync(file) || this.db.prepare('select 1 from trees where owner=?').get('desktop'))
      return
    const input = JSON.parse(readFileSync(file, 'utf-8')) as { tree: Tree; media: Record<string, string> }
    const tree = parseTree(input.tree)
    const images = Object.entries(input.media)
    for (let i = 0; i < images.length; i += 3) {
      await Promise.all(
        images.slice(i, i + 3).map(([id, path]) => this.pictures.store(readFileSync(path), id)),
      )
    }
    this.create('desktop', tree, true)
  }
  login(key: string, local: boolean): { key: string; user: string; name: string } {
    const user = local ? 'desktop' : token()
    const secret = key || token()
    this.db.prepare('INSERT INTO sessions(key,user,seen) VALUES(?,?,?)').run(digest(secret), user, Date.now())
    return { key: secret, user, name: '' }
  }
  rename(key: string, name: string) {
    this.db.prepare('UPDATE sessions SET name=? WHERE key=?').run(name, digest(key))
  }
  identity(key: string): Member | undefined {
    if (!key) return
    const member = this.db.prepare('SELECT user,name,seen FROM sessions WHERE key=?').get(digest(key)) as
      { user: string; name: string; seen: number } | undefined
    if (!member || Date.now() - member.seen > 365 * 86400000) return
    if (Date.now() - member.seen > 86400000)
      this.db.prepare('UPDATE sessions SET seen=? WHERE key=?').run(Date.now(), digest(key))
    return { user: member.user, name: member.name }
  }
  list(user: string): TreeInfo[] {
    return this.db
      .prepare(
        `SELECT t.id,t.title,t.count,
      CASE WHEN t.owner=? THEN 'owner' WHEN max(i.role='edit') THEN 'edit' ELSE 'view' END role
      FROM trees t LEFT JOIN invites i ON i.tree=t.id LEFT JOIN guests g ON g.invite=i.id AND g.user=?
      WHERE t.owner=? OR g.user IS NOT NULL GROUP BY t.id ORDER BY t.changed DESC,t.id`,
      )
      .all(user, user, user) as TreeInfo[]
  }
  access(user: string, id: string): Access {
    if (this.db.prepare('SELECT 1 FROM trees WHERE id=? AND owner=?').get(id, user))
      return { id, role: 'owner', withPhotos: true }
    const access = this.db
      .prepare(
        'SELECT i.role,i.photos FROM invites i JOIN guests g ON g.invite=i.id WHERE g.user=? AND i.tree=? ORDER BY (i.role=?) DESC,i.photos DESC LIMIT 1',
      )
      .get(user, id, 'edit')
    check(access, 'Доступ к дереву закрыт. Попроси владельца прислать новую ссылку.')
    return { id, role: access.role as Role, withPhotos: !!access.photos }
  }
  owner(user: string, id: string) {
    check(this.access(user, id).role === 'owner', 'Только владелец может управлять доступом.')
  }
  edit(user: string, id: string) {
    check(this.access(user, id).role !== 'view', 'По этой ссылке можно только смотреть.')
  }
  read(user: string, id: string, after?: number, scope?: string): Snapshot | undefined {
    const access = this.access(user, id)
    if (
      after !== undefined &&
      (!scope || scope === access.role + Number(access.withPhotos)) &&
      this.db.prepare('SELECT 1 FROM trees WHERE id=? AND version=?').get(id, after)
    )
      return
    const saved = this.db.prepare('SELECT version,doc FROM trees WHERE id=?').get(id) as Pick<
      Stored,
      'version' | 'doc'
    >
    const tree = JSON.parse(saved.doc) as Tree
    if (!access.withPhotos) for (const p of tree.people) p.photos = []
    return { ...access, version: saved.version, tree }
  }
  private indexPhotos(id: string, tree: Tree) {
    this.db.prepare('DELETE FROM photos WHERE tree=?').run(id)
    const insert = this.db.prepare('INSERT INTO photos(id,tree) VALUES(?,?)')
    const clear = this.db.prepare('DELETE FROM uploads WHERE id=?')
    for (const pic of photoIds(tree)) {
      insert.run(pic, id)
      clear.run(pic)
    }
  }
  private record(id: string, version: number, author: string, text: string, doc: string) {
    this.db.prepare('INSERT INTO history VALUES(?,?,?,?,?,?)').run(id, version, stamp(), author, text, doc)
    this.db.prepare('DELETE FROM history WHERE tree=? AND version<? AND version>1').run(id, version - 99)
  }
  create(user: string, tree: Tree = emptyTree(), trusted = false) {
    const id = token(),
      doc = JSON.stringify(tree)
    if (!trusted) for (const pic of photoIds(tree)) this.canReadPhoto(user, pic)
    check(doc.length < 14e6, 'Дерево слишком большое.', 413)
    this.transaction(() => {
      this.db
        .prepare('INSERT INTO trees VALUES(?,?,1,?,?,?,?)')
        .run(id, user, tree.title, tree.people.length, doc, stamp())
      this.indexPhotos(id, tree)
      this.record(id, 1, 'Владелец', tree.people.length ? 'Древо добавлено' : 'Создано новое древо', doc)
    })
    return this.read(user, id)!
  }
  save(member: Member, id: string, version: number, tree: Tree, summary: string, restored = false) {
    this.edit(member.user, id)
    const doc = JSON.stringify(tree)
    check(doc.length < 14e6, 'Дерево слишком большое.', 413)
    this.transaction(() => {
      const now = this.db.prepare('SELECT version,owner FROM trees WHERE id=?').get(id) as Stored
      check(now.version === version, 'Кто-то уже изменил дерево. Сверь изменения.', 409)
      if (!restored) {
        for (const pic of photoIds(tree)) {
          check(
            this.db.prepare('SELECT 1 FROM photos WHERE tree=? AND id=?').get(id, pic) ||
              this.db
                .prepare('SELECT 1 FROM uploads WHERE tree=? AND user=? AND id=?')
                .get(id, member.user, pic),
            'Не удалось прикрепить снимок. Выбери его снова.',
            400,
          )
        }
      }
      this.db
        .prepare('UPDATE trees SET version=?,title=?,count=?,doc=?,changed=? WHERE id=?')
        .run(version + 1, tree.title, tree.people.length, doc, stamp(), id)
      this.indexPhotos(id, tree)
      this.record(
        id,
        version + 1,
        member.name || (now.owner === member.user ? 'Владелец' : 'Редактор'),
        summary,
        doc,
      )
    })
    return this.read(member.user, id)!
  }
  history(user: string, id: string): Change[] {
    this.owner(user, id)
    return this.db
      .prepare('SELECT version,author,date,text FROM history WHERE tree=? ORDER BY version DESC')
      .all(id) as Change[]
  }
  restore(member: Member, id: string, version: number, past: number) {
    this.owner(member.user, id)
    const entry = this.db.prepare('SELECT doc FROM history WHERE tree=? AND version=?').get(id, past)
    check(entry, 'Эта версия уже недоступна.', 404)
    return this.save(
      member,
      id,
      version,
      parseTree(JSON.parse(String(entry.doc))),
      'Восстановлена версия ' + past,
      true,
    )
  }
  async upload(user: string, id: string, bytes: Buffer) {
    this.edit(user, id)
    const pic = await this.pictures.store(bytes)
    this.db.prepare('INSERT INTO uploads VALUES(?,?,?,?)').run(pic, user, id, stamp())
    return pic
  }
  canReadPhoto(user: string, pic: string) {
    const queued = this.db.prepare('SELECT tree FROM uploads WHERE user=? AND id=?').get(user, pic)
    if (queued) {
      this.edit(user, String(queued.tree))
      return
    }
    const candidates = this.db.prepare('SELECT tree FROM photos WHERE id=?').all(pic)
    for (const row of candidates) {
      try {
        if (this.access(user, String(row.tree)).withPhotos) return
      } catch (e) {
        if (!(e instanceof Issue)) throw e
      }
    }
    throw new Issue(404, 'Фотография недоступна.')
  }
  invite(user: string, id: string, data: unknown) {
    this.owner(user, id)
    const input = z
      .object({ role: z.enum(['view', 'edit']), withPhotos: z.boolean(), label: z.string().trim().max(80) })
      .parse(data)
    const key = token()
    const mark = token()
    this.db
      .prepare('INSERT INTO invites VALUES(?,?,?,?,?,?,?)')
      .run(
        mark,
        id,
        input.label,
        digest(key),
        input.role,
        Number(input.withPhotos || input.role === 'edit'),
        stamp(),
      )
    return { key, id: mark }
  }
  join(user: string, key: string) {
    const row = this.db.prepare('SELECT id,tree FROM invites WHERE hash=?').get(digest(key))
    check(row, 'Ссылка больше не действует. Попроси новую у владельца.', 410)
    if (!this.db.prepare('SELECT 1 FROM trees WHERE id=? AND owner=?').get(row.tree, user)) {
      // Opening a replacement invitation switches this guest to its rights, including a photo opt-out.
      this.transaction(() => {
        this.db
          .prepare(
            'DELETE FROM guests WHERE user=? AND invite IN (SELECT id FROM invites WHERE tree=? AND id<>?)',
          )
          .run(user, row.tree, row.id)
        this.db.prepare('INSERT OR IGNORE INTO guests VALUES(?,?)').run(user, row.id)
      })
    }
    return String(row.tree)
  }
  invitations(user: string, id: string): Invite[] {
    this.owner(user, id)
    const rows = this.db
      .prepare(
        `SELECT i.id,role,label,photos,created,count(g.user) guests FROM invites i
      LEFT JOIN guests g ON g.invite=i.id WHERE i.tree=? GROUP BY i.id ORDER BY created DESC`,
      )
      .all(id)
    return rows.map(({ photos, ...r }) => ({ ...r, withPhotos: !!photos })) as Invite[]
  }
  revoke(user: string, id: string, link: string) {
    this.owner(user, id)
    this.db.prepare('DELETE FROM invites WHERE tree=? AND id=?').run(id, link)
  }
}
