import { t, onLanguageChange } from '../i18n.ts'
import type { Summary } from '../../shared/schema.ts'
import type { TunnelState } from '../../shared/tunnel.ts'
import { api } from '../api.ts'
import { button, element, modal, toast } from './dom.ts'

type Deck = Pick<Summary, 'id' | 'title' | 'revision'>
const changes = new EventTarget()
let state: TunnelState = { status: 'idle' }

export function updateShare(next: TunnelState) {
  state = next
  changes.dispatchEvent(new Event('change'))
}

// Tabs share one event stream, so a newly opened tab needs an initial snapshot.
export async function refreshShare() {
  const previous = state
  const next = await api<TunnelState>('tunnel').catch(() => null)
  if (next && state === previous) updateShare(next)
}

export function shareButton(signal: AbortSignal, deck?: () => Deck) {
  const b = button(t.share, 'share', 'share', true, 17)
  const render = () => {
    const running = 'key' in state ? state : null
    const label = running ? (running.status === 'active' ? t.sharing : t.preparing) : t.share
    b.hidden = !deck && !running
    b.title = running ? t.manage(running.title) : t.shareLink
    b.ariaLabel = label
    b.querySelector('span')!.textContent = label
    b.classList.toggle('sharing', !!running)
  }
  b.onclick = () => shareDialog(deck?.())
  changes.addEventListener('change', render, { signal })
  onLanguageChange(signal, render)
  render()
  return b
}

export function shareDialog(deck?: Deck) {
  const d = modal(t.shareLink, 'share-dialog')
  const content = element('div', 'editor')
  const title = element('p', 'share-title')
  const note = element('p', 'share-note')
  const url = element('input', 'field')
  url.ariaLabel = t.url
  url.readOnly = true
  url.onclick = () => url.select()
  const error = element('p', 'error')
  error.setAttribute('role', 'alert')
  const actions = element('div', 'dialog-actions')
  const start = button(t.startSharing, 'share', 'primary', true)
  const stop = button(t.stopSharing, undefined, 'secondary', true)
  const copy = button(t.copyLink, 'copy', 'primary', true)
  actions.append(stop, copy, start)
  content.append(title, note, url, error, actions)
  d.append(content)
  let started: string | undefined
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url.value)
      copy.querySelector('span')!.textContent = t.copied
      setTimeout(() => {
        copy.querySelector('span')!.textContent = t.copyLink
      }, 2500)
    } catch {
      url.select()
      note.textContent = t.copyFailed
    }
  }
  function render() {
    const running = 'key' in state ? state : null
    if (!running && !deck) return d.close()
    title.textContent = running ? running.title : deck!.title
    if (!running) note.textContent = t.beforeSharing
    else if (deck && running.id !== deck.id) note.textContent = t.alreadySharing
    else if (running.status === 'connecting') note.textContent = t.connecting
    else if (running.status === 'publishing') note.textContent = t.publishing
    else note.textContent = t.shared
    error.textContent =
      state.status === 'error' ? (state.reason ? t.tunnelErrors[state.reason] : state.error) : ''
    start.hidden = !!running
    stop.hidden = !running
    url.hidden = copy.hidden = state.status !== 'active'
    if (state.status === 'active') {
      url.value = state.url
      if (started === state.key) {
        started = undefined
        void copyLink()
      }
    }
  }
  start.onclick = async () => {
    if (!deck) return
    error.textContent = ''
    start.disabled = true
    try {
      const next = await api<TunnelState>('decks/' + deck.id + '/share', { revision: deck.revision })
      if ('key' in next) started = next.key
      if (d.open) render()
      await refreshShare()
    } catch (e) {
      await refreshShare()
      error.textContent = (e as Error).message
    } finally {
      start.disabled = false
    }
  }
  stop.onclick = async () => {
    if (!('key' in state)) return
    stop.disabled = true
    try {
      await api('tunnel', { key: state.key }, 'DELETE')
      d.close()
      toast(() => t.stopped)
      await refreshShare()
    } catch (e) {
      await refreshShare()
      error.textContent = (e as Error).message
    } finally {
      stop.disabled = false
    }
  }
  copy.onclick = () => void copyLink()
  changes.addEventListener('change', render)
  d.addEventListener('close', () => changes.removeEventListener('change', render))
  render()
  d.showModal()
  void refreshShare()
}
