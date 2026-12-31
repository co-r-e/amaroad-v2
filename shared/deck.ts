import type { Deck, DocumentData, Slide, Summary } from './schema.ts'

export const sampleDeckIds: readonly string[] = [
  'saturn',
  'architecture',
  'flux',
  'grid',
  'botanica',
  'blue-hour',
]

export function summarize(data: DocumentData): Summary {
  const { deck, ...info } = data
  return {
    ...info,
    title: deck.title,
    count: deck.slides.length,
    cover: deck.slides[0],
    background: deck.background,
    foreground: deck.foreground,
  }
}

export function fillText(text: string, meta: Pick<Summary, 'title' | 'count'>, index: number) {
  return text.replace(/\{\{(title|page|total)\}\}/g, (_, key) =>
    key === 'title' ? meta.title : String(key === 'page' ? index + 1 : meta.count),
  )
}
export function heading(slide: Slide, meta: Summary, index: number) {
  if (slide.name) return slide.name
  const main = slide.layers.filter((l) => l.type === 'text').sort((a, b) => b.size - a.size)[0]
  return main ? fillText(main.text, meta, index).replace(/\s+/g, ' ') : ''
}
export function emptyDeck(title: string, dark = false): Deck {
  return {
    $schema: '../../skills/amaroad2/references/deck.schema.json',
    version: 1,
    title,
    background: dark ? '#191a1e' : '#faf9f6',
    foreground: dark ? '#fcfbf9' : '#17181a',
    slides: [
      {
        id: 'cover',
        layers: [
          {
            type: 'text',
            id: 'title',
            text: '{{title}}',
            x: 100,
            y: 360,
            w: 1400,
            size: titleSize(title),
            weight: 650,
            align: 'center',
            tracking: -0.03,
          },
        ],
      },
    ],
  }
}
export function titleSize(title: string) {
  return Math.min(118, Math.max(48, Math.floor(1350 / Array.from(title).length)))
}

// Match the 120 UTF-16 unit input limit without splitting a surrogate pair.
export function suffixedTitle(title: string, suffix: string) {
  return title.slice(0, 120 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
}
