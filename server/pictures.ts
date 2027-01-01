import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { check, Issue } from './schema'
export type Size = 'thumb' | 'screen' | 'original'
export const token = () => randomBytes(24).toString('base64url')
export class Pictures {
  constructor(readonly folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
  }
  path(id: string, size: Size) {
    check(
      /^[A-Za-z0-9_-]{16,80}$/.test(id) && ['thumb', 'screen', 'original'].includes(size),
      'Нет такого снимка.',
      404,
    )
    return join(this.folder, id + '-' + size + '.jpg')
  }
  read(id: string, size: Size) {
    return readFileSync(this.path(id, size))
  }
  async store(data: Buffer, id = token()) {
    if (
      existsSync(this.path(id, 'original')) &&
      existsSync(this.path(id, 'thumb')) &&
      existsSync(this.path(id, 'screen'))
    )
      return id
    try {
      const file = sharp(data, { limitInputPixels: 80e6, failOn: 'error' })
      const meta = await file.metadata()
      check(
        ['png', 'jpeg', 'webp', 'avif', 'heif', 'gif', 'tiff'].includes(meta.format || ''),
        'Выбери фотографию в формате JPG, PNG или WebP.',
        400,
      )
      for (const [size, px] of [
        ['original', 8192],
        ['screen', 2000],
        ['thumb', 376],
      ] as const) {
        const image = await file
          .clone()
          .rotate()
          .flatten({ background: 'white' })
          .resize(px, px, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: size === 'original' ? 95 : 88, mozjpeg: size === 'thumb' })
          .toBuffer()
        writeFileSync(this.path(id, size), image, { mode: 0o600 })
      }
      return id
    } catch (error) {
      if (error instanceof Issue) throw error
      throw new Issue(400, 'Не удалось прочитать фото. Выбери JPG, PNG или WebP до 25 МБ.')
    }
  }
}
