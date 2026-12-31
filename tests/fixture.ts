import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { openBrowser } from '../server/browser.ts'
import { localServer } from '../server/local.ts'
import { Store } from '../server/store.ts'
import type { quickTunnel } from '../server/tunnel.ts'

export async function fixture(connect?: typeof quickTunnel) {
  const work = await realpath(await mkdtemp(join(tmpdir(), 'amaroad2-qa-')))
  const store = new Store(join(work, 'decks'))
  await mkdir(store.root)
  const local = await localServer(store, connect)
  const browser = await openBrowser()
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, locale: 'ja-JP' })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const close = async () => {
    await browser.close()
    await local.close()
    await rm(work, { recursive: true, force: true })
  }
  return { ...local, work, store, page, errors, close }
}
export async function assertPDF(page: Page, file: string, count: number) {
  const download = page.waitForEvent('download', { timeout: 180000 })
  await page.locator('button.save').click()
  await (await download).saveAs(file)
  const input = await readFile(file)
  const doc = await PDFDocument.load(input)
  assert.equal(doc.getPageCount(), count)
  for (const p of doc.getPages()) assert.equal(p.getWidth() * 9, p.getHeight() * 16)
  return input.byteLength
}
