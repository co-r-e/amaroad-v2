import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { emptyDeck } from '../shared/deck.ts'
import { fixture } from './fixture.ts'
import { fillsDisplay } from '../server/browser.ts'

const f = await fixture()
const { store, page, base } = f
try {
  // Some window managers set fullscreenElement without changing the usable size.
  for (const width of [800, 1600]) {
    const probe = await page
      .context()
      .browser()!
      .newPage({ viewport: { width, height: 900 }, screen: { width: 1600, height: 900 } })
    try {
      await probe.setContent('<button onclick="document.documentElement.requestFullscreen()">全画面</button>')
      await probe.locator('button').click()
      await probe.waitForFunction(() => !!document.fullscreenElement)
      assert.equal(await probe.evaluate(fillsDisplay), width === 1600)
    } finally {
      await probe.close()
    }
  }
  console.log('PASS projection checks viewport coverage in addition to the fullscreen flag')
  const doc = await store.create('最初のタイトル', { id: 'one' })
  const tabs = [page]
  // More than six HTTP/1 streams used to leave the next tab waiting indefinitely.
  for (let i = 0; i < 8; i++) {
    if (i > 0) tabs.push(await page.context().newPage())
    const tab = tabs[i]
    tab.on('pageerror', (error) => f.errors.push(error.message))
    await tab.goto(base + '/#/one/1', { waitUntil: 'domcontentloaded', timeout: 8000 })
    await tab.waitForSelector('.active-slide', { timeout: 5000 })
    if (i === 0) await tab.waitForLoadState('networkidle', { timeout: 5000 })
  }
  await store.rename(doc.id, '8つのタブ', doc.revision)
  await Promise.all(tabs.map((p) => p.waitForFunction(() => document.title.startsWith('8つのタブ'))))
  await Promise.all(tabs.slice(0, -1).map((tab) => tab.close()))
  const last = tabs.at(-1)!
  await last.evaluate(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
  })
  const deck = emptyDeck('再接続')
  await writeFile(join(store.folder('one'), 'deck.json'), JSON.stringify(deck))
  await last.waitForFunction(() => document.title.startsWith('再接続'))
  console.log('PASS 8 tabs open, file changes delivered to all, updates after closing first tab')

  const testDeck = emptyDeck('3Dのみ')
  testDeck.slides = Array.from({ length: 3 }, (_, i) => ({
    id: 'pose' + i,
    layers: [],
    world: {
      kind: 'object',
      model: 'sphere',
      poster: i === 1 ? 'incomplete.webp' : undefined,
      x: 800,
      y: 450,
      scale: 650,
      metalness: 0,
      roughness: 0.5,
      color: ['#264bad', '#ff000080', '#ff000000'][i],
    },
  }))
  await store.create(testDeck.title, {
    id: 'posterless',
    data: testDeck,
    populate: (dir) => writeFile(join(dir, 'incomplete.webp'), 'broken image'),
  })
  await last.keyboard.press('Escape')
  await last.waitForSelector('a[href="#/posterless/1"] img.world')
  await last.getByRole('button', { name: 'リスト表示' }).click()
  assert.ok(await last.locator('.gallery.rows').isVisible())
  await last.getByRole('button', { name: 'グリッド表示' }).click()
  await last.locator('a[href="#/posterless/1"]').click()
  await last.waitForSelector('.active-slide[data-world="ready"]')
  await last.waitForFunction(
    () =>
      document.querySelector<HTMLImageElement>('.film-item[data-page="2"] img.world')?.naturalWidth === 640,
  )
  await last.keyboard.press('Control+k')
  await last.waitForFunction(
    () =>
      [...document.querySelectorAll<HTMLImageElement>('.page-card img.world')].filter(
        (i) => i.naturalWidth > 0,
      ).length === 3,
  )
  const pixels = await last.locator('dialog img.world').evaluateAll((images) => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    return images.map((element) => {
      const img = element as HTMLImageElement
      context.clearRect(0, 0, 1, 1)
      context.drawImage(img, img.naturalWidth / 2, img.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
      return Array.from(context.getImageData(0, 0, 1, 1).data)
    })
  })
  assert.deepEqual(
    pixels.map((px) => px[3]),
    [255, 128, 0],
  )
  assert.ok(pixels[1][0] > pixels[1][2])
  assert.equal(await last.locator('canvas').count(), 1)
  console.log('PASS library, filmstrip and overview render 3D thumbnails despite missing or broken posters')
  await last.keyboard.press('Escape')
  await last.keyboard.press('Escape')
  await last.locator('a[href="#/one/1"]').click()
  await last.waitForSelector('.active-slide')
  const old = process.env.AMAROAD_CHROME
  try {
    process.env.AMAROAD_CHROME = join(f.work, 'missing-browser')
    const req = last.waitForResponse('**/present')
    await last.getByRole('button', { name: 'プレゼン', exact: true }).click()
    const { key, automatic } = await (await req).json()
    assert.equal(automatic, false)
    const provisionalEnd = await fetch(base + '/api/jobs/' + key + '/end?auto', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-amaroad': '1' },
      body: '{}',
    })
    assert.deepEqual(await provisionalEnd.json(), { end: false })
    const opened = last.waitForEvent('popup')
    await last.getByText('投影画面を開く').click()
    const stage = await opened
    await stage.getByText('全画面で投影').click()
    await stage.waitForFunction(() => !!document.fullscreenElement)
    const file = join(store.folder('one'), 'deck.json')
    await writeFile(file, '{')
    await stage.keyboard.down('Escape').catch((e) => {
      if (!stage.isClosed()) throw e
    })
    await last.waitForSelector('.toast:has-text("最後に読み込めた")')
    assert.throws(() => f.api.jobs.get(key))
    assert.ok(await last.locator('button.save').isVisible())
    assert.equal(await last.locator('.layer.text').textContent(), '再接続')
    await writeFile(file, JSON.stringify({ ...deck, title: '編集完了' }))
    await last.waitForFunction(() => document.title.startsWith('編集完了'))
    console.log('PASS manual projection after simulated launch failure; recover partial agent edit')
  } finally {
    if (old === undefined) delete process.env.AMAROAD_CHROME
    else process.env.AMAROAD_CHROME = old
  }
  assert.deepEqual(f.errors, [])
} finally {
  await f.close()
}
