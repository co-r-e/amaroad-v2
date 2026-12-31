import { t, onLanguageChange } from '../i18n.ts'
import './filmstrip.css'
import { heading } from '../../shared/deck.ts'
import type { Slide, Summary } from '../../shared/schema.ts'
import { reduceMotion } from '../engine/motion.ts'
import type { AssetURL } from '../engine/surface.ts'
import { Thumbnails } from '../engine/thumbnails.ts'
import { button, element, preference, root } from './dom.ts'

const gap = 12
const chromeHeight = 40 // resize handle, page numbers and scrollbar
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))

export function filmstrip(visit: (index: number) => void, signal: AbortSignal) {
  const el = element('nav', 'filmstrip')
  el.id = 'filmstrip'
  el.ariaLabel = t.thumbnails
  const toggle = button(t.filmstrip, 'filmstrip', 'icon-button film-toggle')
  toggle.setAttribute('aria-controls', el.id)
  const grip = element('div', 'film-grip')
  grip.tabIndex = 0
  grip.setAttribute('role', 'separator')
  grip.setAttribute('aria-orientation', 'horizontal')
  grip.ariaLabel = t.filmHeight
  grip.title = t.resizeFilm
  const scroller = element('div', 'film-scroll')
  const track = element('div', 'film-track')
  scroller.append(track)
  el.append(grip, scroller)
  el.hidden = true
  toggle.hidden = true

  const thumbs = new Thumbnails()
  const items = new Map<number, HTMLButtonElement>()
  let slides: Slide[] = []
  let meta: Summary
  let url: AssetURL
  let current = -1
  let collapsed = preference('am-film-hidden') === '1'
  let preferred = Number(preference('am-film-height')) || 0
  let height = 0,
    pitch = 0,
    width = 0
  let pending = 0

  function clear() {
    cancelAnimationFrame(pending)
    thumbs.clear()
    items.clear()
    track.replaceChildren()
  }

  onLanguageChange(signal, () => {
    el.ariaLabel = t.thumbnails
    grip.ariaLabel = t.filmHeight
    grip.title = t.resizeFilm
    toggle.ariaLabel = toggle.title = collapsed ? t.showFilm : t.hideFilm
    for (const frame of track.querySelectorAll<HTMLElement>('[data-preview-error]'))
      frame.dataset.previewError = t.noPreview
    for (const [i, item] of items) item.title = item.ariaLabel = t.slide(i + 1, heading(slides[i], meta, i))
  })

  function make(i: number) {
    const label = t.slide(i + 1, heading(slides[i], meta, i))
    const item = button(label, undefined, 'film-item')
    item.dataset.page = String(i + 1)
    item.style.setProperty('--position', String(i))
    const box = element('div', 'cover')
    box.setAttribute('aria-hidden', 'true')
    box.append(thumbs.make(meta, slides[i], i, url))
    item.append(box, element('span', '', String(i + 1)))
    item.onclick = () => {
      item.blur()
      visit(i)
    }
    return item
  }

  // Keep a full-length scroll track, but only mount the visible pages and a
  // small buffer. A slide always has one thumbnail, including all its builds.
  function paint() {
    if (el.hidden || !pitch) return
    const left = scroller.scrollLeft
    const start = Math.max(0, Math.floor(left / pitch) - 2)
    const end = Math.min(slides.length, Math.ceil((left + width) / pitch) + 2)
    for (const [i, item] of items) {
      if (i >= start && i < end) continue
      thumbs.release(item.querySelector<HTMLElement>('.sheet')!)
      item.remove()
      items.delete(i)
    }
    let next: HTMLButtonElement | null = null
    // Browser scroll offsets are rounded to device pixels, item widths are fractional.
    const tabStop = clamp(current, Math.ceil((left - 1) / pitch), Math.floor((left + width + 1) / pitch) - 1)
    for (let i = end - 1; i >= start; i--) {
      let item = items.get(i)
      if (!item) {
        item = make(i)
        items.set(i, item)
        track.insertBefore(item, next)
      }
      if (i === current && !item.hasAttribute('aria-current')) item.setAttribute('aria-current', 'page')
      if (i !== current) item.removeAttribute('aria-current')
      const tabIndex = i === tabStop ? 0 : -1
      if (item.tabIndex !== tabIndex) item.tabIndex = tabIndex
      next = item
    }
  }

  function follow(smooth: boolean) {
    // Leave at least one future page visible on small screens.
    const before = clamp(Math.floor((width + 0.5) / pitch) - 2, 0, 2)
    const left = clamp((current - before) * pitch, 0, slides.length * pitch - width)
    // Long jumps should never load all the intervening images.
    const animate = smooth && !reduceMotion.matches && Math.abs(scroller.scrollLeft - left) <= width
    scroller.scrollTo({ left, behavior: animate ? 'smooth' : 'instant' })
    paint()
  }

  function recenter() {
    if (el.hidden) return
    cancelAnimationFrame(pending)
    if (reduceMotion.matches) return follow(false)
    pending = requestAnimationFrame(() => follow(true))
  }

  function select(index: number) {
    if (current === index) return
    current = index
    recenter()
  }

  function limits() {
    const minSlots = width < 480 ? 2 : 3
    const max = Math.max(
      1,
      Math.min(200, Math.floor(root.clientHeight * 0.23), Math.floor(((width / minSlots - gap) * 9) / 16)),
    )
    return { min: Math.min(44, max), max }
  }

  function layout(anchor?: number) {
    if (!slides.length) return
    // A fullscreen browser window still uses the normal player toolbar.
    const available = slides.length > 1 && !document.fullscreenElement
    toggle.hidden = !available
    toggle.ariaExpanded = String(!collapsed)
    toggle.ariaLabel = toggle.title = collapsed ? t.showFilm : t.hideFilm
    el.hidden = !available || collapsed
    if (el.hidden) {
      root.style.removeProperty('--film-height')
      clear()
      return
    }
    width = scroller.clientWidth
    if (!width) return
    const { min, max } = limits()
    const slots = clamp(Math.floor(width / 100), 3, 10)
    const standard = Math.min(108, ((width / slots - gap) * 9) / 16)
    height = clamp(preferred || standard, min, max)
    pitch = (height * 16) / 9 + gap
    grip.setAttribute('aria-valuemin', String(min))
    grip.setAttribute('aria-valuemax', String(max))
    grip.setAttribute('aria-valuenow', String(Math.round(height)))
    root.style.setProperty('--film-height', height + chromeHeight + 'px')
    track.style.width = pitch * slides.length + 'px'
    track.style.setProperty('--pitch', pitch + 'px')
    cancelAnimationFrame(pending)
    if (anchor === undefined) follow(false)
    else {
      scroller.scrollTo({ left: anchor * pitch, behavior: 'instant' })
      paint()
    }
  }

  scroller.addEventListener('scroll', paint, { passive: true })
  scroller.addEventListener('pointerdown', () => {
    cancelAnimationFrame(pending)
    // Freeze a running auto-scroll before the clicked page can move under the pointer.
    scroller.scrollTo({ left: scroller.scrollLeft, behavior: 'instant' })
  })
  scroller.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return
      cancelAnimationFrame(pending)
      if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || track.offsetWidth <= width) return
      e.preventDefault()
      scroller.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? width : 1)
    },
    { passive: false },
  )
  // A single tab stop enters the strip. Pick a different page without
  // changing the presentation until Enter or Space is pressed.
  track.onkeydown = (e) => {
    const target = e.target
    if (!(target instanceof HTMLButtonElement) || e.metaKey || e.ctrlKey || e.altKey) return
    const i = Number(target.dataset.page) - 1
    let to: number
    if (e.key === 'ArrowRight') to = i + 1
    else if (e.key === 'ArrowLeft') to = i - 1
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = slides.length - 1
    else return
    e.preventDefault()
    e.stopPropagation()
    const j = clamp(to, 0, slides.length - 1)
    const left = scroller.scrollLeft
    if (j * pitch < left || (j + 1) * pitch > left + width) {
      scroller.scrollLeft = j < i ? j * pitch : (j + 1) * pitch - width
      paint()
    }
    items.get(j)?.focus({ preventScroll: true })
  }
  toggle.onclick = () => {
    collapsed = !collapsed
    preference('am-film-hidden', collapsed ? '1' : '0')
    layout()
  }

  function setHeight(h?: number, anchor?: number) {
    const { min, max } = limits()
    preferred = h === undefined ? 0 : clamp(h, min, max)
    layout(anchor)
  }
  const save = () => preference('am-film-height', String(preferred))
  grip.ondblclick = () => {
    setHeight()
    save()
  }
  grip.onkeydown = (e) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter'].includes(e.key)) return
    e.stopPropagation()
    e.preventDefault()
    const { min, max } = limits()
    if (e.key === 'Enter') setHeight()
    else if (e.key === 'Home') setHeight(min)
    else if (e.key === 'End') setHeight(max)
    else setHeight(height + (e.key === 'ArrowUp' ? 8 : -8))
    save()
  }
  grip.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    e.preventDefault()
    grip.setPointerCapture(e.pointerId)
    const initial = height
    const top = grip.getBoundingClientRect().top
    const style = getComputedStyle(root)
    const maxWidth = root.clientWidth - 2 * parseFloat(style.getPropertyValue('--gutter'))
    const edge = root.getBoundingClientRect().top + parseFloat(style.paddingTop) + (maxWidth * 9) / 16
    // When the slide is width-limited the whole stack is centered vertically.
    // Each extra pixel of strip height moves the handle up only half a pixel.
    const distance = (y: number) => y + Math.max(0, y - edge)
    const left = scroller.scrollLeft
    let anchor: number | undefined
    if (current * pitch < left - 1 || (current + 1) * pitch > left + width + 1) {
      // Keep the browsing position when resizing away from the current page.
      anchor = left + width >= scroller.scrollWidth - 1 ? slides.length : left / pitch
    }
    grip.onpointermove = (move) => {
      if (move.pointerId === e.pointerId)
        setHeight(initial + distance(top) - distance(top + move.clientY - e.clientY), anchor)
    }
  }
  grip.onlostpointercapture = () => {
    grip.onpointermove = null
    save()
  }

  const resize = () => layout()
  const observer = new ResizeObserver(resize)
  observer.observe(root)
  document.addEventListener('fullscreenchange', resize, { signal })
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect()
      clear()
      root.style.removeProperty('--film-height')
    },
    { once: true },
  )
  return {
    el,
    toggle,
    recenter,
    select,
    mount(pages: Slide[], summary: Summary, source: AssetURL, index: number) {
      clear()
      slides = pages
      meta = summary
      url = source
      current = index
      layout()
    },
  }
}
