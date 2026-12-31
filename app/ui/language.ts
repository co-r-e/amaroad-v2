import { language, onLanguageChange, setLanguage, t, type Language } from '../i18n.ts'
import { button, closeMenu, menu, preference, translateNotices } from './dom.ts'

const key = 'am-language'
const names = { ja: '日本語', en: 'English' }
const choices = ['ja', 'en'] as const

function preferred(): Language {
  const saved = preference(key)
  if (saved === 'ja' || saved === 'en') return saved
  return /^ja(-|$)/i.test(navigator.language) ? 'ja' : 'en'
}

export function initLanguage() {
  setLanguage(preferred())
  function sync() {
    // Keep dialogs in one language for the duration of an edit, even if a
    // second tab changes the preference while a note or link is being typed.
    const dialog = document.querySelector('dialog[open]')
    if (dialog) {
      dialog.addEventListener('close', sync, { once: true })
      return
    }
    closeMenu()
    setLanguage(preferred())
  }
  window.addEventListener('storage', (e) => {
    if (e.key === key || e.key === null) sync()
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) sync()
  })
}

export function languageButton(signal: AbortSignal) {
  const trigger = button(t.language, 'language', 'icon-button language', false, 19)
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-expanded', 'false')
  const update = () => {
    trigger.ariaLabel = t.language
    trigger.title = t.language + ' · ' + names[language]
  }
  onLanguageChange(signal, update)
  onLanguageChange(signal, translateNotices)
  update()
  trigger.onclick = () =>
    menu(
      trigger,
      choices.map((choice) => ({
        label: names[choice],
        lang: choice,
        selected: language === choice,
        action: () => {
          preference(key, choice)
          setLanguage(choice)
        },
      })),
    )
  return trigger
}
