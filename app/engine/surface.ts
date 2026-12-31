import { t } from '../i18n.ts'
import type { Layer, Slide, Summary } from '../../shared/schema.ts'
import { buildAt, finalStep } from '../../shared/navigation.ts'
import { frameLayer } from './builds.ts'
import { fillText } from '../../shared/deck.ts'

export type AssetURL = (file: string) => string
export const deckURL =
  (id: string, rev: string): AssetURL =>
  (path) =>
    '/api/decks/' +
    id +
    '/assets/' +
    path.split('/').map(encodeURIComponent).join('/') +
    '?v=' +
    encodeURIComponent(rev)
export const jobURL =
  (key: string): AssetURL =>
  (path) =>
    '/api/jobs/' + key + '/assets/' + path.split('/').map(encodeURIComponent).join('/')

export const unit = (n: number) => n / 16 + 'cqw'
const fonts = {
  sans: 'var(--sans)',
  serif: 'var(--serif)',
  display: 'var(--display)',
  mono: 'var(--mono)',
}
export function surface(className = '') {
  const frame = document.createElement('div')
  frame.className = 'sheet ' + className
  return frame
}
export function mediaKey(layer: Layer, meta: Summary, index: number) {
  if (layer.type === 'text') return fillText(layer.text, meta, index)
  if (layer.type === 'image' || layer.type === 'video') return layer.src
  return ''
}

function picture(src: string, alt: string, lazy: boolean) {
  const img = new Image()
  if (lazy) img.loading = 'lazy'
  img.alt = alt
  img.draggable = false
  img.src = src
  return img
}

export function newLayer(layer: Layer, content: string, url: AssetURL, mode: 'live' | 'still' | 'thumbnail') {
  let el: HTMLElement
  if (layer.type === 'image') {
    el = picture(url(layer.src), layer.alt ?? '', mode === 'thumbnail')
  } else if (layer.type === 'video') {
    if (mode === 'live') {
      const video = document.createElement('video')
      video.poster = url(layer.poster)
      video.muted = true
      video.playsInline = true
      video.loop = layer.loop ?? true
      video.autoplay = true
      video.src = url(layer.src)
      el = video
    } else el = picture(url(layer.poster), layer.alt ?? '', mode === 'thumbnail')
  } else {
    el = document.createElement('div')
    if (layer.type === 'text') {
      // Keep Japanese glyphs and line breaks stable across UI languages and PDF output.
      if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(content)) el.lang = 'ja'
      else if (/[a-z]/i.test(content)) el.lang = 'en'
      el.textContent = content
    }
  }
  el.className = 'layer ' + layer.type
  if (layer.id) el.dataset.id = layer.id
  return el
}
export function styleLayer(el: HTMLElement, l: Layer, meta: Summary, index: number) {
  const s = el.style
  // Negative layers sit above the isolated sheet's background, behind the GLB.
  // The same stacking order is used for the print poster and the live canvas.
  s.zIndex = String(l.type === 'image' && l.behind ? index - 100000 : index + 1)
  s.left = unit(l.x)
  s.top = unit(l.y)
  s.width = unit(l.w)
  s.height = l.h === undefined ? 'auto' : unit(l.h)
  s.transform = 'rotate(' + (l.rotate ?? 0) + 'deg)'
  s.opacity = String(l.opacity ?? 1)
  s.borderRadius = unit(l.radius ?? 0)
  if (l.type === 'text') {
    s.fontFamily = fonts[l.font ?? 'sans']
    s.color = l.color ?? meta.foreground ?? '#181818'
    s.fontSize = unit(l.size)
    s.fontWeight = String(l.weight ?? 400)
    s.fontStyle = l.italic ? 'italic' : 'normal'
    s.letterSpacing = (l.tracking ?? 0) + 'em'
    s.textAlign = l.align ?? 'left'
    s.lineHeight = String(l.leading ?? 1.28)
  } else if (l.type === 'shape') {
    s.backgroundColor = l.fill ?? 'transparent'
    s.border = l.stroke ? unit(l.strokeWidth ?? 1) + ' solid ' + l.stroke : 'none'
    if (l.shape === 'ellipse') s.borderRadius = '50%'
  } else {
    s.objectFit = l.fit ?? 'cover'
    s.objectPosition = (l.focusX ?? 50) + '% ' + (l.focusY ?? 50) + '%'
  }
}
export function poster(frame: HTMLElement, slide: Slide, url: AssetURL, lazy = false) {
  if (!slide.world?.poster) return
  const img = picture(url(slide.world.poster), '', lazy)
  img.className = 'world'
  frame.prepend(img)
  return img
}
export function staticSlide(
  meta: Summary,
  slide: Slide,
  index: number,
  url: AssetURL,
  mode: 'thumbnail' | 'still' = 'thumbnail',
  build?: ReturnType<typeof buildAt>,
) {
  const frame = surface()
  frame.style.backgroundColor = slide.background ?? meta.background ?? '#fff'
  // Thumbnails and printed pages show only the final build's temporary layers.
  if (!build && slide.steps?.some((step) => step.onlyLayers?.length)) build = buildAt(slide, finalStep(slide))
  poster(frame, build ? { ...slide, world: build.world } : slide, url, mode === 'thumbnail')
  for (const [i, layer] of slide.layers.entries()) {
    if (layer.id && build?.layers.has(layer.id)) continue
    const el = newLayer(layer, mediaKey(layer, meta, index), url, mode)
    styleLayer(el, layer, meta, i)
    if (layer.id && build?.framed.has(layer.id)) frameLayer(el, layer, build.view, 0, 0)
    frame.append(el)
  }
  return frame
}

export async function ready(frame: HTMLElement) {
  const images = Array.from(frame.querySelectorAll('img'))
  void frame.offsetHeight
  await Promise.all([
    document.fonts.ready,
    ...images.map((img) =>
      img.decode().catch(() => {
        throw new Error(
          t.imageFailed + ' — ' + decodeURIComponent(new URL(img.src).pathname.split('/assets/').pop()!),
        )
      }),
    ),
  ])
}
