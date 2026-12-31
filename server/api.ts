import { messages, requestLanguage, parseOptions } from './i18n.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { z } from 'zod'
import { assetType, titleSchema } from '../shared/schema.ts'
import { noteChangeSchema } from '../shared/speaker-notes.ts'
import { Store, Problem, message } from './store.ts'
import { events, send, Jobs } from './jobs.ts'
import { media } from './media.ts'
import { Tunnel, type quickTunnel } from './tunnel.ts'

const json = (res: ServerResponse, data: unknown, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
const input = z.strictObject({
  title: titleSchema.optional(),
  dark: z.boolean().optional(),
  revision: z.string().optional(),
  key: z.string().optional(),
  index: z.number().int().optional(),
  step: z.number().int().nonnegative().optional(),
  source: z.enum(['desk', 'stage']).optional(),
})
async function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  if (req.headers['x-amaroad'] !== '1' || !req.headers['content-type']?.startsWith('application/json'))
    throw new Problem(messages().forbidden, 403)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Problem(messages().oversize, 413)
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
async function body(req: IncomingMessage) {
  return input.parse(await readBody(req, 16384), parseOptions())
}
export class API {
  readonly store: Store
  readonly jobs: Jobs
  readonly tunnel: Tunnel
  private clients = new Set<ServerResponse>()
  private unwatch?: () => void
  private printing?: AbortController
  private presenting?: AbortController
  constructor(store = new Store(), connect?: typeof quickTunnel) {
    this.store = store
    this.jobs = new Jobs(store)
    this.tunnel = new Tunnel(
      this.jobs,
      (state) => {
        for (const client of this.clients)
          client.write('event: tunnel\ndata: ' + JSON.stringify(state) + '\n\n')
      },
      connect,
    )
  }
  async start() {
    await this.store.init()
    this.unwatch = this.store.watch((ids, notesOnly) => {
      if (!notesOnly) return send(this.clients, ids)
      for (const client of this.clients)
        client.write('event: speaker-notes\ndata: ' + JSON.stringify(ids) + '\n\n')
    })
  }
  async close() {
    this.printing?.abort()
    this.presenting?.abort()
    this.unwatch?.()
    for (const c of this.clients) c.end()
    this.clients.clear()
    await this.tunnel.stop()
    await this.jobs.close()
  }
  handle = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const host = req.headers.host
    if (!host || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
      json(res, { error: 'Local access only' }, 403)
      return
    }
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    if (!req.url?.startsWith('/api/')) {
      next()
      return
    }
    const lang = /^ja\b/i.test(req.headers['accept-language'] ?? '') ? 'ja' : 'en'
    requestLanguage.run(lang, () => this.handleAPI(req, res, host))
  }
  private handleAPI(req: IncomingMessage, res: ServerResponse, host: string) {
    if (
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      (req.headers['sec-fetch-site'] && !['none', 'same-origin'].includes(req.headers['sec-fetch-site']))
    ) {
      json(res, { error: messages().sameOrigin }, 403)
      return
    }
    this.route(req, res).catch((e: unknown) => {
      if (res.destroyed) return
      if (res.headersSent) {
        res.destroy()
        return
      }
      const status =
        e instanceof Problem
          ? e.status
          : e instanceof z.ZodError || e instanceof SyntaxError || e instanceof URIError
            ? 400
            : (e as NodeJS.ErrnoException)?.code === 'ENOENT'
              ? 404
              : 500
      if (status === 500) console.error(e)
      const error = status === 404 && !(e instanceof Problem) ? messages().fileMissing : message(e)
      json(res, { error }, status)
    })
  }
  private async route(req: IncomingMessage, res: ServerResponse) {
    const base = 'http://127.0.0.1:' + req.socket.localPort
    const parts = new URL(req.url!, base)
    const [resource, id, action, ...rest] = parts.pathname
      .slice(5)
      .split('/')
      .map((s) => decodeURIComponent(s))
    const get = req.method === 'GET' || req.method === 'HEAD'
    const post = req.method === 'POST'
    if (get && resource === 'events') {
      events(res, this.clients)
      res.write('event: tunnel\ndata: ' + JSON.stringify(this.tunnel.state) + '\n\n')
      return
    }
    if (parts.pathname === '/api/tunnel') {
      if (get) return json(res, this.tunnel.state)
      if (req.method === 'DELETE') return json(res, await this.tunnel.stop((await body(req)).key ?? ''))
    }
    if (get && action === 'assets') {
      const name = rest.join('/'),
        type = assetType(name)
      if (!type) throw new Problem(messages().unsupported, 404)
      if (resource === 'decks') return media(req, res, await this.store.asset(id, name), type)
      if (resource === 'jobs') return media(req, res, join(this.jobs.get(id).assets, name), type)
    }
    if (resource === 'jobs') {
      const job = this.jobs.get(id)
      if (get && !action) return json(res, { data: job.data, ...job.position })
      if (get && action === 'events')
        return job.subscribe(res, parts.searchParams.has('stage') && !parts.searchParams.has('auto'))
      if (post) {
        const data = await body(req)
        if (action === 'jump') {
          return json(res, job.jump(data.index!, data.source ?? 'desk', data.step))
        }
        if (action === 'end') {
          // A provisional window can emit fullscreenchange during teardown.
          // Its failed launch must not tear down the manual fallback session.
          if (parts.searchParams.has('auto') && !job.projection) return json(res, { end: false })
          await job.close()
          return json(res, { end: true })
        }
      }
    }
    if (resource === 'restore' && post)
      return json(res, await this.store.restore((await body(req)).key ?? ''))
    if (resource === 'decks') {
      if (get && !id) return json(res, await this.store.list())
      if (get && !action) {
        const doc = await this.store.read(id)
        if (!parts.searchParams.has('speakerNotes')) return json(res, doc)
        try {
          return json(res, { ...doc, ...(await this.store.noteState(doc)) })
        } catch (error) {
          // A partially written note must not prevent playing the slides.
          return json(res, { ...doc, notesError: message(error) })
        }
      }
      if (action === 'speaker-notes' && !rest.length && req.method === 'PATCH') {
        const change = noteChangeSchema.parse(await readBody(req, 128 * 1024), parseOptions())
        return json(res, await this.store.saveSpeakerNote(id, change))
      }
      const data = await body(req)
      if (!id && post)
        return json(
          res,
          await this.store.create(titleSchema.parse(data.title, parseOptions()), { dark: data.dark }),
          201,
        )
      if (!action && req.method === 'PATCH')
        return json(
          res,
          await this.store.rename(id, titleSchema.parse(data.title, parseOptions()), data.revision ?? ''),
        )
      if (!action && req.method === 'DELETE')
        return json(res, await this.store.remove(id, data.revision ?? ''))
      if (action === 'duplicate' && post)
        return json(
          res,
          await this.store.create(titleSchema.parse(data.title, parseOptions()), {
            from: id,
            revision: data.revision,
          }),
          201,
        )
      if ((action === 'pdf' || action === 'present' || action === 'share') && post) {
        const doc = await this.store.read(id)
        if (doc.revision !== data.revision) throw new Problem(messages().stale, 409)
        if (res.destroyed) return
        if (action === 'share') return json(res, this.tunnel.start(doc), 202)
        const task = new AbortController()
        res.once('close', () => {
          if (!res.writableEnded) task.abort()
        })
        if (action === 'pdf') {
          if (this.printing && !this.printing.signal.aborted) throw new Problem(messages().printing, 409)
          this.printing = task
          try {
            const job = await this.jobs.open(doc, 0, undefined, task.signal)
            try {
              if (res.destroyed) return
              const buffer = await job.print(base, (done) => {
                task.signal.throwIfAborted()
                const progress = JSON.stringify({ id, done, total: doc.deck.slides.length })
                for (const client of this.clients) client.write('event: pdf\ndata: ' + progress + '\n\n')
              })
              task.signal.throwIfAborted()
              if (this.printing === task) this.printing = undefined
              res.writeHead(200, {
                'Content-Type': 'application/pdf',
                'Content-Length': buffer.length,
                'Content-Disposition':
                  "attachment; filename*=UTF-8''" + encodeURIComponent(doc.deck.title + '.pdf'),
                'Cache-Control': 'no-store',
              })
              res.end(buffer)
            } finally {
              await job.close()
            }
          } finally {
            if (this.printing === task) this.printing = undefined
          }
          return
        }
        if (this.presenting && !this.presenting.signal.aborted) throw new Problem(messages().preparing, 409)
        this.presenting = task
        try {
          const job = await this.jobs.open(doc, data.index, undefined, task.signal, data.step)
          const automatic = await job.present(base)
          if (res.destroyed) await job.close()
          else json(res, { key: job.key, automatic })
        } finally {
          if (this.presenting === task) this.presenting = undefined
        }
        return
      }
    }
    throw new Problem(messages().unknown, 404)
  }
}
