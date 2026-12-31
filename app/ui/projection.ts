import { t } from '../i18n.ts'
import type { DocumentData } from '../../shared/schema.ts'
import { advance, navigate, type Cursor } from '../../shared/navigation.ts'
import { api } from '../api.ts'
import { Stage } from '../engine/stage.ts'
import { jobURL } from '../engine/surface.ts'
import { button, element, root, report } from './dom.ts'

export function touchSwipes(el: HTMLElement, advance: (change: number) => void, signal: AbortSignal) {
  let start: { id: number; x: number; y: number } | undefined
  const selecting = () => window.getSelection()?.isCollapsed === false
  el.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return
      start =
        e.isPrimary && e.button === 0 && !selecting()
          ? { id: e.pointerId, x: e.clientX, y: e.clientY }
          : undefined
    },
    { signal },
  )
  el.addEventListener(
    'pointercancel',
    () => {
      start = undefined
    },
    { signal },
  )
  el.addEventListener(
    'pointerup',
    (e) => {
      if (!start || e.pointerType !== 'touch' || start.id !== e.pointerId) return
      const dx = e.clientX - start.x,
        dy = e.clientY - start.y
      start = undefined
      if (!selecting() && Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) advance(dx > 0 ? -1 : 1)
    },
    { signal },
  )
}

type Position = Cursor & { serial: number }

export class Connection {
  readonly key: string
  private source: string
  private events: EventSource
  private latest?: Position
  private pending?: Cursor
  private sending = false
  private automatic: boolean
  private change: (cursor: Cursor) => void
  private ended = false
  constructor(key: string, source: 'desk' | 'stage', change: (cursor: Cursor) => void, end: () => void) {
    this.change = change
    this.key = key
    this.source = source
    this.automatic = source === 'stage' && new URLSearchParams(location.search).has('auto')
    this.events = new EventSource('/api/jobs/' + key + '/events?' + source + (this.automatic ? '&auto' : ''))
    const finish = () => {
      if (this.ended) return
      this.ended = true
      this.events.close()
      end()
    }
    this.events.onmessage = (e) => {
      const data = JSON.parse(e.data)
      if (data.end) finish()
      else this.receive(data)
    }
    this.events.onerror = () => {
      if (this.events.readyState === EventSource.CLOSED) finish()
    }
  }
  // Acknowledgements and SSE updates can arrive out of order. Both windows
  // reconcile to the last server position after their own queued jumps settle.
  private receive(position: Position) {
    if (this.ended || (this.latest && this.latest.serial >= position.serial)) return
    this.latest = position
    if (!this.sending) this.change(position)
  }
  jump({ index, step }: Cursor) {
    if (this.ended) return
    this.pending = { index, step }
    if (!this.sending) void this.flush()
  }
  private async flush() {
    this.sending = true
    try {
      while (!this.ended && this.pending !== undefined) {
        const cursor = this.pending
        this.pending = undefined
        try {
          this.receive(await api<Position>('jobs/' + this.key + '/jump', { ...cursor, source: this.source }))
        } catch (e) {
          if (!this.ended && this.source === 'desk') report(e)
        }
      }
    } finally {
      this.sending = false
      if (!this.ended && this.latest) this.change(this.latest)
    }
  }
  close() {
    if (this.ended) return
    this.ended = true
    this.events.close()
    void fetch('/api/jobs/' + this.key + '/end' + (this.automatic ? '?auto' : ''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Amaroad': '1' },
      body: '{}',
      keepalive: true,
    }).catch(() => {})
  }
}

export async function projection(key: string) {
  document.body.className = 'projecting'
  document.title = t.stageTitle
  const initial = await api<{ data: DocumentData } & Cursor>('jobs/' + key)
  let cursor: Cursor = { index: initial.index, step: initial.step }
  const slides = initial.data.deck.slides
  const stage = new Stage(initial.data, jobURL(key), console.warn)
  const enter = button(t.project, 'fullscreen', 'primary project-enter', true)
  enter.dataset.project = ''
  if (new URLSearchParams(location.search).has('auto')) enter.style.opacity = '0'
  root.replaceChildren(stage.el, enter)
  stage.show(cursor.index, false, false, cursor.step)
  const abort = new AbortController()
  let ended = false
  function finish() {
    if (ended) return
    ended = true
    abort.abort()
    connection.close()
    stage.dispose()
    root.replaceChildren(element('p', 'finished', t.finished))
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    if (window.opener) window.close()
  }
  function change(next: Cursor, local = true) {
    if (ended || (next.index === cursor.index && next.step === cursor.step)) return
    cursor = next
    stage.show(cursor.index, true, false, cursor.step)
    if (local) connection.jump(cursor)
  }
  const connection = new Connection(key, 'stage', (n) => change(n, false), finish)
  async function start() {
    try {
      await document.documentElement.requestFullscreen()
      enter.hidden = true
    } catch {
      enter.textContent = t.failedFullscreen
      enter.onclick = () => {
        enter.hidden = true
      }
    }
  }
  enter.onclick = () => void start()
  const fullscreen = matchMedia('(display-mode: fullscreen)')
  if (fullscreen.matches) enter.hidden = true
  fullscreen.addEventListener(
    'change',
    (e) => {
      if (e.matches) enter.hidden = true
      else if (!document.fullscreenElement) finish()
    },
    { signal: abort.signal },
  )
  document.addEventListener(
    'fullscreenchange',
    () => {
      if (document.fullscreenElement) enter.hidden = true
      else finish()
    },
    { signal: abort.signal },
  )
  // Automatic windows have a server-side close listener. Do not end a job while
  // preparing a fallback browser if the native window could not initialize.
  if (!new URLSearchParams(location.search).has('auto'))
    window.addEventListener('pagehide', () => connection.close(), { once: true })
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        finish()
        return
      }
      if (e.key.toLowerCase() === 'f') {
        void start()
        return
      }
      if (e.target === enter && ['Enter', ' '].includes(e.key)) return
      const page = navigate(e, slides, cursor)
      if (page !== undefined) {
        e.preventDefault()
        change(page)
      }
    },
    { signal: abort.signal },
  )
  touchSwipes(stage.el, (d) => change(advance(slides, cursor, d)), abort.signal)
}
