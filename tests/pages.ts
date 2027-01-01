import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import express from 'express'
import { chromium, webkit } from 'playwright'
import { unpack } from '../server/archive'
import { parseTree } from '../server/schema'
import { fullName } from '../src/data/model'

const zip = readFileSync('family/rodnya.zip')
const files = unpack(zip)
const tree = parseTree(JSON.parse(Buffer.from(files['tree.json']).toString('utf8')))
const app = express()
app.use('/rodnya', express.static('site-dist'))
const srv = app.listen(0, '127.0.0.1')
await once(srv, 'listening')
const bind = srv.address()
assert(bind && typeof bind !== 'string')
const base = process.env.RODNYA_PAGES_URL || 'http://127.0.0.1:' + bind.port + '/rodnya/'
const photos = tree.people.flatMap((p) => p.photos)
const checkPage = async (mobile: boolean) => {
  const browser = mobile
    ? await webkit.launch({ headless: true })
    : await chromium.launch({ channel: 'chrome', headless: true })
  const errors: string[] = []
  try {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      locale: 'ru-RU',
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(20000)
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (u.protocol.startsWith('http') && (!req.url().startsWith(base) || u.pathname.includes('/api/')))
        errors.push('Внешний запрос ' + u.pathname)
    })
    page.on('response', (resp) => {
      if (resp.status() >= 400) errors.push('Ответ ' + resp.status() + ' ' + resp.url().split('?')[0])
    })
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
    const nodes = page.locator('.node')
    await nodes.first().waitFor()
    const content = await page.locator('#rodnya-copy').textContent()
    assert(content)
    const published = JSON.parse(content)
    assert.deepEqual(published.tree, tree)
    assert.equal(published.editable, false)
    assert.equal(published.published, true)
    assert.equal(Object.keys(published.photos).length, photos.length)
    assert.equal(await page.locator('.node.primary-person').getAttribute('data-person'), tree.home)
    assert.equal(await page.locator('.add-person,.on-node.add').count(), 0)
    assert(
      await page.locator('.logo img').evaluate(async (el) => {
        await (el as HTMLImageElement).decode()
        return true
      }),
    )
    await page.locator('.mode button:last-child').click()
    await page.waitForFunction((n) => document.querySelectorAll('.node').length === n, tree.people.length)
    const count = await nodes.locator('img').evaluateAll(async (pics) => {
      await Promise.all(pics.map((el) => (el as HTMLImageElement).decode()))
      return pics.length
    })
    assert.equal(count, photos.length)
    const person = tree.people.find((p) => p.photos.length > 0 && p.id !== tree.home) || tree.people[0]
    await page
      .locator('[data-person="' + person.id + '"] .person')
      .evaluate((el) => (el as HTMLElement).click())
    assert.equal(await page.locator('.drawer h2').textContent(), fullName(person))
    assert.equal(await page.locator('.drawer [aria-label="Изменить"]').count(), 0)
    await page.locator('.drawer .profile-hero .primary').click()
    assert.equal(await page.locator('.node.primary-person').getAttribute('data-person'), person.id)
    await page.getByRole('button', { name: 'Поделиться', exact: true }).click()
    const share = page.locator('dialog input[readonly]')
    const focusUrl = await share.inputValue()
    assert(focusUrl.startsWith(base + '#') && focusUrl.includes(person.id))
    await page.locator('dialog button.role-choice').last().click()
    const allUrl = await share.inputValue()
    assert.equal(allUrl, base + '#view=all')
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await page.goto(allUrl)
    await page.waitForFunction((n) => document.querySelectorAll('.node').length === n, tree.people.length)
    await page.getByRole('button', { name: 'Скачать', exact: true }).click()
    const downloads = page.locator('dialog a[download]')
    const hrefs = await downloads.evaluateAll((items) => items.map((a) => a.getAttribute('href')))
    assert.deepEqual(hrefs, ['./family.pdf', './family.png', './family.html', './family.zip', './family.ged'])
    assert(await page.locator('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
    if (photos.length) {
      await page.locator('.nav button').nth(2).click()
      await page.locator('.gallery-item').first().click()
      await page.locator('.photo-body img').evaluate((img) => (img as HTMLImageElement).decode())
      assert((await page.locator('.photo-body img').getAttribute('src'))?.startsWith('./photos/'))
      await page.keyboard.press('Escape')
    }
    await page.goto(focusUrl)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(
      (value) => document.querySelector<HTMLElement>('.node.primary-person')?.dataset.person === value,
      person.id,
    )
    assert.deepEqual(errors, [])
    console.log(
      mobile ? 'WebKit на телефоне' : 'Chrome на компьютере',
      '— опубликованное дерево, ссылки, портреты и скачивание',
    )
  } finally {
    await browser.close()
  }
}
try {
  if (!process.env.RODNYA_PAGES_URL) {
    assert(readFileSync('site-dist/family.zip').equals(zip))
    for (const pic of photos)
      assert(readFileSync('site-dist/photos/' + pic.id + '.jpg').equals(files['photos/' + pic.id + '.jpg']))
    const match = readFileSync('site-dist/family.html', 'utf8').match(/id="rodnya-copy">(.+?)<\/script>/s)
    assert(match)
    const copy = JSON.parse(match[1])
    assert.equal(copy.editable, true)
    assert.deepEqual(copy.tree, tree)
    assert.equal(Object.keys(copy.photos).length, photos.length)
  }
  await checkPage(false)
  await checkPage(true)
} finally {
  srv.closeAllConnections()
  srv.close()
}
