import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8, unzipSync } from 'fflate'
import sharp from 'sharp'
import { Pictures } from '../server/pictures'
import { archive, importFile } from '../server/archive'
import { readGed, writeGed } from '../server/gedcom'
import { render, vectorSheet } from '../server/render'
import { attach, blankPerson, emptyTree, graph, defaults } from '../src/data/model'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
function family() {
  const p = {
    ...blankPerson('male'),
    first: 'А',
    last: 'Б',
    middle: 'В',
    maiden: 'Г',
    born: '02.05.1903',
    deceased: true,
    died: '1985',
    birthplace: 'Д',
    bio: 'Строка 1\nДлинная запись @ ' + 'Х'.repeat(310) + '\n1 NAME Содержимое',
    tags: ['1', '2'],
    events: [{ id: 'a', title: 'Работа', date: '1945', place: 'Е', note: '1\n2' }],
    sources: [{ id: 'b', title: 'Источник', url: 'https://example.org/', note: '1' }],
  }
  const m = { ...blankPerson('female'), first: 'Ж' }
  let t = attach(emptyTree('Тестовое древо'), '', p)
  t = attach(t, p.id, m, 'partner')
  t = attach(t, p.id, { ...blankPerson('male'), first: 'К' }, 'son', m.id)
  t = attach(t, p.id, { ...blankPerson(), first: 'Л' }, 'sister')
  return t
}
test('Данные семей, русские имена, годы и многострочные заметки проходят туда и обратно через GEDCOM', () => {
  const tree = family(),
    raw = writeGed(tree)
  const copy = readGed(raw)
  assert.equal(copy.title, tree.title)
  assert.equal(copy.people.length, 4)
  assert.equal(copy.links.length, 4)
  assert.equal(graph(copy).parents(copy.people[2].id).length, 2)
  assert.equal(graph(copy).siblings(copy.home)[0].first, 'Л')
  const person = copy.people[0],
    source = tree.people[0]
  assert.equal(person.maiden, source.maiden)
  assert.equal(person.bio, source.bio)
  assert.equal(person.middle, source.middle)
  assert.equal(person.born, source.born)
  assert.equal(person.died, source.died)
  assert.equal(person.events[0].note, source.events[0].note)
  assert.equal(person.sources[0].url, source.sources[0].url)
  assert.deepEqual(person.tags, source.tags)
  assert.throws(() => readGed(Buffer.from('не GEDCOM')), /нет записей/)
})
test('Импорт чужого GEDCOM поддерживает общие источники и не запрашивает внешние файлы', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rodnya-import-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const content =
    '0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME А /Б/\n1 SOUR @S1@\n2 PAGE 10\n1 BIRT\n2 DATE 12 MAR 1987\n2 PLAC Д\n1 OBJE\n2 FILE https://example.invalid/a.jpg\n0 @S1@ SOUR\n1 TITL Источник\n0 TRLR'
  const { tree, missing } = await importFile(Buffer.from(content), new Pictures(dir), '')
  assert.equal(missing, 1)
  assert.equal(tree.people[0].born, '12.03.1987')
  assert.equal(tree.people[0].photos.length, 0)
  assert.equal(tree.people[0].sources[0].title, 'Источник')
  assert.equal(tree.people[0].sources[0].note, '10')
})
test('Архив содержит только свои фотографии. При восстановлении создаётся независимый набор снимков', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rodnya-archive-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const pics = new Pictures(dir)
  const photo = await pics.store(
    await sharp({ create: { width: 300, height: 500, channels: 3, background: '#7f6d5f' } })
      .png()
      .toBuffer(),
  )
  const tree = family()
  tree.people[0].photos.push({ id: photo, caption: 'Фото № 1' })
  const out = archive(tree, pics)
  assert.equal(Object.keys(unzipSync(out)).length, 3)
  const copy = await importFile(out, pics, '')
  const image = copy.tree.people[0].photos[0]
  assert.notEqual(image.id, photo)
  assert.equal(image.caption, 'Фото № 1')
  assert.equal((await sharp(pics.read(image.id, 'original')).metadata()).width, 300)
  assert.deepEqual({ ...copy.tree.people[0], photos: [] }, { ...tree.people[0], photos: [] })
  const only = Buffer.from(zipSync({ 'tree.json': strToU8(JSON.stringify(tree)) }))
  await assert.rejects(importFile(only, pics, ''), /не хватает/)
  await assert.rejects(importFile(Buffer.from('PKbroken'), pics, ''), /архив/i)
  await assert.rejects(importFile(Buffer.from('<!doctype html><script>1</script>'), pics, ''), /HTML/)
})
test('Общий PDF всегда на одном листе, SVG и PNG печатают те же записи', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rodnya-sheet-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const pics = new Pictures(dir)
  const tree = family()
  tree.people.push({ ...blankPerson(), first: 'Ещё' })
  tree.title = 'Архив <&>'
  const cfg = {
    format: 'pdf' as const,
    all: true,
    focus: tree.home,
    options: { ...defaults, fullNames: true },
  }
  const svg = vectorSheet(tree, cfg, pics)
  assert(svg.svg.includes('Архив &lt;&amp;&gt;'))
  const file = await render(tree, cfg, pics)
  const load = getDocument({ data: new Uint8Array(file) })
  const pdf = await load.promise
  assert.equal(pdf.numPages, 1)
  const page = await pdf.getPage(1)
  const body = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ')
  assert.match(body, /5 человек/)
  assert.match(body, /Ещё/)
  assert.match(body, /1903/)
  await load.destroy()
  const image = await render(tree, { ...cfg, format: 'png' }, pics)
  assert.equal((await sharp(image).metadata()).format, 'png')
})
test('Скрытые имена отсутствуют в полях после повторного импорта', () => {
  const tree = family()
  const son = tree.people[2]
  son.first = ''
  son.nameUnavailable = true
  const copy = readGed(writeGed(tree))
  assert.equal(copy.people[2].first, '')
  assert.equal(copy.people[2].nameUnavailable, true)
  assert.equal(graph(copy).parents(copy.people[2].id).length, 2)
})
