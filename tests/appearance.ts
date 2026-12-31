import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { emptyDeck } from '../shared/deck.ts'
import { fixture } from './fixture.ts'

const f = await fixture()
const { page, base, store } = f
const trigger = (p: Page) => p.getByRole('button', { name: '表示モード', exact: true })
const option = (name: string) => page.getByRole('menuitemradio', { name, exact: true })
const choose = async (name: string) => {
  await trigger(page).click()
  await option(name).click()
}
const scheme = (p: Page, value: 'dark' | 'light') =>
  p.waitForFunction((expected) => getComputedStyle(document.documentElement).colorScheme === expected, value)
const background = (selector: string) =>
  page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor)
const logo = () =>
  page.locator('.brand').evaluate(async (el) => {
    const image = el as HTMLImageElement
    await image.decode()
    return image.currentSrc
  })

try {
  const data = emptyDeck('表示モードのテスト')
  data.slides.push({ background: '#172c45', layers: [] })
  await store.create(data.title, { id: 'sample', data })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto(base)
  await scheme(page, 'dark')
  const darkBackground = await background('body')
  const whiteLogo = await logo()
  await trigger(page).press('Enter')
  assert.equal(await option('システム').getAttribute('aria-checked'), 'true')
  await page.keyboard.press('Escape')
  assert.ok(await trigger(page).evaluate((el) => document.activeElement === el))
  await page.emulateMedia({ colorScheme: 'light' })
  await scheme(page, 'light')
  assert.notEqual(await background('body'), darkBackground)
  assert.notEqual(await logo(), whiteLogo)
  await trigger(page).press('Enter')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await scheme(page, 'dark')
  await page.reload()
  await scheme(page, 'dark')
  assert.equal(await logo(), whiteLogo)
  await page.getByRole('button', { name: '新規作成' }).click()
  assert.notEqual(await background('.theme.light'), await background('.theme.dark'))
  assert.equal(await page.locator('.theme-options input:checked').inputValue(), 'light')
  await page.keyboard.press('Escape')

  const peer = await page.context().newPage()
  await peer.emulateMedia({ colorScheme: 'dark' })
  await peer.goto(base)
  await trigger(peer).waitFor()
  await page.getByRole('link', { name: data.title }).click()
  const slide = page.locator('.active-slide')
  await slide.waitFor()
  const original = await slide.screenshot()
  const workspace = await background('body')
  await choose('ライト')
  await scheme(peer, 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await scheme(page, 'light')
  assert.notEqual(await background('body'), workspace)
  assert.deepEqual(await slide.screenshot(), original)
  await page.keyboard.press('ArrowRight')
  await page.waitForSelector('.active-slide[data-index="1"]')
  await choose('システム')
  await scheme(page, 'dark')
  assert.equal(await background('.active-slide'), 'rgb(23, 44, 69)')
  assert.equal(await page.locator('.page-input').inputValue(), '2')
  await page.setViewportSize({ width: 320, height: 640 })
  await trigger(page).click()
  assert.equal(await option('システム').getAttribute('aria-checked'), 'true')
  await option('ライト').click()
  await page.reload()
  await scheme(page, 'light')
  await page.waitForSelector('.active-slide[data-index="1"]')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await peer.close()

  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
  })
  await page.goto(base + '/?blocked')
  await choose('ライト')
  await scheme(page, 'light')
  await page.getByRole('link', { name: data.title }).click()
  await slide.waitFor()
  assert.equal(await trigger(page).getAttribute('title'), '表示モード（ライト）')
  assert.deepEqual(f.errors, [])
  console.log(
    'PASS system appearance, overrides, keyboard, reload, other tabs, blocked storage and unchanged slides',
  )
} finally {
  await f.close()
}
