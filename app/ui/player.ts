import { t, onLanguageChange, language } from '../i18n.ts'
import type { NoteChange, NoteState, PlayerDocument, SpeakerNote } from '../../shared/speaker-notes.ts'
import { advance, finalStep, locate, navigate, type Cursor } from '../../shared/navigation.ts'
import { api } from '../api.ts'
import { Stage } from '../engine/stage.ts'
import { deckURL, jobURL } from '../engine/surface.ts'
import { actions, download, home } from './actions.ts'
import { languageButton } from './language.ts'
import { appearanceButton } from './appearance.ts'
import { button, labelButton, element, report, root, shortcutHelp, toast } from './dom.ts'
import { filmstrip } from './filmstrip.ts'
import { overview } from './overview.ts'
import { shareButton } from './share.ts'
import { speakerNotes } from './speaker-notes.ts'
import { editNote } from './note-editor.ts'
import { touchSwipes, Connection } from './projection.ts'

type Launch = { key: string; automatic: boolean }
const reloadKey = 'amaroad.pending-location'
const writes: number[] = []

// Throttled updates may not have reached the address bar when a tab reloads.
export function restoredPage(first: Cursor): Cursor {
  try {
    const previous = sessionStorage.getItem(reloadKey)
    sessionStorage.removeItem(reloadKey)
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (previous && entry?.type === 'reload') {
      const { hash, index, step = 0 } = JSON.parse(previous)
      if (hash === location.hash && Number.isSafeInteger(index) && Number.isSafeInteger(step))
        return { index, step }
    }
  } catch {
    /* Private browsing can restrict tab storage. */
  }
  return first
}
export function player(id: string, first: Cursor, viewer = false) {
  const abort = new AbortController()
  const { signal } = abort
  let data: PlayerDocument
  let stage: Stage | undefined
  let cursor = first
  let urlTimer = 0
  let count = 0
  let seq = 0
  let connection: Connection | undefined
  let preparing = false
  let pinned = false
  let refreshPending = false
  let fallback: HTMLElement | undefined
  let issue: HTMLElement | undefined
  let url = deckURL(id, '')
  document.body.className = 'player'
  const stageBox = element('div', 'stage-box')
  const bar = element('nav', 'player-bar')
  const info = element('div', 'player-name')
  const back = button(t.back, 'back', 'icon-button', false, 20)
  back.onclick = home
  const name = element('h1')
  if (!viewer) info.append(back)
  info.append(name)
  const pager = element('div', 'pager')
  function visit(index: number) {
    if (index === cursor.index) film.recenter()
    change({ index, step: 0 })
  }
  const film = filmstrip(visit, signal)
  let picker: ReturnType<typeof overview> | undefined
  const grid = button(t.overviewButton, 'grid', 'icon-button')
  grid.onclick = () => {
    const opened = overview(data, cursor.index, url, (i) => {
      visit(i)
      grid.blur()
    })
    picker = opened
    opened.dialog.addEventListener(
      'close',
      () => {
        if (picker === opened) picker = undefined
      },
      { once: true },
    )
  }
  const previous = button(t.previousSlide, 'left', 'icon-button', false, 19)
  const next = button(t.nextSlide, 'right', 'icon-button', false, 19)
  const page = element('input', 'page-input')
  page.inputMode = 'numeric'
  page.ariaLabel = t.pageNumber
  page.autocomplete = 'off'
  const total = element('span', 'total')
  const pageLabel = element('label', 'page-label')
  pageLabel.append(page, element('span', '', '/'), total)
  const locationBox = element('div', 'page-location')
  const progress = element('div', 'step-progress')
  progress.setAttribute('aria-hidden', 'true')
  locationBox.append(pageLabel, progress)
  const sr = element('span', 'visually-hidden')
  sr.setAttribute('aria-live', 'polite')
  pager.append(previous, locationBox, next, sr)
  const tools = element('div', 'player-actions')
  let notes: ReturnType<typeof speakerNotes> | undefined
  const full = button(t.fullscreen, 'fullscreen', 'icon-button')
  const save = button('PDF', 'download', 'save', true, 17)
  save.title = t.exportPdf
  const present = button(t.present, 'play', 'project', true, 15)
  const stop = button(t.stop, 'stop', 'project', true, 15)
  stop.hidden = true
  tools.append(full)
  if (!viewer)
    tools.append(
      shareButton(signal, () => stage!.meta),
      save,
      present,
      stop,
    )
  info.append(film.toggle, grid, languageButton(signal), appearanceButton(signal))
  bar.append(info, pager, tools)
  // A mouse click must not leave Space bound to the last toolbar action.
  // Keyboard users can still Tab to a button and activate it normally.
  bar.addEventListener(
    'click',
    (e) => {
      if (e.detail > 0 && e.target instanceof Element) e.target.closest('button')?.blur()
    },
    true,
  )
  bar.hidden = true
  root.replaceChildren(stageBox, film.el, bar)
  const toggleFull = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await root.requestFullscreen()
  }
  full.onclick = () => void toggleFull().catch(report)
  function updateAddress() {
    clearTimeout(urlTimer)
    urlTimer = 0
    const hash = '#/' + id + '/' + (cursor.index + 1) + (cursor.step ? '/' + (cursor.step + 1) : '')
    if (signal.aborted || location.hash === hash || location.hash.split('/')[1] !== id) return
    const now = performance.now()
    while (writes.length && now - writes[0] > 30000) writes.shift()
    // Keep ordinary jumps immediately shareable. Coalesce very fast key repeats.
    const wait = writes.length >= 30 ? 650 - (now - writes.at(-1)!) : 0
    if (wait > 0) {
      urlTimer = window.setTimeout(updateAddress, wait)
      return
    }
    try {
      history.replaceState(null, '', hash)
      writes.push(now)
    } catch {
      // A rate-limited History API must not interrupt projection sync.
      urlTimer = window.setTimeout(updateAddress, 1000)
    }
  }
  function change(target: Cursor, notify = true, initial = false) {
    if (!stage) return
    const { index, step } = locate(data.deck.slides, target.index, target.step)
    // A live update or a jump from the projector must not overwrite a number being typed.
    if (document.activeElement !== page) page.value = String(index + 1)
    if (index === cursor.index && step === cursor.step && !initial) return
    cursor = { index, step }
    stage.show(index, !initial, !!connection, step)
    notes?.select(cursor)
    if (initial) {
      film.mount(data.deck.slides, stage.meta, url, index)
      picker?.refresh(data, index, url)
    } else {
      film.select(index)
      picker?.select(index)
    }
    updatePager()
    updateAddress()
    if (notify && !initial) connection?.jump(cursor)
  }
  function updatePager() {
    const { index, step } = cursor
    const last = finalStep(data.deck.slides[index])
    previous.disabled = index === 0 && step === 0
    next.disabled = index === count - 1 && step === last
    previous.title = previous.ariaLabel = step ? t.previousStep : t.previousSlide
    next.title = next.ariaLabel = step < last ? t.nextStep : t.nextSlide
    progress.hidden = !last
    if (last) {
      progress.title = t.stepHint(step + 1, last + 1)
      progress.replaceChildren()
      if (last < 9) {
        for (let i = 0; i <= last; i++) progress.append(element('i', i <= step ? 'shown' : ''))
      } else progress.textContent = step + 1 + ' / ' + (last + 1)
    }
    sr.textContent = index + 1 + ' / ' + count + (last ? t.step(step + 1, last + 1) : '')
  }
  onLanguageChange(signal, () => {
    labelButton(back, t.back)
    labelButton(grid, t.overviewButton)
    labelButton(full, t.fullscreen)
    labelButton(present, preparing ? t.loading : t.present)
    labelButton(stop, t.stop)
    save.title = t.exportPdf
    page.ariaLabel = t.pageNumber
    if (!stage) return void load()
    const more = info.querySelector<HTMLButtonElement>('.more')
    if (more) labelButton(more, t.actions(stage.meta.title))
    updatePager()
    notes?.translate()
    if (issue?.isConnected || data.notesError) void load()
  })
  function edit(note?: SpeakerNote) {
    if (viewer || !stage) return
    if (data.notesError) return report(data.notesError)
    const pages = data.deck.slides
    const position = note ? pages.findIndex((s) => s.id === note.slideId) : cursor.index
    const target = pages[position]
    if (!target?.id) return report(t.missingId)
    const { revision, notesRevision = '', speakerNotes = [] } = data
    const index = note ? speakerNotes.indexOf(note) : undefined
    const initial = note ?? {
      slideId: target.id,
      step: target.steps ? cursor.step + 1 : undefined,
      text: '',
    }
    editNote(initial, position + 1, async (updated) => {
      const patch: NoteChange = { revision, notesRevision, index, note: updated }
      const result = await api<NoteState>('decks/' + id + '/speaker-notes', patch, 'PATCH', signal)
      if (signal.aborted) return
      data = { ...data, speakerNotes: result.speakerNotes, notesRevision: result.notesRevision }
      mountNotes()
      notes?.select(cursor)
      if (updated) notes?.reveal(index ?? speakerNotes.length)
      toast(() => (updated ? t.noteSaved : t.noteDeleted), undefined, 2000)
    })
  }
  function mountNotes() {
    if (!viewer && data.speakerNotes?.length && stage) {
      if (!notes) {
        notes = speakerNotes(edit)
        full.after(notes.toggle)
        root.append(notes.panel)
      }
      notes.mount(data.deck.slides, data.speakerNotes, stage.meta)
    } else if (notes) {
      notes.dispose()
      notes = undefined
    }
  }
  function mount(doc: PlayerDocument) {
    pinned = !!connection
    const current = data?.deck.slides[cursor.index]?.id
    data = doc
    if (current) {
      const match = data.deck.slides.findIndex((s) => s.id === current)
      if (match >= 0) cursor = { index: match, step: cursor.step }
      else cursor = { index: cursor.index, step: 0 }
    }
    count = doc.deck.slides.length
    total.textContent = String(count)
    page.style.width = Math.max(2, String(count).length) + 'ch'
    stage?.dispose()
    url = connection ? jobURL(connection.key) : deckURL(id, data.revision + '-' + Date.now())
    stage = new Stage(data, url, report)
    stageBox.replaceChildren(stage.el)
    mountNotes()
    bar.hidden = false
    name.textContent = name.title = data.deck.title
    document.title = name.title + ' — Amaroad2'
    info.querySelector('.more')?.remove()
    if (!viewer && !connection)
      name.after(
        actions(
          stage.meta,
          () => void load(),
          false,
          () => edit(),
        ),
      )
    save.hidden = !!connection
    change(cursor, false, true)
  }
  async function load(notesOnly = false) {
    if (connection || preparing || signal.aborted) return
    const n = notesOnly ? seq : ++seq
    try {
      const doc = await api<PlayerDocument>('decks/' + id + (viewer ? '' : '?speakerNotes'))
      if (signal.aborted || n !== seq || preparing || connection) return
      issue?.remove()
      issue = undefined
      if (notesOnly && stage && !pinned && doc.revision === data.revision) {
        if (doc.notesRevision !== data.notesRevision || doc.notesError !== data.notesError) {
          data = doc
          mountNotes()
          notes?.select(cursor)
        }
      } else mount(doc)
      if (doc.notesError) issue = toast(doc.notesError)
    } catch (e) {
      if (signal.aborted || n !== seq || preparing || connection) return
      const error = e instanceof Error ? e.message : String(e)
      if (stage) {
        // A presentation's temporary assets are removed on exit, even if the
        // agent is still midway through writing the next deck.json.
        if (pinned) mount(data)
        issue?.remove()
        issue = toast(() => t.stale(error), { label: () => t.reload, run: () => void load() }, 0)
      } else {
        const link = button(t.back, 'back', 'primary', true)
        link.onclick = home
        stageBox.replaceChildren(element('p', '', error))
        if (!viewer) stageBox.append(link)
      }
    }
  }
  function done() {
    fallback?.remove()
    connection?.close()
    connection = undefined
    stop.hidden = true
    present.hidden = false
    if (!signal.aborted) void load()
  }
  async function launch() {
    if (preparing || connection || !stage) return
    preparing = true
    present.disabled = true
    labelButton(present, t.loading)
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      const start = cursor
      const out = await api<Launch>(
        'decks/' + id + '/present',
        { ...start, revision: data.revision },
        'POST',
        signal,
      )
      if (signal.aborted) {
        await api('jobs/' + out.key + '/end', {})
        return
      }
      connection = new Connection(out.key, 'desk', (n) => change(n, false), done)
      if (start !== cursor) connection.jump(cursor)
      mount(data)
      present.hidden = true
      stop.hidden = false
      if (!out.automatic) {
        const manual = (message: () => string) => {
          fallback = toast(
            message,
            {
              label: () => t.openStage,
              run: () => {
                const w = window.open('/?stage=' + out.key + '&lang=' + language, '_blank')
                if (!w) manual(() => t.allowPopups)
              },
            },
            0,
          )
        }
        manual(() => t.manualFullscreen)
      }
    } catch (e) {
      if (!signal.aborted) {
        report(e)
        refreshPending = true
      }
    } finally {
      preparing = false
      present.disabled = false
      labelButton(present, t.present)
      if (refreshPending && !connection) void load()
      refreshPending = false
    }
  }
  const move = (direction: number) => {
    if (stage) change(advance(data.deck.slides, cursor, direction))
  }
  previous.onclick = () => move(-1)
  next.onclick = () => move(1)
  page.onfocus = () => page.select()
  page.onblur = () => {
    page.value = String(cursor.index + 1)
  }
  page.onkeydown = (e) => {
    e.stopPropagation()
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') {
      const digits = page.value.trim().normalize('NFKC')
      if (/^\d+$/.test(digits)) visit(Number(digits) - 1)
      page.blur()
    } else if (e.key === 'Escape') page.blur()
  }
  save.onclick = () => {
    if (stage) void download(stage.meta)
  }
  present.onclick = () => void launch().catch(report)
  stop.onclick = done
  touchSwipes(stageBox, move, signal)
  window.addEventListener(
    'keydown',
    (e) => {
      if (document.querySelector('dialog[open],.menu') || e.isComposing || !stage) return
      if (e.key === 'Enter' && e.target instanceof HTMLAnchorElement) return
      const k = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && k === 'o') {
        e.preventDefault()
        if (!viewer) home()
        return
      }
      if ((e.metaKey || e.ctrlKey) && k === 'k') {
        e.preventDefault()
        if (!document.fullscreenElement) grid.click()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (
        (e.key === ' ' || e.key === 'Enter') &&
        e.target instanceof HTMLButtonElement &&
        e.target.matches(':focus-visible') &&
        !e.target.closest('dialog:not([open])')
      )
        return
      const n = navigate(e, data.deck.slides, cursor)
      if (n !== undefined) {
        e.preventDefault()
        change(n)
      } else if (k === 'escape' && !document.fullscreenElement) {
        if (notes?.dismiss()) return
        if (connection) done()
        else if (!viewer) home()
      } else if (k === 'f' && !e.repeat) full.click()
      else if (!viewer && k === 'p' && !e.repeat) {
        if (connection) done()
        else present.click()
      } else if (!document.fullscreenElement) {
        if (k === 'g') {
          e.preventDefault()
          page.focus()
        } else if (e.key === '?') shortcutHelp(viewer)
        else if (k === 'o') {
          e.preventDefault()
          grid.click()
        }
      }
    },
    { signal },
  )
  window.addEventListener(
    'pagehide',
    () => {
      if (urlTimer) {
        try {
          sessionStorage.setItem(reloadKey, JSON.stringify({ hash: location.hash, ...cursor }))
        } catch {
          /* optional */
        }
      }
      connection?.close()
      connection = undefined
      fallback?.remove()
      stop.hidden = true
      present.hidden = false
    },
    { signal },
  )
  void load()
  return {
    refresh: (ids: string[], notesOnly = false) => {
      if (!ids.includes(id) && !ids.includes('*')) return
      if (preparing) refreshPending = true
      else void load(notesOnly)
    },
    dispose: () => {
      abort.abort()
      notes?.dispose()
      clearTimeout(urlTimer)
      issue?.remove()
      fallback?.remove()
      stage?.dispose()
      connection?.close()
      if (document.fullscreenElement) void document.exitFullscreen()
    },
  }
}
