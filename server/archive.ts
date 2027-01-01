import { unzipSync, zipSync, strToU8, type Zippable } from 'fflate'
import type { Tree } from '../src/data/model'
import { check, Issue, parseTree } from './schema'
import type { Pictures } from './pictures'
import { readGed, writeGed } from './gedcom'

const limit = 128 * 1024 * 1024
export function archive(tree: Tree, pictures: Pictures) {
  const files: Zippable = Object.create(null)
  const json = JSON.stringify(tree, null, 2)
  files['tree.json'] = strToU8(json)
  files['family.ged'] = writeGed(tree, true)
  let size = Buffer.byteLength(json)
  for (const p of tree.people)
    for (const photo of p.photos) {
      const path = 'photos/' + photo.id + '.jpg'
      if (!files[path]) {
        const content = pictures.read(photo.id, 'original')
        size += content.length
        check(
          size < limit - 1024 * 1024,
          'Архив с фотографиями больше 127 МБ. Скачай копию без снимков.',
          413,
        )
        files[path] = [content, { level: 0 }]
      }
    }
  return Buffer.from(zipSync(files, { level: 5 }))
}
export function unpack(bytes: Buffer): Record<string, Uint8Array> {
  let total = 0,
    n = 0
  try {
    check(bytes.length < limit, 'Архив больше 128 МБ.', 413)
    return unzipSync(bytes, {
      filter(file) {
        if (!/\.(?:json|ged|gedcom|jpg|jpeg|png|tiff?|webp|avif|gif|heic)$/i.test(file.name)) return false
        if (
          file.name.startsWith('__MACOSX/') ||
          file.name
            .split('/')
            .some((s) => ['.', '..', '__proto__', 'prototype', 'constructor', ''].includes(s))
        )
          return false
        total += file.originalSize
        check(
          ++n <= 10002 && total < limit && file.originalSize <= 25 * 1024 * 1024,
          'В распакованном архиве больше 128 МБ или слишком большой файл.',
          413,
        )
        return true
      },
    })
  } catch (e) {
    if (e instanceof Issue) throw e
    throw new Issue(400, 'Не получилось прочитать архив. Нужен ZIP без пароля.')
  }
}
export async function importFile(buffer: Buffer, pictures: Pictures, title: string) {
  if (/^\s*<!doctype html>/i.test(buffer.toString('utf8', 0, 80))) {
    // Extract the inert JSON block. No script, remote link or local path is executed.
    const html = buffer.toString('utf8')
    const tag = '<script type="application/json" id="rodnya-copy">'
    const start = html.indexOf(tag)
    const end = html.indexOf('</script>', start + tag.length)
    check(start >= 0 && end > start, 'Нужен HTML, сохранённый из «Родни».', 400)
    let doc
    try {
      doc = JSON.parse(html.substring(start + tag.length, end))
    } catch {
      throw new Issue(400, 'Не удалось прочитать данные в HTML.')
    }
    const tree = parseTree(doc?.tree)
    if (title) tree.title = title
    const mapped = new Map<string, string>()
    for (const person of tree.people)
      for (const photo of person.photos) {
        if (!mapped.has(photo.id)) {
          const uri = doc?.photos?.[photo.id]
          check(
            typeof uri === 'string' && uri.startsWith('data:image/jpeg;base64,') && uri.length < 35e6,
            'В файле повреждена фотография.',
            400,
          )
          const bytes = Buffer.from(uri.slice('data:image/jpeg;base64,'.length), 'base64')
          mapped.set(photo.id, await pictures.store(bytes))
        }
        photo.id = mapped.get(photo.id)!
      }
    return { tree, missing: 0 }
  }
  const zip = buffer[0] === 0x50 && buffer[1] === 0x4b
  const files = zip ? unpack(buffer) : {}
  const paths = Object.keys(files)
  const main =
    paths.find((p) => /(?:^|\/)tree\.json$/i.test(p)) || paths.find((p) => /\.ged(?:com)?$/i.test(p))
  if (zip) check(main, 'В архиве нужен файл tree.json или GEDCOM.', 400)
  const bytes = main ? Buffer.from(files[main]) : buffer
  check(bytes.length < 16 * 1024 * 1024, 'Файл с записями больше 16 МБ.', 413)
  const asJson = /^\s*\{/.test(bytes.toString('utf8', 0, 32))
  let tree: Tree
  if (asJson) {
    let raw: unknown
    try {
      raw = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw new Issue(400, 'Не получилось разобрать JSON. Проверь файл копии.')
    }
    tree = parseTree(raw)
  } else tree = readGed(bytes, title)
  if (title) tree.title = title
  const relative = main?.slice(0, main.lastIndexOf('/') + 1) || ''
  const mapped = new Map<string, string>()
  const byName = new Map<string, string[]>()
  for (const path of paths) {
    const name = path.split('/').at(-1)!.toLowerCase()
    byName.set(name, [...(byName.get(name) || []), path])
  }
  let missing = 0
  for (const person of tree.people) {
    const photos = []
    for (const pic of person.photos) {
      const path = asJson ? 'photos/' + pic.id + '.jpg' : pic.id
      const matches = byName.get(path.split('/').at(-1)!.toLowerCase()) || []
      const candidate = [relative + path, path, matches.length === 1 ? matches[0] : ''].find((k) =>
        Object.hasOwn(files, k),
      )
      if (!candidate) {
        missing++
        continue
      }
      if (!mapped.has(candidate)) mapped.set(candidate, await pictures.store(Buffer.from(files[candidate])))
      photos.push({ ...pic, id: mapped.get(candidate)! })
    }
    person.photos = photos
  }
  check(!asJson || !missing, 'В копии не хватает фотографий. Выбери целый ZIP с папкой photos.', 400)
  return { tree: parseTree(tree), missing }
}
