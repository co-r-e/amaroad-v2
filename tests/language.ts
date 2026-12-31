import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { emptyDeck } from '../shared/deck.ts'
import { fixture } from './fixture.ts'

process.env.AMAROAD_HEADLESS = '1'
const f = await fixture()
const { page, base, store } = f
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const option = (p: Page, name: string) => p.getByRole('menuitemradio', { name, exact: true })
const switchTo = async (p: Page, lang: 'en' | 'ja') => {
  await button(p, lang === 'en' ? '言語' : 'Language').click()
  await option(p, lang === 'en' ? 'English' : '日本語').click()
  assert.equal(await p.locator('html').getAttribute('lang'), lang)
}

async function checkWidths(p: Page) {
  for (const width of [
    320, 375, 420, 460, 461, 490, 520, 540, 541, 560, 600, 641, 768, 840, 880, 940, 941, 960, 1010, 1040,
    1100, 1280,
  ]) {
    await p.setViewportSize({ width, height: 780 })
    const problem = await p.evaluate(() => {
      const controls = [
        ...document.querySelectorAll<HTMLElement>(
          '.player-bar button, .page-label, .header-inner button, .header-inner .search, .toolbar button',
        ),
      ]
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.width)
      if (document.documentElement.scrollWidth > innerWidth) return 'scroll'
      for (const [i, r] of controls.entries()) {
        if (r.left < -1 || r.right > innerWidth + 1) return 'offscreen control ' + i
        if (
          controls
            .slice(i + 1)
            .some(
              (s) =>
                r.left < s.right - 1 && r.right > s.left + 1 && r.bottom > s.top + 1 && r.top < s.bottom - 1,
            )
        )
          return 'overlapping controls at ' + i
      }
      return null
    })
    assert.equal(problem, null, `${p.url()} at ${width}px — ${problem}`)
  }
}

try {
  const data = emptyDeck('Project 海')
  data.slides.push({
    id: 'intro',
    layers: ['a', 'b'].map((id, i) => ({
      type: 'text',
      id,
      x: 90,
      y: 120 + 100 * i,
      w: 900,
      size: 58,
      text: '表示 ' + id,
    })),
    steps: [{ layers: ['a'] }, { layers: ['b'] }],
  })
  await store.create(data.title, { id: 'demo', data })
  await store.create('Another', { id: 'other' })
  await writeFile(
    join(store.folder('demo'), 'speaker-notes.json'),
    JSON.stringify([{ slideId: 'intro', step: 2, text: 'Private note' }]),
  )
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copy', text) },
    })
  })
  await page.goto(base)
  await button(page, '言語').waitFor()
  await page.evaluate(() => localStorage.setItem('am-order', '名前順'))
  await page.reload()
  const search = page.locator('.search input')
  await search.fill('Project')
  await button(page, '言語').press('Enter')
  assert.equal(await option(page, '日本語').getAttribute('aria-checked'), 'true')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  assert.ok(await button(page, 'Language').evaluate((el) => el === document.activeElement))
  assert.equal(await search.inputValue(), 'Project')
  assert.equal(await search.getAttribute('placeholder'), 'Search decks')
  assert.equal(await page.locator('.sort').innerText(), 'Name')
  assert.equal(await page.locator('.meta span').innerText(), '2 slides')
  await search.fill('')
  await page.getByText('1 slide', { exact: true }).waitFor()
  await checkWidths(page)
  await button(page, 'New deck').click()
  await page.getByLabel('Title', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.reload()
  await button(page, 'Language').waitFor()
  await button(page, 'Actions for “Project 海”').click()
  await page.getByRole('menuitem', { name: 'Copy AI instructions' }).click()
  assert.match(
    await page.evaluate(() => sessionStorage.getItem('copy')!),
    /Read .*SKILL.md.*pnpm am check demo/,
  )
  await page.getByRole('link', { name: data.title }).click()
  await button(page, 'Next slide').click()
  await button(page, 'Next step').click()
  await page.waitForSelector('.active-slide[data-index="1"][data-step="1"]')
  await button(page, 'Speaker notes').click()
  await page.getByText('Private note').waitFor()
  const slide = page.locator('.active-slide')
  await page.waitForFunction(
    () => !document.querySelector('.active-slide')!.getAnimations({ subtree: true }).length,
  )
  await page.evaluate(() => document.fonts.ready)
  const original = await slide.screenshot()
  const handle = await slide.elementHandle()
  await switchTo(page, 'ja')
  assert.ok(await handle!.evaluate((el) => el.isConnected))
  assert.ok(original.equals(await slide.screenshot()), 'Switching languages changed the rendered slide')
  assert.equal(new URL(page.url()).hash, '#/demo/2/2')
  assert.equal(await button(page, '講師メモ').getAttribute('aria-expanded'), 'true')
  await button(page, '講師メモを編集').click()
  const body = page.getByLabel('本文', { exact: true })
  await body.fill('Keep draft')
  const peer = await page.context().newPage()
  await peer.goto(base)
  await switchTo(peer, 'en')
  assert.equal(await body.inputValue(), 'Keep draft')
  await body.fill('Private note')
  await button(page, 'キャンセル').click()
  await button(page, 'Close speaker notes').click()
  await checkWidths(page)
  await button(page, 'All slides (⌘K)').click()
  await page.getByPlaceholder('Slide number or text').waitFor()
  await page.keyboard.press('Escape')
  await button(page, 'Share').click()
  await button(page, 'Start sharing').waitFor()
  await page.keyboard.press('Escape')
  const response = page.waitForResponse('**/present')
  await button(page, 'Present').click()
  const { key } = await (await response).json()
  const projection = f.api.jobs.get(key).projection!.pages()[0]
  assert.equal(await projection.title(), 'Amaroad2 — Presentation')
  await switchTo(page, 'ja')
  await button(page, '投影を終了').waitFor()
  await page.keyboard.press('ArrowLeft')
  await projection.waitForSelector('.active-slide[data-step="0"]')
  await button(page, '投影を終了').click()
  await button(page, 'プレゼン').waitFor()
  await button(peer, '言語').waitFor()
  await peer.close()

  const invalid = async (language: string, title: unknown) => {
    const response = await fetch(base + '/api/decks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Amaroad': '1', 'Accept-Language': language },
      body: JSON.stringify({ title }),
    })
    assert.equal(response.status, 400)
    return (await response.json()).error
  }
  const [en, ja, wrongEn, wrongJa] = await Promise.all([
    invalid('en', ''),
    invalid('ja', ''),
    invalid('en', 123),
    invalid('ja', 123),
  ])
  assert.match(en, /Enter a title/)
  assert.match(ja, /タイトル/)
  assert.match(wrongEn, /string/)
  assert.match(wrongJa, /[ぁ-んァ-ン]/)
  const other = await page.context().browser()!.newPage({ locale: 'en-US' })
  await other.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError')
      },
    }),
  )
  await other.goto(base)
  await switchTo(other, 'ja')
  await other.getByRole('link', { name: data.title }).click()
  await button(other, 'プレゼン').waitFor()
  await other.close()
  assert.deepEqual(f.errors, [])
  console.log(
    'PASS language detection, keyboard, persistence, concurrent requests, shared preferences, drafts, projection, layout and unchanged slides',
  )
} finally {
  await f.close()
}
