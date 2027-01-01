import type { Tree } from './model'
export type Portable = {
  tree: Tree
  photos: Record<string, string>
  thumbnails?: Record<string, string>
  published?: boolean
  focus: string
  all: boolean
  editable?: boolean
  id?: string
}
const embedded = typeof document === 'undefined' ? null : document.getElementById('rodnya-copy')
export const portable: Portable | undefined = embedded?.textContent
  ? JSON.parse(embedded.textContent)
  : undefined

// Each editable download gets a fresh ID. A saved file contains only photos still in the tree.
function inUse(tree: Tree) {
  const files: Record<string, string> = Object.create(null)
  for (const p of tree.people)
    for (const pic of p.photos) if (portable?.photos[pic.id]) files[pic.id] = portable.photos[pic.id]
  return files
}
export function localCopy(tree: Tree, focus: string, all: boolean) {
  if (!portable?.editable) throw Error('Это копия для просмотра.')
  return { ...portable, focus, all, tree, photos: inUse(tree) }
}
export function saveLocalFile(tree: Tree, focus: string, all: boolean, id: string) {
  const copy = { ...localCopy(tree, focus, all), id }
  const engine = document.getElementById('rodnya-engine')
  if (!engine) throw Error('Не удалось подготовить копию.')
  const data = JSON.stringify(copy)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
  const file = new Blob(
    [
      '<!doctype html><html lang="ru">',
      document.head.outerHTML,
      '<body><div id="root"></div><script type="application/json" id="rodnya-copy">',
      data,
      '</script>',
      engine.outerHTML,
      '</body></html>',
    ],
    { type: 'text/html;charset=utf-8' },
  )
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.download = tree.title.replace(/[\\/:*?"<>|]/g, '-') + ' — копия.html'
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export async function pictureInCopy(file: File, id: string) {
  if (!portable?.editable) throw Error('Это копия для просмотра.')
  const url = URL.createObjectURL(file)
  try {
    if (!/^image\/(?:jpeg|png|gif|webp|heic|avif)/.test(file.type)) throw Error('Выбери JPG, PNG или WebP.')
    const img = new Image()
    img.src = url
    try {
      await img.decode()
    } catch {
      throw Error('Не удалось прочитать фотографию. Выбери JPG, PNG или WebP.')
    }
    const scale = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Браузер не смог открыть снимок.')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const photo = canvas.toDataURL('image/jpeg', 0.91)
    if (!photo.startsWith('data:image/jpeg;base64,')) throw Error('Снимок слишком большой.')
    const size = Object.values(portable.photos).reduce((n, s) => n + s.length, photo.length)
    if (size > 96 * 1024 * 1024)
      throw Error('Файл с фотографиями больше 96 МБ. Скачай изменения и открой их в «Родне».')
    portable.photos[id] = photo
    return { id }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function draftStorage(next?: Portable): Promise<Portable | undefined> {
  if (!portable?.id || !portable.editable) return
  const key = portable.id
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open('rodnya-copy', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('trees')
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
    req.onblocked = () => fail(new Error())
  })
  try {
    return await new Promise<Portable | undefined>((ok, fail) => {
      const tx = db.transaction('trees', next ? 'readwrite' : 'readonly')
      const store = tx.objectStore('trees')
      const task = next ? store.put(next, key) : store.get(key)
      tx.oncomplete = () => ok(next ? next : task.result)
      tx.onabort = tx.onerror = () => fail(tx.error)
    })
  } finally {
    db.close()
  }
}
