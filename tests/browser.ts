import { join } from 'node:path'
import assert from 'node:assert/strict'
import { sample } from './samples.ts'
import { readFile, writeFile } from 'node:fs/promises'
import type { Page } from 'playwright'
import { assertPDF, fixture } from './fixture.ts'
import { checkNavigation } from './navigation.ts'
import { checkNoteEditor } from './note-editor.ts'

// Run on an interior slide, where a click on either side used to change pages.
async function checkSlideSelection(page: Page) {
  const slide = page.locator('.active-slide')
  await page.waitForFunction(
    () => !document.querySelector('.active-slide')?.getAnimations({ subtree: true }).length,
  )
  const index = await slide.getAttribute('data-index')
  const step = await slide.getAttribute('data-step')
  const box = (await slide.boundingBox())!
  for (const side of [0.02, 0.98]) {
    await page.mouse.click(box.x + box.width * side, box.y + box.height / 2)
    assert.equal(await slide.getAttribute('data-index'), index)
  }
  const title = slide.locator('[data-id="title"]')
  const { left, right, y, text } = await title.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rect = range.getBoundingClientRect()
    return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2, text: el.textContent }
  })
  await page.mouse.move(left + 1, y)
  await page.mouse.down()
  await page.mouse.move(right - 1, y, { steps: 8 })
  await page.mouse.up()
  assert.equal(await slide.getAttribute('data-index'), index)
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), text)
  await page.mouse.click(box.x + box.width * 0.98, box.y + box.height / 2)
  await page.mouse.dblclick(left + 8, y)
  assert.equal(await slide.getAttribute('data-index'), index)
  assert.ok(await page.evaluate(() => window.getSelection()?.toString().length))
  await page.mouse.click(box.x + box.width * 0.98, box.y + box.height / 2)
  assert.equal(await slide.getAttribute('data-step'), step)
}

process.env.AMAROAD_HEADLESS = process.env.AMAROAD_TEST_DISPLAY === '1' ? '0' : '1'
const f = await fixture()
const { page: p, base, store, api } = f
const key = (k: string) => p.keyboard.press(k)
const go = async (n: number) =>
  p.waitForFunction(
    (n) => document.querySelector('.active-slide')?.getAttribute('data-index') === String(n - 1),
    n,
  )
const button = (label: string) => p.getByRole('button', { name: label, exact: true })
const menu = (label: string) => p.getByRole('menuitem', { name: label, exact: true })
try {
  for (const id of ['saturn', 'grid', 'flux', 'architecture']) await sample(store, id)
  const bad = await fetch(base + '/api/decks', {
    method: 'POST',
    headers: { origin: 'https://outside.example', 'Content-Type': 'application/json', 'X-Amaroad': '1' },
    body: '{"title":"foreign"}',
  })
  assert.equal(bad.status, 403)
  await p.goto(base)
  await p.waitForSelector('.card-link')
  assert.equal(await p.locator('.card-link').count(), 4)
  const samples = p.getByRole('img', { name: '公開（サンプル）', exact: true })
  const privateDecks = p.getByRole('img', { name: '非公開（サンプル以外）', exact: true })
  assert.equal(await samples.count(), 4)
  await button('リスト表示').click()
  assert.ok(await p.locator('.gallery.rows').isVisible())
  assert.equal(await samples.count(), 4)
  await button('グリッド表示').click()
  await key('Control+k')
  await p.keyboard.type('grid')
  assert.equal(await p.locator('.card-link').count(), 1)
  await p
    .locator('.search input')
    .dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
  assert.equal(new URL(p.url()).hash, '')
  // A fullscreen Chrome window can still show the ordinary player controls.
  await p.evaluate(() => {
    const media = window.matchMedia.bind(window)
    window.matchMedia = (query) => media(query === '(display-mode: fullscreen)' ? 'all' : query)
  })
  await key('Enter')
  await go(1)
  const strip = p.locator('.filmstrip')
  const grip = strip.locator('.film-grip')
  const pageThumb = (n: number) => strip.locator('.film-item[data-page="' + n + '"]')
  assert.ok(await strip.isVisible(), 'Browser fullscreen must keep the filmstrip visible')
  assert.ok(await button('サムネイル一覧を隠す').isVisible())
  assert.equal(await strip.locator('.film-item').count(), 5)
  assert.equal(await pageThumb(1).getAttribute('aria-current'), 'page')
  const image = pageThumb(3).locator('.cover')
  const w = (await image.boundingBox())!.width
  await pageThumb(3).hover()
  await p.waitForFunction(
    (w) => document.querySelector('.film-item[data-page="3"] .cover')!.getBoundingClientRect().width > w + 2,
    w,
  )
  await pageThumb(3).click()
  await go(3)
  await key('Space')
  await go(4)
  await pageThumb(4).focus()
  await key('Home')
  assert.ok(await pageThumb(1).evaluate((el) => el === document.activeElement))
  await go(4)
  await key('Enter')
  await go(1)
  const box = (await grip.boundingBox())!
  const start = (await strip.boundingBox())!.height
  await p.mouse.move(box.x + box.width / 2, box.y + 5)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2, box.y - 26, { steps: 5 })
  await p.mouse.up()
  const resized = (await strip.boundingBox())!.height
  assert.ok(resized > start + 26)
  const initialWidth = (await p.locator('.active-slide').boundingBox())!.width
  await button('サムネイル一覧を隠す').click()
  assert.ok(await strip.isHidden())
  assert.equal(await strip.locator('.film-item').count(), 0)
  assert.ok((await p.locator('.active-slide').boundingBox())!.width > initialWidth)
  await p.reload()
  await go(1)
  assert.ok(await strip.isHidden())
  await button('サムネイル一覧を表示').click()
  assert.equal((await strip.boundingBox())!.height, resized)
  await grip.dblclick()
  assert.equal((await strip.boundingBox())!.height, start)
  await grip.focus()
  await key('ArrowUp')
  await go(1)
  assert.ok((await strip.boundingBox())!.height > start)
  await key('Enter')
  assert.equal((await strip.boundingBox())!.height, start)
  await grip.blur()
  console.log('PASS filmstrip navigation, resizing, collapse, restore and keyboard controls')
  const first = p.locator('.active-slide [data-id="tile-0"]')
  const saved = await first.elementHandle()
  await key('ArrowRight')
  await go(2)
  assert.ok(await saved!.evaluate((el) => el.isConnected))
  assert.ok(await first.evaluate((el) => !!el.getAnimations().length))
  await key('ArrowLeft')
  await go(1)
  await key('End')
  await go(5)
  await key('g')
  await p.locator('.page-input').fill('２')
  await p.locator('.page-input').dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await go(5)
  await key('Enter')
  await go(2)
  await key('Control+k')
  await p.locator('.overview input').fill('一つだけ')
  await key('Enter')
  await go(5)
  await p.goto(base + '/#/grid')
  await go(1)
  await key('End')
  await go(5)
  assert.equal(new URL(p.url()).hash, '#/grid/5')
  await p.reload()
  await go(5)
  await button('前のスライド').click()
  await go(4)
  await key('Space')
  await go(5)
  await key('o')
  assert.equal(await p.locator('dialog[open] input').inputValue(), '')
  await p.locator('dialog[open] input').fill('2')
  await key('Enter')
  await go(2)
  await key('Space')
  await go(3)
  await p.locator('.pager button').first().focus()
  await key('Space')
  await go(2)
  await key('f')
  await p.waitForFunction(() => !!document.fullscreenElement)
  assert.ok(await strip.isHidden())
  await key('f')
  await p.waitForFunction(() => !document.fullscreenElement)
  await strip.waitFor()
  assert.equal(await pageThumb(2).getAttribute('aria-current'), 'page')
  await key('Escape')
  await button('新規作成').click()
  await p.getByLabel('タイトル', { exact: true }).fill('検証 <script>')
  await p.locator('.theme.dark').click()
  await button('作成').click()
  await go(1)
  const id = p.url().split('#/')[1].split('/')[0]
  assert.ok((await store.read(id)).deck.title === '検証 <script>')
  assert.equal(await p.locator('.layer').textContent(), '検証 <script>')
  assert.ok(await strip.isHidden())
  assert.ok(await p.locator('.film-toggle').isHidden())
  await p.reload()
  await go(1)
  await p.locator('.more').click()
  await menu('名前を変更').click()
  await p.getByLabel('タイトル', { exact: true }).fill('検証資料')
  await button('保存').click()
  await p.waitForFunction(() => document.title.startsWith('検証資料'))
  await key('Escape')
  await button('「検証資料」の操作').click()
  await menu('複製').click()
  await button('複製').click()
  await button('「検証資料 のコピー」の操作').click()
  await menu('ゴミ箱に移動').click()
  await button('移動').click()
  await p.waitForFunction(() => document.querySelectorAll('.card-link').length === 5)
  await button('元に戻す').click()
  await p.waitForFunction(() => document.querySelectorAll('.card-link').length === 6)
  assert.equal(await samples.count(), 4)
  assert.equal(await privateDecks.count(), 2)
  console.log('PASS save, reload, search, navigation, interruption, fullscreen, copy and restore')
  await p.goto(base + '/#/saturn/1')
  await go(1)
  await p.waitForSelector('.active-slide canvas')
  await key('ArrowRight')
  await go(2)
  await key('ArrowLeft')
  await go(1)
  assert.equal(await p.locator('.active-slide canvas').count(), 1)
  await p.goto(base + '/#/flux/1')
  await p.waitForSelector('.active-slide canvas')
  await p.waitForFunction(
    () => document.title.includes('Flux') && document.querySelector('.active-slide canvas'),
  )
  await key('End')
  await go(4)
  await p.waitForTimeout(1600)
  assert.equal(await p.locator('.active-slide canvas').count(), 1)
  console.log('PASS sequential C++/Wasm and Three.js rendering')
  await p.goto(base + '/#/architecture/1')
  await p.waitForFunction(() => document.title.startsWith('光と余白'))
  const file = join(store.folder('architecture'), 'deck.json')
  const source = await readFile(file, 'utf8')
  await writeFile(file, '{')
  await p.waitForSelector('.toast:has-text("最後に読み込めた")')
  assert.equal(await p.locator('.active-slide').count(), 1)
  await writeFile(file, source.replace('光と余白の建築', 'ライブ更新'))
  await p.waitForFunction(() => document.title.startsWith('ライブ更新'))
  await key('ArrowRight')
  await go(2)
  await checkSlideSelection(p)
  const req = p.waitForResponse((res) => res.url().endsWith('/present'), { timeout: 30000 })
  await button('プレゼン').click()
  const { key: session, automatic } = await (await req).json()
  assert.equal(automatic, true, 'Projection must launch automatically')
  const job = api.jobs.get(session)
  const q = job.projection!.pages()[0]
  assert.equal(
    await q.evaluate(() => !!document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches),
    true,
  )
  if (process.env.AMAROAD_TEST_DISPLAY === '1') {
    await q.waitForFunction(
      () =>
        matchMedia('(display-mode: fullscreen)').matches &&
        Math.abs(innerWidth - screen.width) <= 2 &&
        Math.abs(innerHeight - screen.height) < 80,
      undefined,
      { timeout: 5000 },
    )
  }
  console.log(
    'Projection',
    await q.evaluate(() => ({
      nativeFullscreen: matchMedia('(display-mode: fullscreen)').matches,
      width: innerWidth,
      height: innerHeight,
      screen: [screen.width, screen.height],
    })),
  )
  assert.equal(await q.locator('nav:visible,button:visible').count(), 0)
  await button('投影を終了').waitFor()
  await checkSlideSelection(q)
  assert.equal(job.index, 1)
  console.log('PASS select text without navigating in the player and the presentation window')
  await writeFile(file, source.replace('光と余白の建築', '発表中の編集'))
  const asset = await store.asset('architecture', 'architecture.svg')
  const originalImage = await readFile(asset)
  await writeFile(asset, 'changed')
  await p.waitForTimeout(600)
  assert.ok((await p.title()).startsWith('ライブ更新'))
  assert.equal(
    await q
      .locator('.active-slide img')
      .first()
      .evaluate((el: HTMLImageElement) => el.naturalWidth > 1),
    true,
  )
  // Deliver a newer desk jump after the other screen already moved to the end.
  let release!: () => void
  const barrier = new Promise<void>((resolve) => {
    release = resolve
  })
  await p.route(
    '**/jump',
    async (route) => {
      await barrier
      await route.continue()
    },
    { times: 1 },
  )
  const pending = p.waitForRequest('**/jump')
  await key('ArrowRight')
  await pending
  const ack = q.waitForResponse('**/jump')
  await q.keyboard.press('End')
  await ack
  assert.equal(job.index, 3)
  release()
  await q.waitForSelector('.active-slide[data-index="2"]')
  await go(3)
  assert.equal(job.index, 2)
  await q.keyboard.press('End')
  await go(4)
  await writeFile(asset, originalImage)
  if (process.env.AMAROAD_TEST_DISPLAY === '1') await button('投影を終了').click()
  else
    await q.keyboard.down('Escape').catch((e) => {
      if (!q.isClosed()) throw e
    })
  await p.waitForFunction(() => document.title.startsWith('発表中の編集'))
  assert.equal(await p.locator('.active-slide').getAttribute('data-index'), '3')
  console.log('PASS live reload, fullscreen presentation, two-way sync and frozen assets')
  console.log('PDF bytes', await assertPDF(p, join(f.work, 'test.pdf'), 4))
  const staged = await store.create('段階表示の確認', {
    id: 'builds',
    data: {
      version: 1,
      title: '段階表示の確認',
      duration: 130,
      slides: [
        { layers: [{ type: 'text', id: 'intro', text: '表紙', x: 150, y: 150, size: 72, w: 700 }] },
        {
          id: 'plan',
          layers: ['title', 'first', 'second', 'third'].map((id, i) => ({
            type: 'text',
            id,
            text: ['題名', '提案', '検証', '結論'][i],
            x: 180,
            y: 100 + i * 180,
            w: 820,
            size: 56,
          })),
          steps: [
            { layers: ['first'], view: { x: 170, y: 0, scale: 1.05 } },
            { layers: ['second'] },
            { layers: ['third'] },
          ],
        },
        { layers: [{ type: 'text', id: 'last', text: '次の話題', x: 160, y: 130, w: 720, size: 72 }] },
      ],
    },
  })
  const at = (tab: Page, index: number, step: number) =>
    tab.waitForSelector('.active-slide[data-index="' + index + '"][data-step="' + step + '"]')
  await p.goto(base + '/#/builds/2')
  await at(p, 1, 0)
  assert.equal(await p.locator('.active-slide .text').count(), 2)
  assert.equal(await p.locator('.step-progress i.shown').count(), 1)
  assert.equal(await strip.locator('.film-item').count(), 3)
  assert.equal(await pageThumb(2).locator('.text').count(), 4)
  const thumb = await pageThumb(2).elementHandle()
  const fixed = await p.locator('.active-slide [data-id="title"]').elementHandle()
  await key('ArrowRight')
  await at(p, 1, 1)
  assert.equal(await p.locator('.active-slide .text').count(), 3)
  assert.equal(await p.locator('.step-progress i.shown').count(), 2)
  assert.equal(await p.locator('.page-input').inputValue(), '2')
  assert.equal(await fixed!.evaluate((el) => el.isConnected), true)
  assert.ok(await thumb!.evaluate((el) => el.isConnected))
  assert.ok(await p.locator('.active-slide [data-id="second"]').evaluate((el) => !!el.getAnimations().length))
  assert.equal(new URL(p.url()).hash, '#/builds/2/2')
  await p.reload()
  await at(p, 1, 1)
  await checkSlideSelection(p)
  await key('Control+a')
  await at(p, 1, 1)
  await p.evaluate(() => window.getSelection()?.removeAllRanges())
  await key('Shift+ArrowRight')
  await at(p, 2, 0)
  await key('ArrowLeft')
  await at(p, 1, 2)
  await key('ArrowLeft')
  await at(p, 1, 1)
  await key('ArrowRight')
  await key('ArrowLeft')
  await key('ArrowLeft')
  await at(p, 1, 0)
  await p.waitForFunction(() => !document.querySelector('[data-outgoing]'))
  assert.equal(await p.locator('.active-slide .text').count(), 2)
  await key('a')
  await at(p, 1, 2)
  await key('ArrowRight')
  await at(p, 2, 0)
  await key('Shift+ArrowLeft')
  await at(p, 1, 0)
  await button('次の表示').click()
  await at(p, 1, 1)
  const notes = button('講師メモ')
  const noteFile = join(store.folder('builds'), 'speaker-notes.json')
  const currentNote = p.locator('.note-entry[aria-current="step"]')
  const privateText = 'この部分は講師専用'
  assert.equal(await notes.count(), 0)
  await writeFile(
    noteFile,
    JSON.stringify([
      { slideId: 'plan', step: 1, text: '最初の問いかけ' },
      { slideId: 'plan', step: 2, text: '**' + privateText + '**\n<b>タグはそのまま</b>' },
      { slideId: 'plan', step: 3, text: 'まとめ' },
    ]),
  )
  await notes.click()
  await currentNote.waitFor()
  assert.equal(await currentNote.locator('strong').textContent(), privateText)
  assert.equal(await currentNote.locator('b').count(), 0)
  assert.ok((await currentNote.innerText()).includes('<b>タグはそのまま</b>'))
  assert.equal(await notes.getAttribute('aria-expanded'), 'true')
  assert.equal(await p.locator('.active-slide').getByText(privateText).count(), 0)
  await assertPDF(p, join(f.work, 'builds.pdf'), 3)
  await at(p, 1, 1)
  const opening = p.waitForResponse('**/present')
  await button('プレゼン').click()
  const launched = await (await opening).json()
  const showing = api.jobs.get(launched.key)
  const projected = showing.projection!.pages()[0]
  await at(projected, 1, 1)
  assert.equal(await projected.locator('.speaker-notes,.notes-toggle').count(), 0)
  assert.doesNotMatch(await (await fetch(base + '/api/jobs/' + launched.key)).text(), /この部分は講師専用/)
  assert.equal(await currentNote.locator('strong').textContent(), privateText)
  await checkSlideSelection(projected)
  assert.equal(await projected.locator('.step-progress,nav:visible').count(), 0)
  const invalid = await fetch(base + '/api/jobs/' + launched.key + '/jump', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Amaroad': '1' },
    body: JSON.stringify({ index: 1, step: 3 }),
  })
  assert.equal(invalid.status, 400)
  assert.equal(showing.step, 1)
  await projected.keyboard.press('ArrowLeft')
  await at(p, 1, 0)
  assert.match(await currentNote.innerText(), /最初の問いかけ/)
  await key('Escape')
  assert.equal(await notes.getAttribute('aria-expanded'), 'false')
  assert.ok(await button('投影を終了').isVisible())
  await key('ArrowRight')
  await at(projected, 1, 1)
  await projected.keyboard.press('Space')
  await at(p, 1, 2)
  await key('ArrowRight')
  await at(projected, 2, 0)
  await key('ArrowLeft')
  await at(projected, 1, 2)
  assert.equal(showing.step, 2)
  assert.ok(await strip.isVisible())
  assert.equal(await projected.locator('.filmstrip').count(), 0)
  await pageThumb(1).click()
  await at(projected, 0, 0)
  await pageThumb(2).click()
  await at(projected, 1, 0)
  await key('o')
  await p.waitForSelector('.overview .page-card')
  await projected.keyboard.press('Shift+ArrowRight')
  await at(p, 2, 0)
  assert.ok(await p.locator('.page-card[data-page="3"][aria-current]').isVisible())
  await key('Escape')
  await key('g')
  await p.locator('.page-input').fill('1')
  await projected.keyboard.press('ArrowLeft')
  await at(p, 1, 2)
  assert.equal(await p.locator('.page-input').inputValue(), '1')
  await key('Escape')
  await button('投影を終了').click()
  await button('プレゼン').waitFor()
  await at(p, 1, 2)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await key('ArrowLeft')
  await at(p, 1, 1)
  assert.equal(
    await p.locator('.active-slide').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
  )
  const shorter = structuredClone(staged.deck)
  await writeFile(noteFile, '[]')
  await notes.waitFor({ state: 'detached' })
  delete shorter.slides[1].steps
  await writeFile(join(store.folder('builds'), 'deck.json'), JSON.stringify(shorter))
  await at(p, 1, 0)
  assert.equal(await p.locator('.active-slide .text').count(), 4)
  assert.ok(await p.locator('.step-progress').isHidden())
  console.log('PASS builds, rapid navigation, selection, step URLs, PDF, sync, reduced motion and recovery')
  await p.setViewportSize({ width: 320, height: 690 })
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320)
  await button('ライブラリに戻る').click()
  await p.waitForSelector('.card-link')
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320)
  await checkNavigation(p, base, store)
  await checkNoteEditor(p, base, store)
  assert.deepEqual(f.errors, [])
  console.log('PASS 16:9 PDF, 320px, no uncaught errors')
} catch (e) {
  console.error(
    p.url(),
    f.errors,
    await p
      .locator('body')
      .innerText()
      .catch(() => '-'),
  )
  throw e
} finally {
  await f.close()
}
