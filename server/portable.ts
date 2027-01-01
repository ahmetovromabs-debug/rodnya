import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Tree } from '../src/data/model'
import { token, type Pictures } from './pictures'
import { check } from './schema'

export function portablePage(tree: Tree, pictures: Pictures, focus: string, all: boolean, editable = false) {
  const dist = resolve('dist')
  const index = resolve(dist, 'index.html')
  check(existsSync(index), 'Сначала собери сайт командой npm run build.', 503)
  const files = (name: string) => readFileSync(resolve(dist, '.' + name))
  const home = readFileSync(index, 'utf8')
  const sheet = /href="(\/assets\/[^"]+\.css)"/.exec(home)?.[1]
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(home)?.[1]
  check(sheet && script, 'Обнови сборку сайта.', 503)
  const styles = files(sheet)
    .toString()
    .replace(
      /url\((["']?)(\/assets\/[^"')]+\.woff2)\1\)/g,
      (_match, _quote, name) => 'url(data:font/woff2;base64,' + files(name).toString('base64') + ')',
    )
  const mark = 'data:image/svg+xml;base64,' + files('/mark.svg').toString('base64')
  const code = files(script)
    .toString()
    .replaceAll('/mark.svg', mark)
    .replace(/<\/script/gi, '<\\/script')
  const photos: Record<string, string> = Object.create(null)
  let size = 0
  for (const p of tree.people)
    for (const photo of p.photos)
      if (!photos[photo.id]) {
        const img = pictures.read(photo.id, 'screen')
        size += img.length
        check(size < 65e6, 'Получится слишком большой файл. Выбери копию без фотографий.', 413)
        photos[photo.id] = 'data:image/jpeg;base64,' + img.toString('base64')
      }
  const doc = JSON.stringify({ tree, photos, focus, all, editable, id: token() })
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
  return Buffer.from(`<!doctype html><html lang="ru"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src data:; object-src 'none'; base-uri 'none'; form-action 'none'">
<link rel="icon" href="${mark}"><title>Родня — копия дерева</title>
<style>${styles}</style></head>
<body><div id="root"></div><script type="application/json" id="rodnya-copy">${doc}</script>
<script type="module" id="rodnya-engine">${code}</script></body></html>`)
}
