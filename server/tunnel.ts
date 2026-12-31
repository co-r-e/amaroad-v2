import { messages } from './i18n.ts'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolve4 } from 'node:dns'
import { once } from 'node:events'
import { request } from 'node:https'
import { devNull } from 'node:os'
import { createInterface } from 'node:readline'
import type { DocumentData } from '../shared/schema.ts'
import { tunnelErrors, type TunnelState } from '../shared/tunnel.ts'
import { Jobs } from './jobs.ts'
import { message, Problem } from './store.ts'
import { viewer } from './viewer.ts'

// Avoid the OS's cached negative answer while Cloudflare publishes the
// hostname. HTTPS still verifies the certificate for the original hostname.
export function viewerReady(url: string, signal: AbortSignal) {
  return new Promise<boolean>((done) => {
    const req = request(
      url,
      {
        method: 'HEAD',
        family: 4,
        lookup: (host, _, callback) =>
          resolve4(host, (error, addresses) => callback(error, addresses?.[0] ?? '', 4)),
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      },
      (res) => {
        res.resume()
        done(res.statusCode === 200 && res.headers['x-amaroad-viewer'] === '1')
      },
    )
    req.on('error', () => done(false))
    req.end()
  })
}

class ConnectionError extends Error {
  readonly reason: keyof typeof tunnelErrors
  constructor(reason: keyof typeof tunnelErrors) {
    super(tunnelErrors[reason])
    this.reason = reason
  }
}

// A Quick Tunnel prints the URL before the first connection is registered.
// Ignore the user's named-tunnel ingress rules without modifying their config.
export function quickTunnel(origin: string, signal: AbortSignal, publish: (url?: string) => void) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const child = spawn('cloudflared', ['tunnel', '--config', devNull, '--no-autoupdate', '--url', origin], {
      env: { TUNNEL_EDGE_IP_VERSION: '4', TUNNEL_NO_PRECHECKS: 'true', ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let probe: NodeJS.Timeout | undefined
    let url: string | undefined
    let registered = false
    let active = false
    let error: keyof typeof tunnelErrors | undefined
    let force: NodeJS.Timeout | undefined
    const kill = () => {
      child.kill('SIGKILL')
    }
    const stop = () => {
      clearTimeout(probe)
      child.kill()
      force ??= setTimeout(kill, 2000).unref()
    }
    let timer = setTimeout(() => {
      error = 'timeout'
      stop()
    }, 90000)
    signal.addEventListener('abort', stop, { once: true })
    process.once('exit', kill)
    // Registration can precede DNS propagation. Only give out a link once
    // the public hostname serves the viewer, not an edge error page.
    const check = async (url: string) => {
      const result = await viewerReady(url, signal)
      if (signal.aborted || error || child.exitCode !== null || child.signalCode !== null) return
      if (result) {
        active = true
        clearTimeout(timer)
        publish(url)
      } else probe = setTimeout(check, 5000, url)
    }
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on('line', (line) => {
        if (signal.aborted || probe || error) return
        url ??= line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[\s/|]|$)/i)?.[0]
        if (line.includes('Registered tunnel connection')) registered = true
        if (url && registered) {
          clearTimeout(timer)
          // DNS publication can take several minutes (cloudflare/cloudflared#1835).
          timer = setTimeout(() => {
            error = 'unreachable'
            stop()
          }, 15 * 60_000)
          publish()
          probe = setTimeout(check, 2000, url)
        }
      })
    }
    child.once('error', (e: NodeJS.ErrnoException) => {
      error = e.code === 'ENOENT' ? 'missing' : 'launch'
    })
    child.once('close', () => {
      clearTimeout(timer)
      clearTimeout(probe)
      clearTimeout(force)
      process.off('exit', kill)
      signal.removeEventListener('abort', stop)
      if (signal.aborted) resolve()
      else reject(new ConnectionError(error || (active ? 'lost' : 'connect')))
    })
  })
}

export class Tunnel {
  private jobs: Jobs
  private notify: (state: TunnelState) => void
  private connect: typeof quickTunnel
  private running?: { controller: AbortController; task: Promise<void> }
  private current: TunnelState = { status: 'idle' }

  constructor(jobs: Jobs, notify: (state: TunnelState) => void, connect = quickTunnel) {
    this.jobs = jobs
    this.notify = notify
    this.connect = connect
  }
  get state() {
    return this.current
  }
  private update(state: TunnelState) {
    this.current = state
    this.notify(state)
  }
  start(data: DocumentData) {
    if (this.running) throw new Problem(messages().alreadySharing, 409)
    const controller = new AbortController()
    const info = { id: data.id, title: data.deck.title, key: randomUUID() }
    this.update({ status: 'connecting', ...info })
    const task = this.serve(data, controller.signal, (url) => {
      if (controller.signal.aborted) return
      this.update(url ? { status: 'active', ...info, url } : { status: 'publishing', ...info })
    })
      .catch((error) => {
        if (!controller.signal.aborted)
          this.update({
            status: 'error',
            error: message(error),
            reason: error instanceof ConnectionError ? error.reason : undefined,
          })
      })
      .finally(() => {
        this.running = undefined
        if (controller.signal.aborted) this.update({ status: 'idle' })
      })
    this.running = { controller, task }
    return this.state
  }
  async stop(key?: string) {
    if (key !== undefined && (!('key' in this.state) || key !== this.state.key))
      throw new Problem(messages().shareChanged, 409)
    const running = this.running
    running?.controller.abort()
    await running?.task
    return this.state
  }
  private async serve(data: DocumentData, signal: AbortSignal, publish: (url?: string) => void) {
    const job = await this.jobs.open(data, 0, undefined, signal)
    try {
      const server = await viewer(job.data, job.assets)
      signal.throwIfAborted()
      const close = () => {
        server.close()
        server.closeAllConnections()
      }
      signal.addEventListener('abort', close, { once: true })
      try {
        server.listen(0, '127.0.0.1')
        await once(server, 'listening', { signal })
        const address = server.address()
        if (!address || typeof address === 'string') throw new Error(messages().port)
        await this.connect('http://127.0.0.1:' + address.port, signal, publish)
      } finally {
        signal.removeEventListener('abort', close)
        close()
      }
    } finally {
      await job.close()
    }
  }
}
