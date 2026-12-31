import type { TunnelState } from '../shared/tunnel.ts'

export type Update =
  | { type: 'files'; ids: string[]; notesOnly?: boolean }
  | { type: 'pdf'; id: string; done: number; total: number }
  | { type: 'tunnel'; state: TunnelState }

function eventStream(dispatch: (update: Update) => void, missed = false) {
  const events = new EventSource('/api/events')
  events.onmessage = (e) => dispatch({ type: 'files', ids: JSON.parse(e.data) })
  events.addEventListener('speaker-notes', (e) =>
    dispatch({ type: 'files', ids: JSON.parse(e.data), notesOnly: true }),
  )
  events.addEventListener('pdf', (e) => dispatch({ type: 'pdf', ...JSON.parse(e.data) }))
  events.addEventListener('tunnel', (e) => dispatch({ type: 'tunnel', state: JSON.parse(e.data) }))
  events.onerror = () => {
    missed = true
  }
  events.onopen = () => {
    if (missed) dispatch({ type: 'files', ids: ['*'] })
    missed = false
  }
  return events
}

// Keep a single HTTP event stream open across tabs. Other tabs queue for the
// lock and take over immediately when its owner goes away.
export function observe(dispatch: (update: Update) => void) {
  const name = 'amaroad.updates'
  const stop = new AbortController()
  const { signal } = stop
  let channel: BroadcastChannel | undefined
  let events: EventSource | undefined

  async function listen(refresh: boolean) {
    if (signal.aborted) return
    events = eventStream((update) => {
      if (signal.aborted) return
      channel?.postMessage(update)
      dispatch(update)
    }, refresh)
    await new Promise<void>((done) => signal.addEventListener('abort', () => done(), { once: true }))
  }
  async function share() {
    if (!navigator.locks || typeof BroadcastChannel === 'undefined') {
      events = eventStream(dispatch)
      return
    }
    channel = new BroadcastChannel(name)
    channel.onmessage = (e) => dispatch(e.data)
    const first = await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
      if (!lock) return false
      await listen(false)
      return true
    })
    if (!first && !signal.aborted) await navigator.locks.request(name, { signal }, () => listen(true))
  }
  void share().catch(() => {
    if (!signal.aborted) {
      channel?.close()
      events = eventStream(dispatch)
    }
  })
  return () => {
    stop.abort()
    events?.close()
    channel?.close()
  }
}
