import { t } from '../i18n.ts'
import type { DocumentData } from '../../shared/schema.ts'
import { fillText, heading, summarize } from '../../shared/deck.ts'
import { Thumbnails } from '../engine/thumbnails.ts'
import type { AssetURL } from '../engine/surface.ts'
import { element, modal } from './dom.ts'
import { searchBox } from './library.ts'

function indexSlides(data: DocumentData) {
  const { slides } = data.deck
  const meta = summarize(data)
  const all = slides.map((s, i) => {
    const name = heading(s, meta, i)
    const keywords = [
      name,
      s.id ?? '',
      ...s.layers.map((l) => (l.type === 'text' ? fillText(l.text, meta, i) : '')),
    ]
      .join(' ')
      .normalize('NFKC')
      .toLowerCase()
    return { i, name, keywords }
  })
  return { slides, meta, all }
}

export function overview(data: DocumentData, current: number, url: AssetURL, visit: (i: number) => void) {
  let entries = indexSlides(data)
  const d = modal(t.overview, 'overview')
  const { label, search } = searchBox(t.searchSlides)
  label.querySelector('kbd')?.remove()
  d.querySelector('h2')!.after(label)
  const thumbs = new Thumbnails()
  const grid = element('div', 'page-grid')
  // Keep every page reachable by scrolling and Tab. Only mount the expensive
  // slide layers within about one extra row of the visible grid.
  const previews = new IntersectionObserver(
    (changes) => {
      for (const { target, isIntersecting } of changes) {
        if (!d.open || !target.isConnected) continue
        const card = target as HTMLButtonElement
        const box = card.querySelector<HTMLElement>('.cover')!
        const frame = box.firstElementChild as HTMLElement | null
        if (isIntersecting && !frame) {
          const i = Number(card.dataset.page) - 1
          box.append(thumbs.make(entries.meta, entries.slides[i], i, url))
        } else if (!isIntersecting && frame) {
          thumbs.release(frame)
          frame.remove()
        }
      }
    },
    { root: grid, rootMargin: '220px 0px' },
  )
  function clear() {
    previews.disconnect()
    thumbs.clear()
  }
  d.addEventListener('close', clear, { once: true })
  function showCurrent() {
    const active = grid.querySelector<HTMLButtonElement>('[aria-current]')
    if (!active) return
    // Keep the current page near the middle, starting with a complete row
    // instead of a strip of captions from the preceding row.
    const top = active.offsetTop - (grid.clientHeight - active.offsetHeight) / 2
    let first = active
    while (
      first.previousElementSibling instanceof HTMLButtonElement &&
      first.previousElementSibling.offsetTop >= top
    ) {
      first = first.previousElementSibling
    }
    first.scrollIntoView({ block: 'start' })
  }
  function render(refresh = false) {
    const { slides, all } = entries
    const scroll = refresh ? grid.scrollTop : 0
    const focus = refresh ? grid.querySelector<HTMLButtonElement>('.page-card:focus') : null
    const q = search.value.trim().normalize('NFKC').toLowerCase()
    const items = all.filter((item) => !q || item.keywords.includes(q) || String(item.i + 1) === q)
    if (/^[0-9]+$/.test(q)) items.sort((a, b) => Number(b.i + 1 === +q) - Number(a.i + 1 === +q))
    clear()
    const cards = document.createDocumentFragment()
    for (const { i, name } of items) {
      const b = element('button', 'page-card')
      b.type = 'button'
      b.dataset.page = String(i + 1)
      if (slides[i].id) b.dataset.slideId = slides[i].id
      b.setAttribute('aria-label', t.slide(i + 1, name))
      if (i === current) b.setAttribute('aria-current', 'page')
      const box = element('div', 'cover')
      box.setAttribute('aria-hidden', 'true')
      const caption = element('span', 'page-caption')
      caption.append(element('strong', '', String(i + 1)), element('span', '', name))
      b.append(box, caption)
      b.onclick = () => {
        d.close()
        visit(i)
      }
      cards.append(b)
      previews.observe(b)
    }
    if (!items.length) cards.append(element('p', 'empty', t.noSlides))
    grid.replaceChildren(cards)
    grid.scrollTop = scroll
    if (focus) {
      const id = focus.dataset.slideId
      const match = Array.from(grid.querySelectorAll<HTMLButtonElement>('.page-card')).find((el) =>
        id ? el.dataset.slideId === id : el.dataset.page === focus.dataset.page,
      )
      const restore = match ?? search
      restore.focus({ preventScroll: true })
    }
  }
  search.oninput = () => {
    render()
    if (!search.value.trim()) showCurrent()
  }
  search.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
    e.preventDefault()
    e.stopPropagation()
    grid.querySelector('button')?.click()
  }
  d.append(grid)
  render()
  d.showModal()
  search.focus()
  showCurrent()
  return {
    dialog: d,
    refresh(doc: DocumentData, index: number, assets: AssetURL) {
      if (!d.open) return
      entries = indexSlides(doc)
      url = assets
      current = index
      render(true)
    },
    select(index: number) {
      if (!d.open || current === index) return
      current = index
      grid.querySelector('[aria-current]')?.removeAttribute('aria-current')
      grid.querySelector('[data-page="' + (current + 1) + '"]')?.setAttribute('aria-current', 'page')
    },
  }
}
