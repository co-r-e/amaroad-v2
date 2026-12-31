import { t, onLanguageChange, language } from '../i18n.ts'
import { ja } from '../locales/ja.ts'
import { languageButton } from './language.ts'
import { sampleDeckIds } from '../../shared/deck.ts'
import type { Library, Summary } from '../../shared/schema.ts'
import { Thumbnails } from '../engine/thumbnails.ts'
import { deckURL } from '../engine/surface.ts'
import { actions, editDialog } from './actions.ts'
import { appearanceButton, onAppearanceChange } from './appearance.ts'
import { element, button, labelButton, root, menu, preference, report, shortcutHelp } from './dom.ts'
import { icon } from './icons.ts'
import { shareButton } from './share.ts'
import { api } from '../api.ts'
import logo from '../amaroad-logo.svg'
import whiteLogo from '../amaroad-logo-white.svg'

export function searchBox(placeholder: string) {
  const label = element('label', 'search')
  label.innerHTML = icon('search', 17)
  const search = element('input')
  search.type = 'search'
  search.ariaLabel = search.placeholder = placeholder
  search.autocomplete = 'off'
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
  label.append(search, element('kbd', '', isMac ? '⌘ K' : 'Ctrl K'))
  return { label, search }
}

const orders = ['byDate', 'byName', 'byCount'] as const
function dates() {
  return new Intl.DateTimeFormat(language, { year: 'numeric', month: '2-digit', day: '2-digit' })
}
const normalize = (s: string) => s.normalize('NFKC').toLocaleLowerCase().trim()

export function library() {
  document.body.className = 'library'
  document.title = 'Amaroad2'
  const abort = new AbortController()
  const thumbs = new Thumbnails()
  const header = element('header', 'library-top')
  const inner = element('div', 'wrap header-inner')
  const brand = element('img', 'brand')
  brand.alt = 'Amaroad2'
  onAppearanceChange(abort.signal, () => {
    brand.src = document.documentElement.dataset.theme === 'dark' ? whiteLogo : logo
  })
  const { label, search } = searchBox(t.searchDecks)
  const add = button(t.newDeck, 'plus', 'primary add', true, 19)
  inner.append(
    brand,
    label,
    languageButton(abort.signal),
    appearanceButton(abort.signal),
    shareButton(abort.signal),
    add,
  )
  header.append(inner)
  const section = element('section', 'wrap library-main')
  const toolbar = element('div', 'toolbar')
  const title = element('h1', '', t.library)
  const count = element('span', 'library-count')
  title.append(count)
  const order = element('button', 'sort')
  order.type = 'button'
  order.setAttribute('aria-haspopup', 'menu')
  let dateFormat = dates()
  let orderByTitle = new Intl.Collator(language, { numeric: true })
  // Earlier builds stored the Japanese menu label as the sort preference.
  const savedOrder = preference('am-order')
  let sort = Math.max(
    0,
    orders.findIndex((key) => key === savedOrder || ja[key] === savedOrder),
  )
  let list = preference('am-layout') === 'list'
  const views = element('div', 'views')
  const gridView = button(t.gridView, 'grid', 'icon-button')
  const listView = button(t.listView, 'list', 'icon-button')
  views.append(gridView, listView)
  toolbar.append(title, order, views)
  const grid = element('div', 'gallery')
  const issues = element('div', 'issues')
  section.append(toolbar, issues, grid)
  root.replaceChildren(header, section)
  let libraryData: Library = { items: [], issues: [] }
  let revision = 0

  function card(deck: Summary) {
    const item = element('article', 'item')
    const link = element('a', 'card-link')
    link.href = '#/' + deck.id + '/1'
    link.setAttribute('aria-label', deck.title)
    const cover = element('div', 'cover')
    cover.setAttribute('aria-hidden', 'true')
    const art = thumbs.make(deck, deck.cover, 0, deckURL(deck.id, deck.revision + '-' + revision))
    cover.append(art)
    const caption = element('div', 'caption')
    const heading = element('div', 'deck-heading')
    // Sample classification is independent of a temporary share link.
    const sample = sampleDeckIds.includes(deck.id)
    const visibility = element('span', 'deck-visibility' + (sample ? ' sample' : ''))
    visibility.title = sample ? t.sample : t.privateDeck
    visibility.setAttribute('role', 'img')
    visibility.ariaLabel = visibility.title
    visibility.innerHTML = icon(sample ? 'globe' : 'lock', 16)
    link.setAttribute('aria-description', visibility.title)
    const name = element('h2', '', deck.title)
    name.title = deck.title
    heading.append(visibility, name)
    const meta = element('div', 'meta')
    const date = element('time', '', dateFormat.format(deck.modified))
    date.dateTime = new Date(deck.modified).toISOString()
    meta.append(element('span', '', t.slides(deck.count)), date)
    caption.append(heading, meta)
    link.append(cover, caption)
    item.append(
      link,
      actions(deck, () => void load(), true),
    )
    return item
  }
  function render() {
    const needle = normalize(search.value)
    const items = libraryData.items.filter((d) => normalize(d.title + ' ' + d.id).includes(needle))
    items.sort(
      (a, b) =>
        (sort === 0
          ? b.modified - a.modified
          : sort === 1
            ? orderByTitle.compare(a.title, b.title)
            : b.count - a.count) || a.id.localeCompare(b.id),
    )
    count.textContent = String(items.length)
    order.innerHTML = t[orders[sort]] + icon('down', 15)
    grid.classList.toggle('rows', list)
    listView.setAttribute('aria-pressed', String(list))
    gridView.setAttribute('aria-pressed', String(!list))
    const focus = document.activeElement?.closest('article')?.querySelector('a')?.hash
    thumbs.clear()
    grid.replaceChildren(...items.map(card))
    if (focus)
      Array.from(grid.querySelectorAll('a'))
        .find((a) => a.hash === focus)
        ?.focus({ preventScroll: true })
    if (!items.length) {
      const blank = element('div', 'empty')
      const action = button(needle ? t.clearSearch : t.newDeck, needle ? 'close' : 'plus', 'secondary', true)
      action.onclick = () => {
        if (needle) {
          search.value = ''
          render()
          search.focus()
        } else add.click()
      }
      blank.append(element('p', '', needle ? t.noMatches : t.emptyLibrary), action)
      grid.append(blank)
    }
    issues.replaceChildren(...libraryData.issues.map((issue) => element('p', 'error', issue.message)))
  }
  let serial = 0
  async function load() {
    const n = ++serial
    try {
      const data = await api<Library>('decks')
      if (abort.signal.aborted || n !== serial) return
      libraryData = data
      revision++
      render()
    } catch (e) {
      report(e)
    }
  }
  add.onclick = () => editDialog('new', () => void load())
  gridView.onclick = listView.onclick = (e) => {
    list = e.currentTarget === listView
    preference('am-layout', list ? 'list' : 'grid')
    render()
  }
  order.onclick = () =>
    menu(
      order,
      orders.map((key, i) => ({
        label: t[key],
        selected: i === sort,
        action: () => {
          sort = i
          preference('am-order', key)
          render()
        },
      })),
    )
  onLanguageChange(abort.signal, () => {
    search.ariaLabel = search.placeholder = t.searchDecks
    title.replaceChildren(t.library, count)
    labelButton(add, t.newDeck)
    labelButton(gridView, t.gridView)
    labelButton(listView, t.listView)
    dateFormat = dates()
    orderByTitle = new Intl.Collator(language, { numeric: true })
    render()
    if (libraryData.issues.length) void load()
  })
  search.oninput = render
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.keyCode === 229 || document.querySelector('dialog[open],.menu')) return
      if ((e.metaKey || e.ctrlKey) && ['k', 'o'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        search.focus()
        search.select()
      } else if (e.target === search) {
        if (e.key === 'Enter') grid.querySelector('a')?.click()
        if (e.key === 'Escape' && !search.value) search.blur()
      } else if (e.key === '/') {
        e.preventDefault()
        search.focus()
      } else if (e.key === '?') shortcutHelp()
    },
    { signal: abort.signal },
  )
  void load()
  return {
    refresh: () => void load(),
    dispose: () => {
      abort.abort()
      thumbs.clear()
    },
  }
}
