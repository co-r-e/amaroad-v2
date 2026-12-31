import { t } from '../i18n.ts'
import { icon, type Icon } from './icons.ts'

export const root = document.querySelector<HTMLElement>('#app')!
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (text !== undefined) el.textContent = text
  return el
}
export function button(label: string, sym: Icon | undefined, className: string, showText = false, size = 18) {
  const b = element('button', className)
  b.type = 'button'
  if (sym) b.innerHTML = icon(sym, size)
  if (showText) b.append(element('span'))
  labelButton(b, label)
  return b
}

export function labelButton(b: HTMLButtonElement, label: string) {
  b.ariaLabel = label
  const text = b.querySelector('span')
  if (text) text.textContent = label
  else b.title = label
}

// Blocking browser storage should only affect the view preferences, never
// prevent opening a library stored on disk.
export function preference(key: string, value?: string) {
  try {
    if (value === undefined) return localStorage.getItem(key)
    localStorage.setItem(key, value)
  } catch {
    return null
  }
}

const notices = new WeakMap<Element, () => void>()
export function translateNotices() {
  for (const bar of document.querySelectorAll('#notices .toast')) notices.get(bar)?.()
}

export function toast(
  text: string | (() => string),
  action?: { label: () => string; run: () => void },
  timeout = 4300,
) {
  const bar = element('div', 'toast')
  const message = element('span')
  bar.append(message)
  const b = action && button(action.label(), undefined, '', true)
  if (b) {
    b.onclick = () => {
      bar.remove()
      action.run()
    }
    bar.append(b)
  }
  const close = button(t.close, 'close', 'icon-button', false, 15)
  close.onclick = () => bar.remove()
  bar.append(close)
  const render = () => {
    message.textContent = typeof text === 'string' ? text : text()
    if (b) labelButton(b, action.label())
    labelButton(close, t.close)
  }
  notices.set(bar, render)
  render()
  document.getElementById('notices')!.append(bar)
  if (timeout) window.setTimeout(() => bar.remove(), timeout)
  return bar
}
export function report(error: unknown) {
  toast(error instanceof Error ? error.message : String(error), undefined, 8000)
}

export function modal(title: string, extra = '') {
  closeMenu()
  const dialog = element('dialog', 'dialog ' + extra)
  const top = element('header', 'dialog-head')
  const close = button(t.close, 'close', 'icon-button', false, 20)
  const heading = element('h2', '', title)
  top.append(heading, close)
  close.onclick = () => dialog.close()
  dialog.setAttribute('aria-label', title)
  dialog.append(top)
  dialog.onclick = (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        dialog.close()
    }
  }
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  return dialog
}

type Item = {
  label: string
  lang?: string
  icon?: Icon
  action: () => void
  line?: boolean
  danger?: boolean
  selected?: boolean
}
let dismiss: (restore?: boolean) => void = () => {}
export function closeMenu() {
  dismiss()
}
export function menu(trigger: HTMLButtonElement, items: Item[]) {
  const open = trigger.getAttribute('aria-expanded') === 'true'
  closeMenu()
  if (open) return
  const panel = element('div', 'menu')
  panel.setAttribute('role', 'menu')
  trigger.setAttribute('aria-expanded', 'true')
  const buttons = items.map((item) => {
    const b = button(
      item.label,
      item.icon,
      'menu-item' + (item.danger ? ' danger' : '') + (item.line ? ' divided' : ''),
      true,
      16,
    )
    if (item.lang) b.lang = item.lang
    if (item.selected === undefined) b.setAttribute('role', 'menuitem')
    else {
      b.setAttribute('role', 'menuitemradio')
      b.setAttribute('aria-checked', String(item.selected))
    }
    if (item.selected) b.insertAdjacentHTML('beforeend', icon('check', 16))
    b.onclick = () => {
      dismiss(true)
      item.action()
    }
    panel.append(b)
    return b
  })
  document.body.append(panel)
  const bounds = trigger.getBoundingClientRect()
  panel.style.left =
    Math.max(10, Math.min(innerWidth - panel.offsetWidth - 10, bounds.right - panel.offsetWidth)) + 'px'
  panel.style.top =
    (bounds.bottom + panel.offsetHeight + 12 > innerHeight
      ? Math.max(8, bounds.top - panel.offsetHeight - 6)
      : bounds.bottom + 6) + 'px'
  const events = new AbortController()
  const options = { signal: events.signal }
  dismiss = (restore = false) => {
    trigger.setAttribute('aria-expanded', 'false')
    events.abort()
    panel.remove()
    dismiss = () => {}
    if (restore) trigger.focus({ preventScroll: true })
  }
  window.addEventListener('resize', closeMenu, options)
  window.addEventListener('scroll', closeMenu, options)
  document.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target as Node
      if (!panel.contains(t) && !trigger.contains(t)) closeMenu()
    },
    options,
  )
  panel.onkeydown = (e) => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape' || e.key === 'Tab') dismiss(true)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  buttons[0].focus({ preventScroll: true })
}
export function shortcutHelp(viewer = false) {
  const d = modal(t.shortcuts, 'shortcuts')
  for (const [name, keys] of [
    [t.find, '⌘ K'],
    [t.back, '⌘ O'],
    [t.stepKeys, '←   →'],
    [t.nextStepKey, 'Space'],
    [t.skipSteps, 'Shift + ← / →'],
    [t.showAll, 'A'],
    [t.firstLast, 'Home   End'],
    [t.goTo, 'G'],
    [t.presentKey, 'P'],
    [t.fullscreenKey, 'F'],
    [t.closeBack, 'Esc'],
  ]) {
    if (viewer && (keys === '⌘ O' || keys === 'P')) continue
    const line = element('div', 'shortcut')
    line.append(element('span', '', viewer && keys === 'Esc' ? t.close : name), element('kbd', '', keys))
    d.append(line)
  }
  d.showModal()
}
