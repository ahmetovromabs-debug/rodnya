import { chromium, webkit, type Browser, type Page, type Locator } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import jsQR from 'jsqr'

const folder = mkdtempSync(join(tmpdir(), 'rodnya-ui-'))
const portSlot = createServer().listen(0, '127.0.0.1')
await once(portSlot, 'listening')
const slot = portSlot.address()
assert(slot && typeof slot !== 'string')
const port = String(slot.port)
await new Promise<void>((ok) => portSlot.close(() => ok()))
const root = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['--import', 'tsx', 'server/start.ts'], {
  env: {
    ...process.env,
    PORT: port,
    RODNYA_DATA: folder,
    RODNYA_IMPORT: '',
    HOST: '127.0.0.1',
    PUBLIC_URL: '',
    RODNYA_LAN: '0',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const issues: string[] = []
let browser: Browser | undefined, apple: Browser | undefined
const btn = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const modal = (page: Page) => page.locator('dialog[open]').last()
const dismiss = (p: Page) => btn(modal(p), 'Закрыть').click()
const nodes = (p: Page) => p.locator('.node')
const showCount = (p: Page, n: number) =>
  p.waitForFunction((count) => document.querySelectorAll('.node').length === count, n)
const primary = (p: Page) => p.locator('.primary-person .person')
async function tab(b: Browser, url: string, phone = false) {
  const page = await b.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1380, height: 840 },
    isMobile: phone,
    hasTouch: phone,
    locale: 'ru-RU',
    acceptDownloads: true,
  })
  page.setDefaultTimeout(7500)
  await page.addInitScript({
    content: `if(navigator.clipboard){
      Object.defineProperty(navigator.clipboard,'writeText',{value:async()=>undefined})
      Object.defineProperty(navigator.clipboard,'write',{value:async items=>{
        const blob=await items[0].getType('image/png')
        if(!blob.size)throw Error('Нет изображения')
        document.documentElement.dataset.image=blob.type
      }})
    }`,
  })
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' && !/40[1349]|410/.test(e.text())) issues.push(e.text().slice(0, 200))
  })
  await page.goto(url)
  await page.locator('.app, .splash h1').first().waitFor()
  return page
}
async function overflow(p: Page) {
  const delta = await p.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - innerWidth,
      ...[...document.querySelectorAll('dialog,.modal-inside, .drawer, .page-inner, .form-scroller')].map(
        (e) => e.scrollWidth - e.clientWidth,
      ),
    ),
  )
  assert(delta <= 1, 'Выход за край экрана ' + delta)
}
async function add(page: Page, kind: string, first: string) {
  await btn(page, 'Добавить человека').click()
  if (kind === 'Без связи') await modal(page).locator('.line-action').filter({ hasText: kind }).click()
  else await btn(modal(page), kind).click()
  await modal(page).locator('input[name=first]').fill(first)
  await btn(modal(page), 'Добавить').click()
  if (kind === 'Без связи') return
  await page.locator('.drawer').waitFor()
  await btn(page, 'К дереву').click()
}
async function link(p: Page, role: 'view' | 'edit', photos: boolean) {
  await btn(p, 'Поделиться').click()
  const modalLink = modal(p)
  if (role === 'edit') await modalLink.locator('.role-choice').last().click()
  if (!photos) await modalLink.getByRole('checkbox').uncheck()
  await btn(modalLink, 'Создать ссылку').click()
  const url = await modalLink.getByLabel('Ссылка для приглашения').inputValue()
  await btn(modalLink, 'Показать QR-код').click()
  const src = await modalLink.locator('.invite-qr img').getAttribute('src')
  assert(src)
  const { data, info } = await sharp(Buffer.from(src.split(',')[1], 'base64'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height)
  assert.equal(decoded?.data, url)
  await dismiss(p)
  assert(url.startsWith(root + '/tree#invite='))
  return url
}
async function download(p: Page, label: string, ext: string) {
  await p.locator('.download-trigger').click()
  await btn(modal(p), label).click()
  const waiting = p.waitForEvent('download')
  await btn(modal(p), 'Скачать ' + label).click()
  const result = await waiting
  assert(result.suggestedFilename().endsWith('.' + ext))
  const path = join(folder, 'tree.' + ext)
  await result.saveAs(path)
  await dismiss(p)
  return path
}
async function run() {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Сервер остановился')
    }),
  ])
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
  const owner = await tab(browser, root)
  const open = () => primary(owner).click()
  await btn(owner, 'Добавить человека').click()
  await modal(owner).locator('[name=first]').fill('А')
  await btn(modal(owner), 'Мужской').click()
  await modal(owner).locator('[name=born]').fill('35.02.1995')
  await btn(modal(owner), 'Создать дерево').click()
  await modal(owner).getByRole('alert').waitFor()
  await modal(owner).locator('[name=born]').fill('1995')
  await modal(owner).locator('[name=bio]').fill('проверка\nвторая строка')
  const fixture = await sharp({ create: { width: 170, height: 130, channels: 3, background: '#6A7B88' } })
    .png()
    .toBuffer()
  await modal(owner)
    .locator('input[type=file]')
    .setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: fixture })
  await btn(modal(owner), 'Изменить фото').click()
  await modal(owner).getByText('Настроить портрет', { exact: true }).click()
  await modal(owner).getByRole('slider').fill('1.5')
  await modal(owner).locator('.crop-preview').press('ArrowRight')
  await btn(modal(owner), 'Применить').click()
  await btn(modal(owner), 'Создать дерево').click()
  await showCount(owner, 1)
  await owner.reload()
  await showCount(owner, 1)
  assert(
    await primary(owner)
      .locator('img')
      .evaluate((pic: HTMLImageElement) => pic.naturalWidth > 0),
  )
  assert.equal(
    await primary(owner)
      .locator('img')
      .evaluate((pic: HTMLImageElement) => pic.style.transform),
    'scale(1.5)',
  )
  await add(owner, 'Супруга', 'Б')
  await add(owner, 'Дочь', 'В')
  await add(owner, 'Отец', 'Г')
  await showCount(owner, 4)
  assert.equal(await owner.locator('.marriage').count(), 1)
  await open()
  assert.equal(await owner.locator('.relative').count(), 3)
  await btn(owner, 'Профиль').click()
  await btn(owner.locator('.profile-tabs'), 'Биография').click()
  assert.match(await owner.locator('.description').innerText(), /вторая строка/)
  await btn(owner, 'Показать ветвь').click()
  await btn(owner, 'Найти человека').click()
  await modal(owner).locator('input').fill('В')
  await btn(modal(owner), 'Древо от В').click()
  await owner.locator('.primary-person .person[aria-label="В"]').waitFor()
  await btn(owner, 'К началу').click()
  await owner.locator('.primary-person .person[aria-label="А"]').waitFor()
  await add(owner, 'Без связи', 'Д')
  await showCount(owner, 5)
  await btn(owner, 'Ветвь').click()
  await primary(owner).waitFor()
  await btn(owner, 'К началу').click()
  await btn(owner, 'Добавить человека').click()
  await btn(modal(owner), 'Мать').click()
  await btn(modal(owner), 'Уже в дереве').click()
  await modal(owner).locator('.pick-row').filter({ hasText: 'Д' }).first().locator('button').first().click()
  await btn(modal(owner), 'Связать').click()
  await btn(owner, 'К дереву').click()
  await showCount(owner, 5)
  console.log(
    '✓ Заполнение, проверка даты, загрузка портрета, связь с существующей карточкой, биография и переход по ветвям',
  )
  const viewLink = await link(owner, 'view', false)
  const editLink = await link(owner, 'edit', true)
  const view = await tab(browser, viewLink)
  const edit = await tab(browser, editLink)
  await showCount(view, 5)
  await showCount(edit, 5)
  assert.equal(await view.locator('.node img').count(), 0)
  assert.equal(await view.locator('.actions .add-person').count(), 0)
  assert.equal(await edit.locator('.node img').count(), 1)
  await primary(edit).click()
  await btn(edit, 'Изменить').click()
  await modal(edit).locator('[name=last]').fill('АА')
  await btn(modal(edit), 'Сохранить').click()
  await edit.locator('dialog').waitFor({ state: 'detached' })
  await owner.evaluate(() => window.dispatchEvent(new Event('focus')))
  await owner.locator('.primary-person .person[aria-label="А АА"]').waitFor()
  await view.evaluate(() => window.dispatchEvent(new Event('focus')))
  await view.locator('.primary-person .person[aria-label="А АА"]').waitFor()
  await btn(owner, 'Меню дерева').click()
  await modal(owner).locator('.line-action').filter({ hasText: 'История изменений' }).click()
  await modal(owner).locator('.history button').first().click()
  await btn(modal(owner), 'Вернуть').click()
  await owner.locator('.primary-person .person[aria-label="А"]').waitFor()
  await owner.locator('dialog').waitFor({ state: 'detached' })
  await view.locator('.tree-title').click()
  await modal(view).locator('.line-action').filter({ hasText: 'Сохранить копию себе' }).click()
  await btn(view, 'Поделиться').waitFor()
  assert.equal(await view.locator('.node img').count(), 0)
  await edit.goto(viewLink)
  await showCount(edit, 5)
  assert.equal(await edit.locator('.actions .add-person').count(), 0)
  assert.equal(await edit.locator('.node img').count(), 0)
  await btn(owner, 'Поделиться').click()
  await modal(owner)
    .getByText(/Активные ссылки/)
    .click()
  await modal(owner)
    .locator('.info-line')
    .filter({ hasText: 'Только просмотр' })
    .getByTitle('Закрыть доступ')
    .click()
  await btn(modal(owner), 'Закрыть доступ').click()
  await modal(owner)
    .getByText(/Активные ссылки · 1/)
    .waitFor()
  await dismiss(owner)
  await edit.evaluate(() => window.dispatchEvent(new Event('focus')))
  await edit.locator('.splash h1').waitFor()
  await view.reload()
  await showCount(view, 5)
  assert.match(await view.locator('.tree-title').innerText(), /копия/)
  console.log(
    '✓ Сеансы владельца, читателя и редактора, синхронизация, история, смена доступа, копия и отзыв ссылки',
  )
  const pdf = await download(owner, 'PDF', 'pdf')
  assert(readFileSync(pdf).toString('ascii', 0, 4) === '%PDF')
  const png = await download(owner, 'PNG', 'png')
  assert((await sharp(png).metadata()).width! > 500)
  const ged = await download(owner, 'GEDCOM', 'ged')
  assert.equal(readFileSync(ged, 'utf8').match(/ INDI\r/g)?.length, 5)
  const zip = await download(owner, 'ZIP', 'zip')
  const html = await download(owner, 'HTML', 'html')
  const reader = await tab(browser, pathToFileURL(html).href, true)
  await reader.context().setOffline(true)
  await reader.reload()
  await showCount(reader, 5)
  assert.equal(await reader.locator('.actions .add-person').count(), 0)
  await btn(reader, 'Ветвь').click()
  await btn(reader, 'Фото').click()
  await reader.locator('.gallery-item').first().click()
  await reader.locator('.photo-body img').waitFor()
  if (await btn(reader, 'Скопировать фото').count()) {
    await btn(reader, 'Скопировать фото').click()
    await reader.waitForFunction(() => document.documentElement.dataset.image === 'image/png')
  }
  await btn(reader, 'Закрыть фото').click()
  await btn(reader, 'Древо').click()
  await overflow(reader)
  await btn(owner, 'Поделиться').click()
  await modal(owner).locator('.role-choice').last().click()
  await btn(modal(owner), 'Отправить файлом без Wi-Fi').click()
  assert(await modal(owner).getByRole('checkbox', { name: 'Разрешить правки в копии' }).isChecked())
  const exported = owner.waitForEvent('download')
  await btn(modal(owner), 'Скачать HTML').click()
  const draft = join(folder, 'edit.html')
  await (await exported).saveAs(draft)
  await dismiss(owner)
  const collaborator = await tab(browser, pathToFileURL(draft).href)
  await collaborator.context().setOffline(true)
  await showCount(collaborator, 5)
  await primary(collaborator).click()
  await btn(collaborator, 'Изменить').click()
  await modal(collaborator).locator('[name=last]').fill('Ф')
  await modal(collaborator)
    .locator('input[type=file]')
    .setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: fixture })
  await btn(modal(collaborator), 'Сохранить').click()
  await collaborator.locator('.primary-person .person[aria-label="А Ф"]').waitFor()
  await collaborator.reload()
  await collaborator.locator('.primary-person .person[aria-label="А Ф"]').waitFor()
  await btn(collaborator, 'Фото').click()
  assert.equal(await collaborator.locator('.gallery-item').count(), 2)
  const saved = collaborator.waitForEvent('download')
  await btn(collaborator, 'Сохранить файл').click()
  const returned = join(folder, 'returned.html')
  await (await saved).saveAs(returned)
  const savedCopy = await tab(browser, pathToFileURL(returned).href, true)
  await savedCopy.locator('.primary-person .person[aria-label="А Ф"]').waitFor()
  assert((await primary(owner).getAttribute('aria-label')) === 'А')
  console.log('✓ Родственник без сети внёс правки, добавил снимок и переслал новый HTML. Оригинал цел.')
  for (const [file, title] of [
    [ged, 'И1'],
    [zip, 'И2'],
    [returned, 'И4'],
  ]) {
    await owner.locator('.tree-title').click()
    await modal(owner).locator('.line-action').filter({ hasText: 'Импортировать' }).click()
    await modal(owner).locator('input[type=file]').setInputFiles(file)
    await modal(owner).locator('input:not([type=file])').fill(title)
    await btn(modal(owner), 'Импортировать').click()
    await owner.locator('.tree-title').filter({ hasText: title }).waitFor()
    await showCount(owner, 5)
    assert.equal(await owner.locator('.node img').count(), file === ged ? 0 : 1)
    if (file === returned) assert.equal(await primary(owner).getAttribute('aria-label'), 'А Ф')
  }
  await owner.locator('.tree-title').click()
  await modal(owner).locator('.line-action').filter({ hasText: 'Создать дерево' }).click()
  await modal(owner).locator('input').fill('И3')
  await btn(modal(owner), 'Создать').click()
  await owner.locator('.empty-start').waitFor()
  await owner.locator('.tree-title').click()
  await modal(owner).locator('.line-action').filter({ hasText: 'Моё древо' }).click()
  await showCount(owner, 5)
  await owner.reload()
  await showCount(owner, 5)
  assert.equal(await owner.locator('.tree-title').innerText(), 'Моё древо')
  console.log('✓ PDF, PNG, GEDCOM, ZIP, автономный HTML, повторный импорт и переключение между деревьями')
  const touch = await tab(browser, owner.url(), true)
  await checkGestures(touch)
  apple = await webkit.launch({ headless: true })
  const safari = await tab(apple, owner.url(), true)
  await showCount(safari, 5)
  await btn(safari, 'Всё древо').tap()
  await primary(safari).tap()
  await btn(safari, 'Изменить').tap()
  await overflow(safari)
  await dismiss(safari)
  await btn(safari, 'К дереву').tap()
  await btn(safari, 'Места').tap()
  await overflow(safari)
  await btn(safari, 'Люди').tap()
  await overflow(safari)
  const appleFile = await tab(apple, pathToFileURL(html).href, true)
  await showCount(appleFile, 5)
  await btn(appleFile, 'Ветвь').tap()
  await appleFile.locator('.node img').first().waitFor()
  console.log('✓ WebKit в мобильном размере, формы и офлайн-файл')
  assert.deepEqual(issues, [])
}

async function checkGestures(page: Page) {
  await showCount(page, 5)
  await page.waitForTimeout(600)
  const cdp = await page.context().newCDPSession(page)
  const camera = () =>
    page.locator('.stage').evaluate((el) => {
      const matrix = new DOMMatrix(getComputedStyle(el).transform)
      return { x: matrix.e, y: matrix.f, k: matrix.a }
    })
  const start = await camera()
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', points: number[][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  await touch('touchStart', [
    [142, 412],
    [248, 412],
  ])
  for (let n = 1; n < 6; n++)
    await touch('touchMove', [
      [142 - n * 12, 412],
      [248 + n * 12, 412],
    ])
  await touch('touchEnd', [])
  await page.waitForTimeout(120)
  const pinched = await camera()
  assert(pinched.k > start.k * 1.6)
  assert((await page.locator('.drawer').count()) === 0)
  await touch('touchStart', [[130, 440]])
  await touch('touchMove', [[123, 440]])
  await touch('touchMove', [[63, 460]])
  await touch('touchEnd', [])
  await page.waitForTimeout(490)
  const afterDrag = await camera()
  assert(afterDrag.x < pinched.x - 32)
  await btn(page, 'Вместить на экран').tap()
  await page.waitForTimeout(550)
  const fit = await camera()
  assert(Math.abs(fit.k - start.k) < 0.01)
  await page.mouse.move(160, 380)
  await page.mouse.wheel(0, -125)
  await page.waitForTimeout(510)
  const wheeled = await camera()
  assert(wheeled.k > fit.k)
  const t = await page.locator('.viewport').boundingBox()
  assert(t)
  assert(Math.abs((160 - wheeled.x) / wheeled.k - (160 - fit.x) / fit.k) < 1)
  await btn(page, 'Приблизить').tap()
  await page.waitForTimeout(82)
  const middle = await camera()
  await page.waitForTimeout(280)
  const finish = await camera()
  assert(middle.k > wheeled.k && middle.k < finish.k)
  await btn(page, 'Всё древо').tap()
  await page.waitForTimeout(600)
  assert(
    await nodes(page).evaluateAll((list) =>
      list.every((node) => {
        const r = node.getBoundingClientRect()
        return r.left >= -1 && r.right <= innerWidth + 1 && r.top > 0 && r.bottom < innerHeight
      }),
    ),
  )
  await primary(page).tap()
  await page.locator('.drawer').waitFor()
  await overflow(page)
  console.log(
    '✓ Два пальца, перетаскивание, колесо, движение между кадрами, общий лист и нажатие на телефоне',
  )
}
try {
  await run()
} catch (error) {
  if (issues.length) console.error(issues)
  for (const b of [browser, apple])
    for (const context of b?.contexts() || [])
      for (const page of context.pages()) {
        if (!page.isClosed())
          console.warn(
            (
              await page
                .locator('body')
                .innerText({ timeout: 800 })
                .catch(() => '')
            ).slice(-360),
          )
      }
  throw error
} finally {
  await browser?.close()
  await apple?.close()
  if (server.exitCode === null) {
    const exit = once(server, 'exit')
    server.kill('SIGTERM')
    await exit
  }
  rmSync(folder, { recursive: true, force: true })
}
