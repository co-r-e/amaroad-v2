import './style.css'
import './player.css'
import { root, closeMenu, report } from './ui/dom.ts'
import { library } from './ui/library.ts'
import { player, restoredPage } from './ui/player.ts'
import { projection } from './ui/projection.ts'
import { printProgress } from './ui/actions.ts'
import { observe, type Update } from './updates.ts'
import { refreshShare, updateShare } from './ui/share.ts'
import { initLanguage } from './ui/language.ts'
import { setLanguage } from './i18n.ts'
import { initAppearance } from './ui/appearance.ts'

const sharedId: string | undefined = import.meta.env.AMAROAD_SHARED_ID
const params = new URLSearchParams(location.search)
function start() {
  initLanguage()
  initAppearance()
  let screen: ReturnType<typeof library> | ReturnType<typeof player> | undefined
  const navigate = () => {
    closeMenu()
    document.querySelectorAll('dialog').forEach((d) => d.close())
    screen?.dispose()
    if (sharedId && location.hash.split('/')[1] !== sharedId)
      history.replaceState(null, '', '#/' + sharedId + '/1')
    const match = /^#\/([a-z0-9_-]+)(?:\/(\d+)(?:\/(\d+))?)?$/.exec(location.hash)
    const index = Number(match?.[2] ?? 1) - 1
    const cursor = { index, step: Number(match?.[3] ?? 1) - 1 }
    const id = sharedId ?? match?.[1]
    screen = id ? player(id, screen ? cursor : restoredPage(cursor), !!sharedId) : library()
    window.scrollTo(0, 0)
  }
  window.addEventListener('hashchange', navigate)
  navigate()
  if (sharedId) return
  const dispatch = (event: Update) => {
    if (event.type === 'pdf') printProgress(event)
    else if (event.type === 'tunnel') updateShare(event.state)
    else screen?.refresh(event.ids, event.notesOnly)
  }
  void refreshShare()
  let disconnect = observe(dispatch)
  window.addEventListener('pagehide', () => disconnect())
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      disconnect = observe(dispatch)
      void refreshShare()
      screen?.refresh(['*'])
    }
  })
}
if (!sharedId && params.has('render')) {
  setLanguage(params.get('lang') === 'ja' ? 'ja' : 'en')
  void import('./render.ts')
    .then((m) => m.renderView(params.get('render')!))
    .catch((e) => {
      console.error(e)
      root.textContent = e.message
    })
} else if (!sharedId && params.has('stage')) {
  setLanguage(params.get('lang') === 'ja' ? 'ja' : 'en')
  void projection(params.get('stage')!).catch(report)
} else start()
