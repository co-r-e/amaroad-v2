import { t } from '../i18n.ts'
import { suffixedTitle } from '../../shared/deck.ts'
import type { DocumentData, Summary } from '../../shared/schema.ts'
import { api, request } from '../api.ts'
import { button, element, menu, modal, report, shortcutHelp, toast } from './dom.ts'
import { shareDialog } from './share.ts'

type Details = Pick<Summary, 'title' | 'id' | 'revision'>

export function openDeck(id: string, index = 0) {
  location.hash = '/' + id + '/' + (index + 1)
}
export function home() {
  location.hash = '/'
}

async function copyForAgent(deck: Details) {
  const text = t.agent(deck.title, deck.id)
  try {
    await navigator.clipboard.writeText(text)
    toast(() => t.agentCopied)
  } catch {
    const d = modal(t.agentInstructions)
    const area = element('textarea', 'copy-area')
    area.readOnly = true
    area.value = text
    d.append(area)
    d.showModal()
    area.select()
  }
}

let printing: { id: string; notice: HTMLElement; progress: string } | undefined
export function printProgress({ id, done, total }: { id: string; done: number; total: number }) {
  if (printing?.id !== id) return
  printing.progress = '  ' + done + ' / ' + total
  printing.notice.querySelector('span')!.textContent = t.exporting + printing.progress
}
export async function download(deck: Details) {
  if (printing) {
    toast(() => t.exporting)
    return
  }
  const controller = new AbortController()
  const notice = toast(
    () => t.exporting + (printing?.progress ?? '…'),
    { label: () => t.abort, run: () => controller.abort() },
    0,
  )
  printing = { id: deck.id, notice, progress: '…' }
  notice.classList.add('busy')
  try {
    const result = await request(
      'decks/' + deck.id + '/pdf',
      { revision: deck.revision },
      'POST',
      controller.signal,
    )
    const a = element('a')
    a.href = URL.createObjectURL(await result.blob())
    a.download = deck.title.replace(/[\\/:*?"<>|]/g, '_') + '.pdf'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    toast(() => t.exported)
  } catch (e) {
    if (controller.signal.aborted) toast(() => t.exportCanceled)
    else report(e)
  } finally {
    printing = undefined
    notice.remove()
  }
}

export function editDialog(
  action: 'new' | 'rename' | 'duplicate' | 'trash',
  changed: () => void,
  deck?: Details,
) {
  const prompt = {
    new: [t.newDeck, t.create],
    rename: [t.rename, t.save],
    duplicate: [t.duplicate, t.duplicate],
    trash: [t.trash, t.move],
  }[action]
  const d = modal(prompt[0])
  const form = element('form', 'editor')
  const input = element('input', 'field')
  input.type = 'text'
  input.placeholder = t.enterTitle
  input.maxLength = 120
  input.autocomplete = 'off'
  input.ariaLabel = t.title
  input.value = action === 'duplicate' ? suffixedTitle(deck!.title, t.copySuffix) : (deck?.title ?? '')
  if (action === 'trash') form.append(element('p', '', t.confirmTrash(deck!.title)))
  else {
    const label = element('label', 'field-label', t.title)
    label.append(input)
    form.append(label)
  }
  if (action === 'new') {
    const options = element('fieldset', 'theme-options')
    options.append(element('legend', 'field-label', t.background))
    for (const dark of [false, true]) {
      const l = element('label')
      const check = element('input')
      check.type = 'radio'
      check.name = 'theme'
      check.value = dark ? 'dark' : 'light'
      check.checked = !dark
      l.append(check, element('span', 'theme ' + check.value, dark ? t.dark : t.light))
      options.append(l)
    }
    form.append(options)
  }
  const actions = element('div', 'dialog-actions')
  const cancel = button(t.cancel, undefined, 'secondary', true)
  cancel.onclick = () => d.close()
  const submit = button(prompt[1], undefined, 'primary' + (action === 'trash' ? ' red' : ''), true)
  submit.type = 'submit'
  const update = () => {
    submit.disabled = !input.value.trim()
  }
  input.oninput = update
  update()
  actions.append(cancel, submit)
  const error = element('p', 'error')
  error.setAttribute('role', 'alert')
  form.append(error, actions)
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (submit.disabled) return
    submit.disabled = true
    form.inert = true
    d.oncancel = (e) => e.preventDefault()
    const headerClose = d.querySelector('button')!
    headerClose.disabled = true
    const dismiss = d.onclick
    d.onclick = null
    try {
      const title = input.value.trim()
      if (action === 'new') {
        const data = await api<DocumentData>('decks', {
          title,
          dark: new FormData(form).get('theme') === 'dark',
        })
        openDeck(data.id)
        toast(
          () => t.saved,
          { label: () => t.copyAgent, run: () => void copyForAgent({ ...data, title }) },
          8500,
        )
      } else if (action === 'rename') {
        await api('decks/' + deck!.id, { title, revision: deck!.revision }, 'PATCH')
        changed()
      } else if (action === 'duplicate') {
        const data = await api<DocumentData>('decks/' + deck!.id + '/duplicate', {
          title,
          revision: deck!.revision,
        })
        changed()
        toast(() => t.duplicated, { label: () => t.open, run: () => openDeck(data.id) })
      } else {
        const { key } = await api<{ key: string }>(
          'decks/' + deck!.id,
          { revision: deck!.revision },
          'DELETE',
        )
        changed()
        toast(
          () => t.trashed,
          { label: () => t.undo, run: () => void api('restore', { key }).then(changed).catch(report) },
          9000,
        )
      }
      d.close()
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : String(e)
      form.inert = false
      d.oncancel = null
      headerClose.disabled = false
      d.onclick = dismiss
      update()
    }
  }
  d.append(form)
  d.showModal()
  if (action === 'trash') cancel.focus()
  else {
    input.focus()
    input.select()
  }
}

export function actions(deck: Details, changed: () => void, library: boolean, addNote?: () => void) {
  const b = button(t.actions(deck.title), 'more', 'icon-button more', false, 21)
  b.setAttribute('aria-haspopup', 'menu')
  b.onclick = () =>
    menu(b, [
      { label: t.rename, icon: 'rename', action: () => editDialog('rename', changed, deck) },
      { label: t.duplicate, icon: 'copy', action: () => editDialog('duplicate', changed, deck) },
      { label: t.share, icon: 'share', action: () => shareDialog(deck) },
      ...(addNote ? [{ label: t.addNote, icon: 'notes' as const, action: addNote }] : []),
      { label: t.copyAgent, icon: 'agent', action: () => void copyForAgent(deck) },
      ...(library
        ? [
            { label: t.exportPdf, icon: 'download' as const, action: () => void download(deck) },
            {
              label: t.trash,
              icon: 'trash' as const,
              danger: true,
              line: true,
              action: () => editDialog('trash', changed, deck),
            },
          ]
        : [{ label: t.keys, icon: 'help' as const, action: shortcutHelp }]),
    ])
  return b
}
