import { sample } from './samples.ts'
import { cp } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { sampleDeckIds as sources } from '../shared/deck.ts'
import type { Deck } from '../shared/schema.ts'
import { fixture } from './fixture.ts'

const f = await fixture()
const { page, store } = f
try {
  const deck: Deck = { version: 1, title: '複合スライドの負荷試験', duration: 90, slides: [] }
  const docs = await Promise.all(sources.map(async (id) => (await sample(store, id)).deck))
  let round = 0
  while (deck.slides.length < 500) {
    for (const [n, d] of docs.entries()) {
      for (const slide of d.slides) {
        deck.slides.push({
          ...slide,
          id: sources[n] + '-' + round + '-' + slide.id,
          background: slide.background ?? d.background,
          layers: slide.layers.map((l) => (l.type === 'text' ? { ...l, color: l.color ?? d.foreground } : l)),
        })
      }
    }
    round++
  }
  deck.slides.length = 500
  await store.create(deck.title, {
    id: 'mixed',
    data: deck,
    populate: async (dir) => {
      for (const id of sources.filter((id) => id !== 'grid'))
        await cp(join(store.folder(id), 'assets'), dir, { recursive: true })
    },
  })
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /too many active|context lost|exceeded|shader error/i.test(msg.text()))
      errors.push(msg.text().slice(0, 120))
  })
  const session = await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  await page.goto(f.base + '/#/mixed/1')
  await page.waitForSelector('.sheet[data-world="ready"]')
  const start = performance.now()
  let rendered = 0
  let max = 0
  for (let i = 0; i < 500; i += 25) {
    const chunk = deck.slides.slice(i, i + 25).map((slide) => !!slide.world)
    const stats = await page.evaluate(
      async ({ i, chunk }) => {
        const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
        const sheet = document.querySelector<HTMLElement>('.active-slide')!
        let worlds = 0
        let peak = 0
        for (let j = 0; j < chunk.length; j++) {
          if (i + j > 0) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
          assertNav()
          const deadline = performance.now() + 9000
          if (chunk[j]) {
            while (sheet.dataset.world === 'loading' && performance.now() < deadline) await frame()
            if (sheet.dataset.world !== 'ready') throw Error('3D failed on page ' + (i + j + 1))
            worlds++
          }
          await frame()
          const mounted = sheet.querySelectorAll('canvas').length
          peak = Math.max(peak, mounted)
          if (mounted !== Number(chunk[j])) throw Error('Unexpected canvases: ' + mounted)
          function assertNav() {
            if (Number(sheet.dataset.index) !== i + j) throw Error('Navigation failed at ' + (i + j + 1))
          }
        }
        await new Promise((r) => setTimeout(r, 160))
        return { worlds, peak }
      },
      { i, chunk },
    )
    rendered += stats.worlds
    max = Math.max(max, stats.peak)
    if ((i + 25) % 100 === 0) {
      const { metrics } = await session.send('Performance.getMetrics')
      const memory = (metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0) / 1048576
      console.log(i + 25, 'pages /', rendered, '3D /', memory.toFixed(1), 'MiB JS heap')
    }
  }
  console.log('Elapsed', Math.round(performance.now() - start), 'ms / max simultaneous canvases', max)
  assert.equal(rendered, deck.slides.filter((s) => s.world).length)
  assert.equal(max, 1)
  assert.deepEqual(f.errors, [])
  assert.deepEqual(errors.slice(0, 5), [])
} finally {
  await f.close()
}
