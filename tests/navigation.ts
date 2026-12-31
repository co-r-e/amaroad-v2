import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import type { Store } from '../server/store.ts'
import type { Deck } from '../shared/schema.ts'

export async function checkNavigation(page: Page, base: string, store: Store) {
  const deck: Deck = {
    version: 1,
    title: '一覧検証',
    duration: 2000,
    slides: Array.from({ length: 47 }, (_, i) => ({
      id: 's' + (i + 1),
      name: '項目' + (i + 1),
      layers: [
        { type: 'text', id: 'title', text: '共通', x: 100, y: 140, w: 580, size: 66 },
        { type: 'text', id: 'extra', text: 'テーマ' + (i + 1), x: 900, y: 340, w: 500, size: 45 },
      ],
      steps: [
        { layers: ['title'], view: { x: 480, y: 60, scale: 1.15 } },
        { layers: ['extra'], duration: 2500 },
      ],
    })),
  }
  await store.create(deck.title, { id: 'nav', data: deck })
  const key = (k: string) => page.keyboard.press(k)
  const at = async (n: number, j = 0) =>
    page.waitForSelector('.active-slide[data-index="' + (n - 1) + '"][data-step="' + j + '"]')
  const update = async (title: string) => {
    await writeFile(join(store.folder('nav'), 'deck.json'), JSON.stringify({ ...deck, title }))
    await page.waitForFunction((t) => document.title.startsWith(t), title)
  }
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(base + '/#/nav/18/2')
  await at(18, 1)
  const field = page.locator('.page-input')
  await key('o')
  const filter = page.locator('.overview input')
  const grid = page.locator('.page-grid')
  const current = grid.locator('.page-card[aria-current="page"]')
  const inView = () =>
    current.evaluate((el) => {
      const card = el.getBoundingClientRect()
      const viewport = el.closest('.page-grid')!.getBoundingClientRect()
      return card.top >= viewport.top && card.bottom <= viewport.bottom
    })
  assert.equal(await current.getAttribute('data-page'), '18')
  assert.ok(await inView())
  const headerY = (await filter.boundingBox())!.y
  await grid.hover()
  await page.mouse.wheel(0, 3000)
  await page.waitForSelector('.page-card[data-page="47"] .sheet')
  assert.equal((await filter.boundingBox())!.y, headerY)
  assert.equal(await inView(), false)
  await at(18, 1)
  await filter.fill('共通')
  await page.waitForSelector('.page-card[data-page="1"] .sheet')
  assert.equal(await grid.evaluate((el) => el.scrollTop), 0)
  await filter.fill('該当なし')
  assert.ok(await grid.locator('.empty').isVisible())
  await filter.clear()
  assert.ok(await inView())
  await filter.fill('テーマ19')
  const match = page.locator('.page-card')
  assert.equal(await match.getAttribute('data-page'), '19')
  deck.slides.unshift(deck.slides.pop()!)
  await update('並べ替え')
  await at(19, 1)
  assert.equal(await filter.inputValue(), 'テーマ19')
  assert.equal(await match.getAttribute('data-page'), '20')
  await filter.press('Enter')
  await at(20)
  await key('g')
  await field.fill('２５')
  await update('編集中')
  assert.equal(await field.inputValue(), '２５')
  await field.press('Enter')
  await at(25)
  await page.locator('.film-scroll').evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await page.waitForSelector('.film-item[data-page="47"]')
  const grip = page.locator('.film-grip')
  const box = (await grip.boundingBox())!
  const x = box.x + box.width / 2
  await page.mouse.move(x, box.y + 6)
  await page.mouse.down()
  await page.mouse.move(x, box.y - 24, { steps: 5 })
  await page.mouse.up()
  const dy = box.y - (await grip.boundingBox())!.y
  assert.ok(Math.abs(dy - 30) < 1, 'dragged 30px but moved ' + dy)
  assert.ok(await page.locator('.film-item[data-page="47"]').isVisible())
  await key('g')
  await field.press('Enter')
  await page.waitForSelector('.film-item[data-page="25"][aria-current]')
  await grip.dblclick()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForFunction(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const starting = await page.evaluate(() => {
    const label = document.querySelector<HTMLElement>('.active-slide [data-id="title"]')!
    const x = label.getBoundingClientRect().x
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }))
    return Math.abs(x - label.getBoundingClientRect().x)
  })
  assert.ok(starting < 1, 'shared label jumped before animation')
  await at(26)
  await key('ArrowRight')
  await at(26, 1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(
    () => document.querySelector('.active-slide')?.getAnimations({ subtree: true }).length === 0,
    undefined,
    { timeout: 1400 },
  )
  await at(26, 1)
  assert.equal(await page.locator('.active-slide [data-id="extra"]').textContent(), 'テーマ25')
  await page.goto(base + '/#/nav/' + '9'.repeat(320))
  await at(47)
  await key('o')
  await page.waitForSelector('.page-card[data-page="47"]')
  deck.slides.length = 2
  await update('短縮版')
  await at(2)
  assert.equal(await page.locator('.page-card').count(), 2)
  await key('Escape')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  console.log(
    'PASS reordering during search, typed slide number, portrait resizing, reduced motion and shorter deck',
  )
}
