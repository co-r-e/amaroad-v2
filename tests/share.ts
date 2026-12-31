import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyDeck } from '../shared/deck.ts'
import { fixture } from './fixture.ts'

// Routine E2E runs use the real public viewer over loopback. Only an explicit
// smoke test opens a Quick Tunnel, always with this disposable sample.
const live = process.env.AMAROAD_TEST_TUNNEL === '1'
let failOnce = true
const f = await fixture(
  live
    ? undefined
    : (origin, signal, ready) => {
        if (failOnce) {
          failOnce = false
          return Promise.reject(new Error('テスト用の接続エラー'))
        }
        ready(origin)
        return new Promise<void>((done) => signal.addEventListener('abort', () => done(), { once: true }))
      },
)
const { store, page, api, base } = f
const button = (name: string) => page.getByRole('button', { name, exact: true })
const post = (path: string, data: unknown, method = 'POST', origin = base) =>
  fetch(base + '/api/' + path, {
    headers: { 'X-Amaroad': '1', 'Content-Type': 'application/json', origin },
    method,
    body: JSON.stringify(data),
  })
try {
  const data = emptyDeck('共有テスト')
  const image =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20"/></svg>'
  const file = 'test 画像.svg'
  data.slides[0].layers.push({ type: 'image', x: 24, y: 24, w: 40, h: 40, src: file })
  data.slides.push({ layers: [{ type: 'text', text: '2', x: 100, y: 100, w: 200, size: 48 }] })
  const doc = await store.create(data.title, {
    id: 'sample',
    data,
    async populate(folder) {
      await writeFile(join(folder, file), image)
      await writeFile(join(folder, 'unused.svg'), 'not shared')
    },
  })
  const privateText = '講師の手元にだけ表示'
  const privateURL = 'https://example.org/only-for-the-speaker'
  await writeFile(
    join(store.folder(doc.id), 'speaker-notes.json'),
    JSON.stringify([{ slideId: doc.deck.slides[0].id, text: `[${privateText}](${privateURL})` }]),
  )
  const other = await store.create('非共有', { id: 'other' })
  const path = 'decks/sample/share'
  const payload = { revision: doc.revision }
  assert.equal((await post(path, payload, 'POST', 'https://outside.example')).status, 403)
  assert.equal((await post(path, { revision: 'stale' })).status, 409)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copy', text) },
    })
  })
  await page.goto(base + '/#/sample/1')
  await button('講師メモ').click()
  assert.equal(await page.getByRole('link', { name: privateText }).getAttribute('href'), privateURL)
  await button('講師メモを閉じる').click()
  await button('共有').click()
  if (!live) {
    await button('共有を開始').click()
    await page.getByText('テスト用の接続エラー').waitFor()
    assert.equal(await page.getByLabel('共有リンク').isVisible(), false)
  }
  await button('共有を開始').click()
  const link = page.getByLabel('共有リンク')
  if (live)
    await page
      .locator('.share-dialog input:visible, .share-dialog .error:not(:empty)')
      .waitFor({ timeout: 17 * 60_000 })
  else await link.waitFor()
  assert.equal(await page.locator('.share-dialog .error').textContent(), '')
  const url = await link.inputValue()
  if (live) assert.match(url, /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/)
  await page.waitForFunction((value) => sessionStorage.getItem('copy') === value, url)
  await page.reload()
  await button('共有中').click()
  assert.equal(await link.inputValue(), url)
  assert.equal((await post('decks/other/share', { revision: other.revision })).status, 409)
  assert.equal((await post('tunnel', { key: 'stale' }, 'DELETE')).status, 409)
  await store.rename(doc.id, '編集後', doc.revision)
  await writeFile(await store.asset(doc.id, file), 'changed')
  const asset = '/api/decks/sample/assets/' + encodeURIComponent(file)
  const guest = await page.context().newPage()
  guest.on('pageerror', (e) => f.errors.push(e.message))
  const requests: string[] = []
  guest.on('request', (req) => requests.push(new URL(req.url()).pathname))
  await guest.goto(url)
  await guest.waitForSelector('.active-slide')
  assert.equal(await guest.locator('h1').textContent(), data.title)
  await guest.locator('.active-slide img').evaluate((el) => (el as HTMLImageElement).decode())
  assert.equal(
    await guest.locator('.more, .share, .save, .project, .library, .notes-toggle, .speaker-notes').count(),
    0,
  )
  await guest.getByRole('button', { name: '言語', exact: true }).click()
  await guest.getByRole('menuitemradio', { name: 'English' }).click()
  await guest.getByRole('button', { name: 'Next slide', exact: true }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
  await guest.keyboard.press('p')
  await guest.keyboard.press('Escape')
  await guest.keyboard.press('ArrowRight')
  await guest.waitForSelector('.active-slide[data-index="1"]')
  await guest.reload()
  await guest.getByRole('button', { name: 'Language', exact: true }).waitFor()
  await guest.waitForSelector('.active-slide[data-index="1"]')
  await guest.goto(url + '/?stage=bad#/other/1')
  await guest.waitForSelector('.active-slide[data-index="0"]')
  assert.ok(
    requests.filter((p) => p.startsWith('/api/')).every((p) => p === '/api/decks/sample' || p === asset),
  )
  const get = (path: string, init?: { method?: string; headers?: Record<string, string> }) =>
    guest.evaluate(
      async ({ path, init }) => {
        const result = await fetch(path, { ...init, signal: AbortSignal.timeout(10000) })
        return { status: result.status, text: await result.text() }
      },
      { path, init },
    )
  assert.equal(JSON.parse((await get('/api/decks/sample')).text).deck.title, data.title)
  const shared = (await get('/api/decks/sample?speakerNotes')).text
  assert.ok(!shared.includes(privateText) && !shared.includes(privateURL))
  assert.equal((await get('/api/decks/sample/speaker-notes', { method: 'PATCH' })).status, 405)
  assert.equal((await get(asset)).text, image)
  if (!live) {
    const range = await get(asset, { headers: { Range: 'bytes=0-3' } })
    assert.equal(range.status, 206)
    assert.equal(range.text, '<svg')
  }
  for (const path of [
    '/api/decks',
    '/api/decks/other',
    '/api/decks/sample/assets/unused.svg',
    '/api/decks/sample/speaker-notes.json',
    '/api/events',
    '/api/tunnel',
    '/api/jobs/1',
    '/@vite/client',
    '/main.ts',
  ]) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await get('/api/decks/sample', { method: 'DELETE' })).status, 405)
  assert.deepEqual(f.errors, [])
  await page.goto(base + '/#/')
  await button('共有中').click()
  await button('共有を停止').click()
  await button('共有中').waitFor({ state: 'hidden' })
  assert.equal(api.tunnel.state.status, 'idle')
  const stopped = await get('/').catch(() => null)
  assert.ok(!stopped || stopped.status >= 400)
  if (!live) {
    await button('「非共有」の操作').click()
    await page.getByRole('menuitem', { name: '共有', exact: true }).click()
    await button('共有を開始').click()
    await button('共有を停止').click()
    await page.locator('.share-dialog').waitFor({ state: 'hidden' })
    assert.equal(api.tunnel.state.status, 'idle')
  }
  console.log(
    'PASS share, copy, reload, isolated snapshot, guest controls, stop',
    live ? '(Cloudflare)' : '(loopback)',
  )
} finally {
  await f.close()
}
