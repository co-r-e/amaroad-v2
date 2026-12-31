import { t } from '../i18n.ts'
import './speaker-notes.css'
import { heading } from '../../shared/deck.ts'
import type { Cursor } from '../../shared/navigation.ts'
import type { Slide, Summary } from '../../shared/schema.ts'
import type { SpeakerNote } from '../../shared/speaker-notes.ts'
import { button, element, labelButton } from './dom.ts'
import { renderNote } from './note-links.ts'

function entry(note: SpeakerNote, edit: () => void) {
  const block = element('article', 'note-entry')
  const title = element('h4')
  if (note.step) title.append(element('span', 'note-step', String(note.step)))
  if (note.title) title.append(note.title)
  const pencil = button(t.editNote, 'rename', 'icon-button note-edit', false, 16)
  pencil.onclick = edit
  title.append(pencil)
  const body = element('p')
  renderNote(body, note.text)
  block.append(title, body)
  return block
}

export function speakerNotes(edit: (note?: SpeakerNote) => void) {
  const toggle = button(t.notes, 'notes', 'notes-toggle', true, 17)
  toggle.title = t.notes
  const panel = element('aside', 'speaker-notes')
  panel.id = 'speaker-notes'
  panel.ariaLabel = t.notes
  panel.inert = true
  toggle.setAttribute('aria-controls', panel.id)
  toggle.ariaExpanded = 'false'
  const head = element('header')
  const add = button(t.addHere, 'plus', 'icon-button')
  add.onclick = () => edit()
  const close = button(t.closeNotes, 'close', 'icon-button', false, 20)
  head.append(element('h2', '', t.notes), add, close)
  const list = element('div', 'notes-scroll')
  list.tabIndex = 0
  panel.append(head, list)

  let slides: Slide[]
  let entries: SpeakerNote[]
  let meta: Summary
  let cursor: Cursor
  let active: HTMLElement | undefined
  const blocks = new Map<SpeakerNote, HTMLElement>()
  const groups = new Map<number, { title: HTMLElement; steps: Map<number, HTMLElement> }>()

  function render() {
    const byId = new Map<string, SpeakerNote[]>()
    for (const note of entries) {
      const items = byId.get(note.slideId) ?? []
      items.push(note)
      byId.set(note.slideId, items)
    }
    const content = document.createDocumentFragment()
    slides.forEach((slide, index) => {
      const notes = slide.id && byId.get(slide.id)
      if (!notes) return
      const section = element('section')
      const title = element('h3')
      title.append(element('span', '', 'P.' + (index + 1)), heading(slide, meta, index))
      section.append(title)
      const steps = new Map<number, HTMLElement>()
      for (const note of notes.sort((a, b) => (a.step ?? 0) - (b.step ?? 0))) {
        const block = entry(note, () => edit(note))
        blocks.set(note, block)
        if (note.step && !steps.has(note.step)) steps.set(note.step, block)
        section.append(block)
      }
      groups.set(index, { title, steps })
      content.append(section)
    })
    list.replaceChildren(content)
  }
  function follow(realign = false) {
    const group = groups.get(cursor.index)
    const target = group?.steps.get(cursor.step + 1) ?? group?.title
    if (target === active && !realign) return
    active?.removeAttribute('aria-current')
    active = target
    if (!group || !target) return
    target.setAttribute('aria-current', target === group.title ? 'page' : 'step')
    list.scrollTop =
      target === group.title
        ? group.title.parentElement!.offsetTop
        : target.offsetTop - group.title.offsetHeight
  }
  // Exiting fullscreen or changing width can move a note without changing the cursor.
  const resize = new ResizeObserver(() => {
    if (!panel.inert && list.clientWidth) follow(true)
  })
  function setOpen(open: boolean) {
    if (!open && panel.contains(document.activeElement)) toggle.focus({ preventScroll: true })
    toggle.ariaExpanded = String(open)
    panel.inert = !open
    panel.classList.toggle('is-open', open)
    if (open) {
      if (!groups.size) render()
      follow(true)
      resize.observe(list)
    } else resize.disconnect()
  }
  toggle.onclick = () => setOpen(panel.inert)
  close.onclick = () => setOpen(false)
  return {
    toggle,
    panel,
    translate() {
      labelButton(toggle, t.notes)
      toggle.title = panel.ariaLabel = t.notes
      head.querySelector('h2')!.textContent = t.notes
      labelButton(close, t.closeNotes)
      add.ariaLabel = t.addHere
      add.title = t.notePage(cursor.index + 1)
      for (const pencil of list.querySelectorAll<HTMLButtonElement>('.note-edit'))
        labelButton(pencil, t.editNote)
    },
    reveal(index: number) {
      setOpen(true)
      const item = entries[index]
      const article = blocks.get(item)
      if (!article) return
      const title = article.parentElement!.querySelector('h3')!
      list.scrollTop = article.offsetTop - title.offsetHeight
    },
    dispose() {
      resize.disconnect()
      toggle.remove()
      panel.remove()
    },
    dismiss() {
      if (panel.inert) return false
      setOpen(false)
      return true
    },
    mount(pages: Slide[], notes: SpeakerNote[], summary: Summary) {
      slides = pages
      entries = notes
      meta = summary
      groups.clear()
      blocks.clear()
      list.replaceChildren()
      active = undefined
      if (!panel.inert) render()
    },
    select(position: Cursor) {
      cursor = position
      add.hidden = !slides[cursor.index].id
      add.title = t.notePage(cursor.index + 1)
      if (!panel.inert) follow()
    },
  }
}
