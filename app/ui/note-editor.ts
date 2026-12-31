import { t } from '../i18n.ts'
import type { SpeakerNote } from '../../shared/speaker-notes.ts'
import { button, element, modal } from './dom.ts'
import { noteLink, noteLinks, noteURL, renderNote } from './note-links.ts'

function field(label: string, control: HTMLInputElement | HTMLTextAreaElement) {
  const el = element('label', 'field-label', label)
  el.append(control)
  return el
}

function linkDialog(body: HTMLTextAreaElement) {
  const text = body.value
  const from = body.selectionStart
  const to = body.selectionEnd
  const link = [...noteLinks(text)].find((l) => from >= l.start && to <= l.end)
  const selected = text.slice(from, to)
  const bold = !link && /^\*\*[^*\n]+\*\*$/.test(selected)
  const start = link?.start ?? (bold ? from + 2 : from)
  const end = link?.end ?? (bold ? to - 2 : to)
  const original = text.slice(start, end)
  const d = modal(link ? t.editLink : t.addLink, 'note-link-dialog')
  const form = element('form', 'editor')
  const label = element('input', 'field')
  const url = element('input', 'field')
  label.placeholder = t.linkPlaceholder
  label.value = link?.label ?? original.replaceAll('\n', ' ')
  url.type = 'url'
  url.placeholder = 'https://'
  url.autocomplete = 'off'
  url.spellcheck = false
  url.value = link?.url ?? (noteURL(original) ? original : '')
  const error = element('p', 'error')
  error.setAttribute('role', 'alert')
  const controls = element('div', 'dialog-actions')
  const cancel = button(t.cancel, undefined, 'secondary', true)
  const apply = button(t.apply, undefined, 'primary', true)
  apply.type = 'submit'
  cancel.onclick = () => d.close()
  const insert = (value: string) => {
    if (text.length - (end - start) + value.length > body.maxLength) {
      error.textContent = t.noteLimit
      return
    }
    // Restore the textarea before replacing the selection. Closing a modal
    // restores its opener's selection and would otherwise reset the caret.
    d.close()
    body.focus()
    body.setRangeText(value, start, end, 'end')
    body.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (link) {
    const unlink = button(t.unlink, undefined, 'unlink', true)
    unlink.onclick = () => insert(link.label)
    controls.append(unlink)
  }
  controls.append(cancel, apply)
  form.noValidate = true
  form.onsubmit = (e) => {
    e.preventDefault()
    const href = noteURL(url.value)
    if (!href) {
      error.textContent = t.invalidUrl
      url.focus()
      return
    }
    insert(noteLink(label.value.trim() || url.value.trim(), url.value.trim()))
  }
  form.append(field(t.displayText, label), field('URL', url), error, controls)
  d.append(form)
  d.showModal()
  const focus = label.value ? url : label
  focus.focus()
  focus.select()
}

export function editNote(
  original: SpeakerNote,
  page: number,
  saveNote: (note: SpeakerNote | null) => Promise<void>,
) {
  const adding = !original.text
  const d = modal(adding ? t.addNote : t.editNote, 'note-dialog')
  const form = element('form', 'editor')
  const context = element('p', 'note-context', 'P.' + page + (original.step ? t.noteStep(original.step) : ''))
  const title = element('input', 'field')
  title.value = original.title ?? ''
  title.maxLength = 300
  title.placeholder = t.optional
  const body = element('textarea', 'field')
  body.maxLength = 20000
  body.placeholder = t.notePlaceholder
  body.value = original.text
  body.id = 'note-text'
  body.onpaste = (e) => {
    const url = e.clipboardData?.getData('text/plain').trim()
    const selection = body.value.slice(body.selectionStart, body.selectionEnd)
    if (!url || !noteURL(url) || !selection || /[\n\[\]]/.test(selection)) return
    if ([...noteLinks(body.value)].some((l) => l.start < body.selectionEnd && l.end > body.selectionStart))
      return
    const value = /^\*\*[^*\n]+\*\*$/.test(selection)
      ? '**' + noteLink(selection.slice(2, -2), url) + '**'
      : noteLink(selection, url)
    if (body.value.length - selection.length + value.length > body.maxLength) return
    e.preventDefault()
    body.setRangeText(value, body.selectionStart, body.selectionEnd, 'end')
    body.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const area = element('div', 'note-area')
  const tools = element('div', 'note-tools')
  const textLabel = element('label', 'field-label', t.body)
  textLabel.htmlFor = body.id
  const link = button(t.link, 'link', 'note-link-tool', true, 16)
  link.title = t.linkHint
  link.onclick = () => linkDialog(body)
  tools.append(textLabel, link)
  area.append(tools, body)
  const preview = element('div', 'note-preview')
  const output = element('p')
  preview.append(element('div', 'field-label', t.preview), output)
  const error = element('p', 'error')
  error.setAttribute('role', 'alert')
  const controls = element('div', 'dialog-actions')
  const cancel = button(t.cancel, undefined, 'secondary', true)
  const save = button(t.save, undefined, 'primary', true)
  save.title = t.saveHint
  save.type = 'submit'
  let busy = false
  const dirty = () => title.value !== (original.title ?? '') || body.value !== original.text
  const update = () => {
    save.disabled = busy || !body.value.trim() || !dirty()
    preview.hidden = !body.value.trim()
    renderNote(output, body.value)
  }
  const submit = async (note: SpeakerNote | null) => {
    if (busy) return
    busy = true
    form.inert = true
    error.textContent = ''
    try {
      await saveNote(note)
      d.close()
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : String(e)
      busy = false
      form.inert = false
      update()
      error.scrollIntoView({ block: 'nearest' })
    }
  }
  if (!adding) {
    const remove = button(t.removeNote, 'trash', 'icon-button note-remove')
    remove.onclick = () => {
      if (window.confirm(t.confirmDelete)) void submit(null)
    }
    controls.append(remove)
  }
  cancel.onclick = () => d.close()
  controls.append(cancel, save)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!save.disabled)
      void submit({ ...original, title: title.value.trim() || undefined, text: body.value.trim() })
  }
  form.oninput = update
  d.onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229 || (!e.metaKey && !e.ctrlKey) || e.altKey) return
    if (e.key.toLowerCase() === 'k' && e.target === body) {
      e.preventDefault()
      link.click()
    } else if (e.key.toLowerCase() === 's' || e.key === 'Enter') {
      e.preventDefault()
      save.click()
    }
  }
  title.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      body.focus()
    }
  }
  const dismiss = () => {
    if (!busy && (!dirty() || window.confirm(t.discard))) d.close()
  }
  d.onclick = null
  d.querySelector('button')!.onclick = dismiss
  d.oncancel = (e) => {
    e.preventDefault()
    dismiss()
  }
  const beforeUnload = (e: BeforeUnloadEvent) => {
    if (dirty() && d.open) e.preventDefault()
  }
  window.addEventListener('beforeunload', beforeUnload)
  d.addEventListener('close', () => window.removeEventListener('beforeunload', beforeUnload), { once: true })
  form.append(context, field(t.heading, title), area, preview, error, controls)
  d.append(form)
  update()
  d.showModal()
  body.focus()
}
