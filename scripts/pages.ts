import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import sharp from 'sharp'
import { unpack } from '../server/archive'
import { parseTree, check } from '../server/schema'
import { Pictures } from '../server/pictures'
import { portablePage } from '../server/portable'
import { writeGed } from '../server/gedcom'
import { render } from '../server/render'
import { defaults } from '../src/data/model'
import type { Portable } from '../src/data/portable'

// The public build reads only the archive committed in family/. Never open the
// desktop database, join invitations, or include the owner's working directory.
const input = readFileSync(resolve('family/rodnya.zip'))
const files = unpack(input)
check(files['tree.json'], 'Нужен архив ZIP, сохранённый из «Родни».', 400)
const tree = parseTree(JSON.parse(Buffer.from(files['tree.json']).toString('utf8')))
check(tree.people.length, 'В архиве нет людей.', 400)
const work = mkdtempSync(join(tmpdir(), 'rodnya-public-'))
const out = resolve('site-dist')
const pictureIds = new Set(tree.people.flatMap((p) => p.photos.map((photo) => photo.id)))
const photos: Record<string, string> = Object.create(null)
const thumbnails: Record<string, string> = Object.create(null)
const pictures = new Pictures(work)

try {
  // Use the provided original JPEG without a second lossy conversion.
  for (const id of pictureIds) {
    const source = files['photos/' + id + '.jpg']
    check(source, 'В архиве не хватает снимка.', 400)
    const photo = sharp(source, { limitInputPixels: 80e6 })
    check((await photo.metadata()).format === 'jpeg', 'Нужен снимок в формате JPEG.', 400)
    writeFileSync(pictures.path(id, 'original'), source)
    await photo
      .clone()
      .resize(376, 376, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 87, mozjpeg: true })
      .toFile(pictures.path(id, 'thumb'))
    await photo
      .clone()
      .resize(2000, 2000, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 89 })
      .toFile(pictures.path(id, 'screen'))
    photos[id] = './photos/' + id + '.jpg'
    thumbnails[id] = './thumbs/' + id + '.jpg'
  }
  await build({
    base: './',
    build: {
      outDir: out,
      emptyOutDir: true,
      reportCompressedSize: false,
      license: { fileName: 'bundled-licenses.txt' },
    },
  })
  const save = (path: string, content: string | Uint8Array) => writeFileSync(join(out, path), content)
  for (const name of ['photos', 'thumbs']) mkdirSync(join(out, name), { recursive: true })
  for (const id of pictureIds) {
    copyFileSync(pictures.path(id, 'original'), join(out, photos[id]))
    copyFileSync(pictures.path(id, 'thumb'), join(out, thumbnails[id]))
  }
  const doc: Portable = {
    tree,
    photos,
    thumbnails,
    focus: tree.home,
    all: false,
    editable: false,
    published: true,
  }
  const embedded = JSON.stringify(doc)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
  const template = readFileSync(join(out, 'index.html'), 'utf8')
  const mount = '<div id="root"></div>'
  check(template.includes(mount), 'В сборке не найдено место для дерева.', 500)
  const title = tree.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const csp =
    "default-src 'self'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; form-action 'none'"
  save(
    'index.html',
    template
      .replace('<head>', () => `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${title} · Родня</title>`)
      .replace(mount, () => mount + `<script type="application/json" id="rodnya-copy">${embedded}</script>`),
  )
  save('.nojekyll', '')
  save('family.html', portablePage(tree, pictures, tree.home, true, true))
  save('family.ged', writeGed(tree))
  // Keep the downloadable ZIP byte-for-byte identical to the published source.
  save('family.zip', input)
  for (const format of ['pdf', 'png'] as const) {
    save(
      'family.' + format,
      await render(
        tree,
        { format, all: true, focus: tree.home, options: { ...defaults, fullNames: true } },
        pictures,
      ),
    )
  }
  copyFileSync('LICENSE', join(out, 'LICENSE.txt'))
  save('family-notes.md', readFileSync('family/README.md', 'utf8').replace('(rodnya.zip)', '(family.zip)'))
  copyFileSync('node_modules/@fontsource/pt-serif/LICENSE', join(out, 'PT-Serif-license.txt'))
  copyFileSync('node_modules/@fontsource-variable/manrope/LICENSE', join(out, 'Manrope-license.txt'))
  console.log('Готово в site-dist', {
    people: tree.people.length,
    links: tree.links.length,
    photos: pictureIds.size,
  })
} finally {
  rmSync(work, { recursive: true, force: true })
}
