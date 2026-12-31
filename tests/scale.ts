import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import type { Deck, Layer, Slide } from '../shared/schema.ts'
import { fixture, assertPDF } from './fixture.ts'

const count = 1000
const pages = (n: number): Slide => {
  const bars = Array.from({ length: 12 }, (_, i): Layer => {
    const h = 30 + Math.round(400 * Math.abs(Math.sin((i * 2 + n) * 0.36)))
    return {
      type: 'shape',
      id: 'bar-' + i,
      x: 100 + i * 81,
      y: 730 - h,
      w: 64,
      h,
      radius: 6,
      fill: i === n % 12 ? '#ed512f' : '#c3c3d1',
    }
  })
  return {
    id: 'page-' + n,
    layers: [
      { type: 'text', id: 'title', text: 'スライド {{page}}', x: 92, y: 86, w: 1130, size: 72, weight: 650 },
      {
        type: 'text',
        id: 'page',
        text: '{{page}} / {{total}}',
        x: 1200,
        y: 104,
        w: 310,
        size: 31,
        align: 'right',
      },
      { type: 'image', id: 'motif', src: 'motif-' + (n % 32) + '.svg', x: 1150, y: 332, w: 370, h: 370 },
      ...bars,
    ],
  }
}
const deck: Deck = {
  version: 1,
  title: '1000ページ試験',
  duration: 250,
  slides: Array.from({ length: count }, (_, i) => pages(i + 1)),
}
const f = await fixture()
const { store, page } = f
try {
  await store.create(deck.title, { id: 'stress', data: deck })
  for (let n = 0; n < 32; n++) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle cx="100" cy="100" r="' +
      (n * 2 + 20) +
      '" fill="#1f1c1d"/></svg>'
    await writeFile(join(store.folder('stress'), 'assets', 'motif-' + n + '.svg'), svg)
  }
  const session = await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  async function metrics(position: number) {
    const { metrics } = await session.send('Performance.getMetrics')
    const value = (key: string) => metrics.find((m) => m.name === key)?.value ?? 0
    const live = await page.evaluate(() => ({
      sheets: document.querySelectorAll('.stage-box .sheet').length,
      previews: document.querySelectorAll('.filmstrip .sheet').length,
      layers: document.querySelectorAll('.active-slide .layer').length,
      canvases: document.querySelectorAll('canvas').length,
    }))
    assert.equal(live.sheets, 1)
    assert.ok(live.previews > 0 && live.previews <= 16)
    assert.ok(live.layers <= 30)
    return { position, ...live, JSHeapUsedMiB: Math.round(value('JSHeapUsedSize') / 104857.6) / 10 }
  }
  const opening = performance.now()
  await page.goto(f.base + '/#/stress/1')
  await page.waitForSelector('[data-index="0"]')
  const ms = Math.round(performance.now() - opening)
  await page.waitForTimeout(300)
  const readings = [await metrics(1)]
  const latencies: number[] = []
  for (let stop = 100; stop <= count; stop += 100) {
    latencies.push(
      ...(await page.evaluate(async (stop) => {
        const times = []
        const sheet = document.querySelector<HTMLElement>('.active-slide')!
        for (let n = Number(sheet.dataset.index) + 2; n <= stop; n++) {
          await new Promise<void>((r) => requestAnimationFrame(() => r()))
          const t = performance.now()
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
          if (Number(sheet.dataset.index) !== n - 1) throw new Error('Navigation failed: ' + n)
          times.push(performance.now() - t)
        }
        return times
      }, stop)),
    )
    await page.waitForTimeout(310)
    readings.push(await metrics(stop))
  }
  latencies.sort((a, b) => a - b)
  console.log({
    count,
    visibleWaitMs: ms,
    medianHandlerMs: latencies[Math.floor(0.5 * latencies.length)],
    p95HandlerMs: latencies[Math.floor(0.95 * latencies.length)],
  })
  console.table(readings)
  assert.equal(await page.locator('.active-slide [data-id="title"]').textContent(), 'スライド 1000')
  for (const n of [1, 256, 999, 324, 17, 927, 2, 501, 1000, 1]) {
    await page.keyboard.press('g')
    await page.keyboard.type(String(n))
    await page.keyboard.press('Enter')
    await page.waitForSelector('.active-slide[data-index="' + (n - 1) + '"]')
  }
  await page.keyboard.press('Control+k')
  const filter = page.locator('.overview input')
  const grid = page.locator('.page-grid')
  await page.waitForSelector('.page-card[data-page="1"] .sheet')
  assert.ok((await grid.locator('.sheet').count()) < 40)
  await grid.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await page.waitForSelector('.page-card[data-page="1000"] .sheet')
  assert.equal(await grid.locator('[data-page="1"] .sheet').count(), 0)
  assert.ok((await grid.locator('.sheet').count()) < 40)
  await grid.locator('[data-page="1000"]').click()
  await page.waitForSelector('.active-slide[data-index="999"]')
  await page.keyboard.press('Control+k')
  await page.waitForSelector('.page-card[data-page="1000"][aria-current] .sheet')
  await filter.fill('873')
  await filter.press('Enter')
  await page.waitForSelector('.active-slide[data-index="872"]')
  await page.reload()
  await page.waitForSelector('.active-slide[data-index="872"]')
  await page.locator('.active-slide .layer.image').evaluate((img: HTMLImageElement) => img.decode())
  assert.equal(await page.locator('.active-slide .layer').count(), 15)
  assert.equal(await page.locator('.stage-box .sheet').count(), 1)
  assert.equal(
    await page
      .locator('.active-slide .layer.image')
      .evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
    true,
  )
  const strip = page.locator('.film-scroll')
  const active = page.locator('.film-item[aria-current="page"]')
  await page.waitForSelector('.film-item[data-page="873"][aria-current="page"]')
  const getPosition = () =>
    active.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return (rect.left - el.closest('.film-scroll')!.getBoundingClientRect().left) / rect.width
    })
  assert.ok(Math.abs((await getPosition()) - 2) < 0.02)
  assert.equal(await active.locator('[data-id="title"]').textContent(), 'スライド 873')
  await strip.hover()
  await page.mouse.wheel(0, 640)
  await page.waitForFunction(() => document.querySelector('.film-item[data-page="886"]'))
  assert.equal(await page.locator('.page-input').inputValue(), '873')
  await page.locator('.film-item[data-page="884"]').click()
  await page.waitForSelector('.active-slide[data-index="883"]')
  await page.waitForFunction(() => {
    const e = document.querySelector('.film-item[data-page="884"][aria-current]')
    if (!e) return false
    const r = e.getBoundingClientRect()
    return Math.abs(r.left - e.closest('.film-scroll')!.getBoundingClientRect().left - 2 * r.width) < 1
  })
  await page.keyboard.press('Space')
  await page.waitForSelector('.active-slide[data-index="884"]')
  await page.keyboard.press('End')
  await page.waitForSelector('.film-item[data-page="1000"][aria-current]')
  assert.equal(await strip.evaluate((el) => el.scrollWidth - el.scrollLeft - el.clientWidth), 0)
  assert.ok((await page.locator('.film-item').count()) <= 16)
  console.log('PASS 1,000 pages, 10 random jumps, overview jump, virtualized filmstrip, wheel and follow')
  await page.locator('button.save').click()
  await page.waitForFunction(() => document.querySelector('.toast.busy')?.textContent?.includes('/ 1000'))
  await page.getByRole('button', { name: '中止' }).click()
  await page.getByText('PDFの書き出しを中止しました').waitFor()
  console.log('PASS export progress and cancel')
  const start = performance.now()
  const bytes = await assertPDF(page, join(f.work, 'stress.pdf'), count)
  console.log({
    pages: count,
    pdfMiB: (bytes / 1048576).toFixed(1),
    exportMs: Math.round(performance.now() - start),
  })
  assert.deepEqual(f.errors, [])
} finally {
  await f.close()
}
