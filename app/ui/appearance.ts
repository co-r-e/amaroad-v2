import { t, onLanguageChange } from '../i18n.ts'
import { button, closeMenu, menu, preference } from './dom.ts'
import { icon } from './icons.ts'

const modes = ['light', 'dark', 'system'] as const
type Mode = (typeof modes)[number]
const key = 'am-theme'
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const changes = new EventTarget()
let mode: Mode = 'system'

function apply(value: string | null | undefined) {
  mode = value === 'light' || value === 'dark' ? value : 'system'
  const dark = mode === 'dark' || (mode === 'system' && systemDark.matches)
  const html = document.documentElement
  html.dataset.theme = dark ? 'dark' : 'light'
  html.style.colorScheme = html.dataset.theme
  changes.dispatchEvent(new Event('change'))
}

export function initAppearance() {
  apply(preference(key))
  systemDark.addEventListener('change', () => {
    if (mode === 'system') apply(mode)
  })
  window.addEventListener('storage', (e) => {
    if (e.key !== key && e.key !== null) return
    if (document.querySelector('.appearance[aria-expanded="true"]')) closeMenu()
    apply(e.newValue)
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) apply(preference(key))
  })
}

export function onAppearanceChange(signal: AbortSignal, render: () => void) {
  changes.addEventListener('change', render, { signal })
  render()
}

export function appearanceButton(signal: AbortSignal) {
  const trigger = button(t.appearance, undefined, 'icon-button appearance')
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-expanded', 'false')
  const render = () => {
    trigger.ariaLabel = t.appearance
    trigger.innerHTML = icon(mode, 19)
    trigger.title = t.modeTitle(t[mode])
  }
  onAppearanceChange(signal, render)
  onLanguageChange(signal, render)
  trigger.onclick = () =>
    menu(
      trigger,
      modes.map((choice) => ({
        label: t[choice],
        icon: choice,
        selected: choice === mode,
        action: () => {
          preference(key, choice)
          apply(choice)
        },
      })),
    )
  return trigger
}
