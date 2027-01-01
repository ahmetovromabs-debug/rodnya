import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import sharp from 'sharp'
import { Library } from '../server/library'
import { application } from '../server/app'
import { unzipSync } from 'fflate'
import { attach, blankPerson, emptyTree, defaults, type Session, type Snapshot } from '../src/data/model'

test('Приглашения изолируют дерево, защищают снимки и отзываются для уже подключённых', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rodnya-auth-'))
  let db = new Library(dir)
  const server = application(db).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert(addr && typeof addr !== 'string')
  const root = 'http://127.0.0.1:' + addr.port + '/api'
  t.after(() => {
    server.close()
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function browser() {
    let cookie = ''
    return async function visit<T = any>(
      path: string,
      method = 'GET',
      body?: unknown,
      status = 200,
    ): Promise<T> {
      const r = await fetch(root + path, {
        method,
        headers: {
          cookie,
          'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
          'x-rodnya': '1',
        },
        body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
      })
      if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie')!.split(';')[0]
      if (r.status !== status) throw Error([method, path, status, r.status, await r.text()].join(' '))
      if (
        r.headers.get('content-type')?.includes('image/jpeg') ||
        r.headers.get('content-disposition')?.includes('attachment')
      )
        return Buffer.from(await r.arrayBuffer()) as T
      return (r.status === 204 ? null : await r.json()) as T
    }
  }
  const owner = browser(),
    editor = browser(),
    viewer = browser(),
    hidden = browser(),
    stranger = browser()
  const origin = (await owner<Session>('/start', 'POST', {})).current
  const path = '/trees/' + origin.id
  const img = await sharp({ create: { width: 88, height: 100, channels: 3, background: '#abcdff' } })
    .png()
    .toBuffer()
  const pic = await owner(path + '/photo', 'POST', img)
  const person = { ...blankPerson(), first: 'А', photos: [{ id: pic.id, caption: '' }] }
  const tree = attach(emptyTree('A'), '', person)
  const v2 = await owner<Snapshot>(path, 'PUT', { version: 1, tree, label: 'A' })
  assert.equal(v2.version, 2)
  await stranger(path, 'GET', undefined, 401)
  const strSnap = (await stranger('/start', 'POST', {})).current
  assert.notEqual(strSnap.id, origin.id)
  await stranger(path, 'GET', undefined, 403)
  await stranger('/trees', 'POST', { tree }, 404)
  const share = async (client: typeof owner, role: string, withPhotos: boolean) => {
    const link = await owner(path + '/links', 'POST', { role, withPhotos, label: role })
    const session = await client<Session>('/start', 'POST', { invite: link.key })
    assert.equal(session.current.role, role)
    assert.equal(session.current.tree.people[0].photos.length, withPhotos ? 1 : 0)
    return link
  }
  const e = await share(editor, 'edit', true)
  const view = await share(viewer, 'view', true)
  await share(hidden, 'view', false)
  const photo = '/photo/' + pic.id + '/thumb'
  await hidden(photo, 'GET', undefined, 404)
  const download = { format: 'zip', options: defaults, all: true, focus: person.id }
  const files = unzipSync(await hidden<Buffer>(path + '/download', 'POST', download))
  assert.deepEqual(Object.keys(files).sort(), ['family.ged', 'tree.json'])
  assert(!Buffer.from(files['tree.json']).toString().includes(pic.id))
  const svg = await hidden<Buffer>(path + '/download', 'POST', { ...download, format: 'svg' })
  assert(!svg.toString().includes('data:image/jpeg'))
  await stranger(path + '/download', 'POST', download, 403)
  await viewer(path + '?after=2&scope=view1', 'GET', undefined, 204)
  assert((await viewer(path + '?after=2&scope=edit1')).role === 'view')
  await stranger(photo, 'GET', undefined, 404)
  assert((await viewer<Buffer>(photo)).length > 50)
  await viewer(path + '/photo', 'POST', img, 403)
  await viewer(path, 'PUT', { version: 2, tree, label: 'B' }, 403)
  await viewer(path + '/links', 'POST', { role: 'edit', withPhotos: true, label: 'X' }, 403)
  await editor(path + '/history', 'GET', undefined, 403)
  await editor(path + '/links', 'DELETE', undefined, 404)
  const next = attach(tree, person.id, { ...blankPerson(), first: 'B' }, 'daughter')
  await editor(path, 'PUT', { version: 2, tree: next, label: 'B' })
  assert.equal((await owner(path)).tree.people.length, 2)
  assert.equal((await viewer(path)).tree.people.length, 2)
  await owner(path, 'PUT', { version: 2, tree, label: 'C' }, 409)
  await owner(path + '/links/' + e.id, 'DELETE')
  await editor(path, 'GET', undefined, 403)
  await editor(path, 'PUT', { version: 3, tree, label: 'X' }, 403)
  await editor(photo, 'GET', undefined, 404)
  await browser()('/start', 'POST', { invite: e.key }, 410)
  await owner(path + '/links/' + view.id, 'DELETE')
  await viewer(path, 'GET', undefined, 403)
  await viewer(photo, 'GET', undefined, 404)
  assert.equal((await owner(path + '/restore', 'POST', { version: 3, past: 2 })).tree.people.length, 1)
  assert.equal((await owner(path + '/history')).length, 4)
  assert.equal((await owner(path)).tree.people[0].photos[0].id, pic.id)
  const second = await owner('/trees', 'POST', { title: 'B' })
  assert.equal(second.trees.length, 2)
  assert.equal(second.current.tree.people.length, 0)
  assert.equal((await owner(path)).tree.people.length, 1)
  db.db.close()
  db = new Library(dir)
  assert.equal(db.db.prepare('select count(*) n from trees').get()!.n, 3)
  assert.equal(db.db.prepare('select version from trees where id=?').get(origin.id)!.version, 4)
})
