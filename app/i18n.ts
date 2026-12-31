import { en } from './locales/en.ts'
import { ja } from './locales/ja.ts'

export type Language = 'en' | 'ja'
export let language: Language = 'en'
export let t = en
const changes = new EventTarget()

export function setLanguage(next: Language) {
  document.documentElement.lang = next
  if (next === language) return
  language = next
  t = next === 'ja' ? ja : en
  changes.dispatchEvent(new Event('change'))
}

export function onLanguageChange(signal: AbortSignal, render: () => void) {
  changes.addEventListener('change', render, { signal })
}
