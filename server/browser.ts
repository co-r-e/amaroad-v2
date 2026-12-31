import { messages, language } from './i18n.ts'
import type { Browser, BrowserContext, Page } from 'playwright'
import { Problem } from './store.ts'

async function installed<T>(launch: (choice: { channel?: string; executablePath?: string }) => Promise<T>) {
  if (process.env.AMAROAD_CHROME) return launch({ executablePath: process.env.AMAROAD_CHROME })
  for (const choice of [{ channel: 'chrome' }, {}, { channel: 'msedge' }]) {
    try {
      return await launch(choice)
    } catch {
      /* Try the next installed browser. */
    }
  }
  throw new Problem(messages().chrome, 503)
}

export async function openBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright')
  return installed((choice) =>
    chromium.launch({
      ...choice,
      headless: true,
      chromiumSandbox: process.platform === 'darwin',
      timeout: 15000,
    }),
  )
}

async function projectionContext(url: string): Promise<BrowserContext> {
  const { chromium } = await import('playwright')
  if (process.env.AMAROAD_HEADLESS === '1') {
    const browser = await openBrowser()
    try {
      const context = await browser.newContext()
      context.on('close', () => void browser.close())
      const page = await context.newPage()
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      return context
    } catch (e) {
      await browser.close()
      throw e
    }
  }
  // Empty userDataDir creates a temporary profile. App mode avoids tabs, the address bar,
  // and the difference between page-level and native macOS fullscreen.
  return installed((choice) =>
    chromium.launchPersistentContext('', {
      ...choice,
      headless: false,
      viewport: null,
      chromiumSandbox: true,
      timeout: 15000,
      ignoreDefaultArgs: [
        '--enable-automation',
        'about:blank',
        '--unsafely-disable-devtools-self-xss-warnings',
        '--enable-unsafe-swiftshader',
      ],
      args: ['--app=' + url, '--start-fullscreen'],
    }),
  )
}

// Executed in the projection window. The Fullscreen API may succeed while the
// native window remains its original size, for example on a locked macOS display.
export function fillsDisplay() {
  const width = screen.availWidth || screen.width
  const height = screen.availHeight || screen.height
  return (
    (matchMedia('(display-mode: fullscreen)').matches || !!document.fullscreenElement) &&
    width > 0 &&
    height > 0 &&
    innerWidth >= width - 2 &&
    innerHeight >= height - 2
  )
}

export async function project(base: string, key: string, closed: () => void) {
  const url = base + '/?stage=' + key + '&auto&lang=' + language()
  const context = await projectionContext(url)
  try {
    const page =
      context.pages().find((p) => p.url() === url) ??
      context.pages()[0] ??
      (await context.waitForEvent('page', { timeout: 6000 }))
    page.setDefaultTimeout(12000)
    if (page.url() === 'about:blank') await page.goto(url)
    await page.locator('[data-project]').waitFor({ state: 'attached' })
    if (process.env.AMAROAD_HEADLESS !== '1') {
      await page.waitForFunction(fillsDisplay, undefined, { timeout: 2300 }).catch(() => {})
    }
    if (!(await page.evaluate(fillsDisplay))) {
      const enter = page.locator('[data-project]')
      if (await enter.isVisible()) await enter.click({ timeout: 2500 })
      await page.waitForFunction(fillsDisplay, undefined, { timeout: 3500 }).catch(() => {
        throw new Error(messages().fullscreen)
      })
    }
    page.on('close', closed)
    page.on('crash', closed)
    context.on('close', closed)
    return context
  } catch (e) {
    await context.close()
    throw e
  }
}

export async function renderPage(browser: Browser, base: string, key: string) {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 900 },
    locale: 'ja-JP',
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    colorScheme: 'light',
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/?render=' + key + '&lang=' + language(), { waitUntil: 'domcontentloaded' })
  await page
    .waitForFunction(() => !!window.renderPages, undefined, { timeout: 15000 })
    .catch(() => {
      throw new Error(errors.join(' / ') || messages().render)
    })
  return page
}

export function renderBatch(
  page: Page,
  indices: number[],
  live = false,
  options: { step?: number; checkSteps?: boolean } = {},
) {
  return page.evaluate(({ indices, live, options }) => window.renderPages!(indices, live, options), {
    indices,
    live,
    options,
  })
}

export async function pdf(
  page: Page,
  count: number,
  title: string,
  progress?: (value: number, issues: string[]) => void,
) {
  // Bound the print DOM even for hundreds of pages. Retain actual HTML text in the PDF.
  const batchSize = 20
  const merged = count > batchSize ? await (await import('./merge.ts')).merger(title) : null
  for (let start = 0; start < count; start += batchSize) {
    const indices = Array.from({ length: Math.min(count - start, batchSize) }, (_, j) => start + j)
    const issues = await renderBatch(page, indices)
    const bytes = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: false,
    })
    progress?.(start + indices.length, issues)
    if (!merged) return bytes
    await merged.append(bytes, indices.length)
  }
  if (!merged) throw new Error(messages().noSlides)
  return merged.save()
}
