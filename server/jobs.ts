import { messages } from './i18n.ts'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { ServerResponse } from 'node:http'
import type { Browser, BrowserContext } from 'playwright'
import type { DocumentData } from '../shared/schema.ts'
import { validCursor } from '../shared/navigation.ts'
import { Problem, type Store } from './store.ts'
import { openBrowser, pdf, project, renderPage } from './browser.ts'

export function events(res: ServerResponse, subscribers: Set<ServerResponse>) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })
  res.write(': ready\n\n')
  subscribers.add(res)
  res.on('close', () => subscribers.delete(res))
}
export function send(subscribers: Set<ServerResponse>, event: unknown) {
  for (const res of subscribers) res.write('data: ' + JSON.stringify(event) + '\n\n')
}

export class Job {
  readonly key = randomUUID()
  readonly clients = new Set<ServerResponse>()
  readonly data: DocumentData
  readonly assets: string
  index: number
  step: number
  private serial = 0
  get position() {
    return { index: this.index, step: this.step, serial: this.serial }
  }
  browser?: Browser
  projection?: BrowserContext
  private closing?: Promise<void>
  private manual = false
  private stages = 0
  private release: () => void
  private timeout?: NodeJS.Timeout
  constructor(data: DocumentData, index: number, assets: string, release: () => void, step = 0) {
    this.data = data
    this.index = index
    this.step = step
    this.assets = assets
    this.release = release
  }
  async present(base: string) {
    try {
      const projection = await project(base, this.key, () => void this.close())
      if (this.closing) {
        await projection.close()
        throw new Problem(messages().ended, 410)
      }
      this.projection = projection
      return true
    } catch (error) {
      if (this.closing) throw error
      console.warn(
        'Could not start the presentation browser.',
        error instanceof Error ? error.message : error,
      )
      // Allow a manually opened stage while avoiding orphaned snapshots.
      this.manual = true
      this.expire(120000)
      return false
    }
  }
  private expire(ms: number) {
    clearTimeout(this.timeout)
    if (!this.closing && this.stages === 0) this.timeout = setTimeout(() => void this.close(), ms).unref()
  }
  subscribe(res: ServerResponse, stage: boolean) {
    if (stage) {
      clearTimeout(this.timeout)
      this.stages++
    }
    events(res, this.clients)
    res.write('data: ' + JSON.stringify(this.position) + '\n\n')
    res.on('close', () => {
      if (stage) {
        this.stages--
        if (this.manual) this.expire(15000)
      }
    })
  }
  jump(index: number, source: string, step = 0) {
    if (!validCursor(this.data.deck.slides, index, step)) throw new Problem(messages().cursor)
    this.index = index
    this.step = step
    this.serial++
    send(this.clients, { ...this.position, source })
    return this.position
  }
  async print(base: string, progress: (done: number) => void) {
    const browser = await openBrowser()
    if (this.closing) {
      await browser.close()
      throw new Problem(messages().canceled, 409)
    }
    this.browser = browser
    const page = await renderPage(this.browser, base, this.key)
    return await pdf(page, this.data.deck.slides.length, this.data.deck.title, progress)
  }
  close() {
    return (this.closing ??= this.cleanup())
  }
  private async cleanup() {
    clearTimeout(this.timeout)
    this.release()
    send(this.clients, { end: true })
    for (const res of this.clients) res.end()
    await this.projection?.close().catch(() => {})
    await this.browser?.close().catch(() => {})
    await rm(this.assets, { recursive: true, force: true })
  }
}

export class Jobs {
  private jobs = new Map<string, Job>()
  private store: Store
  constructor(store: Store) {
    this.store = store
  }
  async open(data: DocumentData, index = 0, selected?: ReadonlySet<string>, signal?: AbortSignal, step = 0) {
    if (!validCursor(data.deck.slides, index, step)) throw new Problem(messages().cursor)
    const assets = await mkdtemp(join(tmpdir(), 'amaroad2-'))
    const job = new Job(data, index, assets, () => this.jobs.delete(job.key), step)
    try {
      await this.store.snapshot(data, assets, selected, signal)
      signal?.throwIfAborted()
      this.jobs.set(job.key, job)
      signal?.addEventListener('abort', () => void job.close(), { once: true })
      return job
    } catch (e) {
      await job.close()
      throw e
    }
  }
  get(key: string) {
    const job = this.jobs.get(key)
    if (!job) throw new Problem(messages().expired, 404)
    return job
  }
  async close() {
    await Promise.all(Array.from(this.jobs.values(), (job) => job.close()))
  }
}
