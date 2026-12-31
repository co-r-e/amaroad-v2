import type { DocumentData } from '../shared/schema.ts'
import { buildAt, fullPose } from '../shared/navigation.ts'
import { summarize } from '../shared/deck.ts'
import { staticSlide, ready, jobURL } from './engine/surface.ts'
import { Camera } from './engine/world.ts'

// Measure actual text runs, not the full text boxes supplied for alignment.
function textWarnings(page: Element, index: number, step?: number) {
  const warnings: string[] = []
  const labelAt = `Slide ${index}` + (step === undefined ? '' : `, step ${step + 1}`)
  const bounds = page.getBoundingClientRect()
  const placed: { label: string; runs: DOMRect[] }[] = []
  for (const line of page.querySelectorAll<HTMLElement>('.layer.text')) {
    if (line.style.opacity === '0') continue
    const label = line.dataset.id || line.textContent?.slice(0, 30) || 'text'
    const range = document.createRange()
    range.selectNodeContents(line)
    const runs = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0)
    if (
      runs.some(
        (r) =>
          r.left < bounds.left - 1 ||
          r.top < bounds.top - 1 ||
          r.right > bounds.right + 1 ||
          r.bottom > bounds.bottom + 1,
      ) ||
      line.scrollWidth > line.clientWidth + 1 ||
      (line.style.height !== 'auto' && line.scrollHeight > line.clientHeight + 1)
    ) {
      warnings.push(labelAt + ' has overflowing text — ' + label)
    }
    // Rotated lines have large axis-aligned bounds, so don't infer collisions from those.
    if (line.style.transform !== 'rotate(0deg)') continue
    for (const other of placed) {
      const overlaps = runs.some((a) =>
        other.runs.some((b) => {
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          return w > 2 && h > Math.min(a.height, b.height) * 0.32
        }),
      )
      if (overlaps) warnings.push(labelAt + ' may have overlapping text — ' + other.label + ' / ' + label)
    }
    placed.push({ label, runs })
  }
  return warnings
}

declare global {
  interface Window {
    renderPages?: (
      indices: number[],
      live: boolean,
      options?: { step?: number; checkSteps?: boolean },
    ) => Promise<string[]>
    captureWorld?: (index: number, step?: number) => Promise<string>
  }
}
export async function renderView(key: string) {
  document.body.className = 'printing'
  const response = await fetch('/api/jobs/' + key)
  if (!response.ok) throw new Error('Could not find the deck for export.')
  const { data }: { data: DocumentData } = await response.json()
  const meta = summarize(data),
    url = jobURL(key),
    camera = new Camera()
  document.title = meta.title
  window.addEventListener('pagehide', () => camera.dispose(), { once: true })
  window.captureWorld = async (index, step) => {
    const slide = data.deck.slides[index]
    const world = slide?.world
    if (!world) throw new Error('Missing 3D scene')
    const hidden = step === undefined ? undefined : buildAt(slide, step).nodes
    return camera.capture(world, url, 1920, undefined, hidden, { step, steps: slide.steps?.length ?? 1 })
  }
  window.renderPages = async (indices, live, { step, checkSteps } = {}) => {
    const pages = document.getElementById('app')!
    pages.replaceChildren()
    const rows: { page: HTMLElement; index: number; step?: number }[] = []
    const posters = new Map<string, string>()
    for (const i of indices) {
      const slide = data.deck.slides[i]
      const build = step === undefined ? undefined : buildAt(slide, step)
      const page = staticSlide(meta, slide, i, url, 'still', build)
      if (slide.world && (live || !(build ?? slide).world?.poster)) {
        const rendered = new Image()
        rendered.className = 'world'
        const names = slide.steps?.flatMap((s) => s.nodes ?? [])
        const check = build?.nodes ?? (names && new Map(names.map((n) => [n, fullPose])))
        rendered.src = await camera.capture(slide.world, url, 1920, undefined, check, {
          step,
          steps: slide.steps?.length ?? 1,
        })
        page.querySelector('.world')?.remove()
        page.prepend(rendered)
      }
      pages.append(page)
      rows.push({ page, index: i + 1, step })
      if (checkSteps) {
        // The live capture replaces the normal poster before ready() sees it.
        if (live && slide.world?.poster) posters.set(slide.world.poster, `Slide ${i + 1}`)
        slide.steps?.forEach((group, n) => {
          // A change of framing or a temporary layer needs its own layout check.
          // Otherwise only the intermediate poster is missing from the final build.
          if (!group.view && !group.onlyLayers?.length) {
            if (group.poster) posters.set(group.poster, `Slide ${i + 1}, step ${n + 1}`)
            return
          }
          const partial = staticSlide(meta, slide, i, url, 'still', buildAt(slide, n))
          pages.append(partial)
          rows.push({ page: partial, index: i + 1, step: n })
        })
      }
    }
    await ready(pages)
    const warnings = rows.flatMap((row) => textWarnings(row.page, row.index, row.step))
    // Bound the number of simultaneous image decodes for long sequences.
    const files = [...posters]
    for (let i = 0; i < files.length; i += 4) {
      const result = await Promise.all(
        files.slice(i, i + 4).map(async ([path, where]) => {
          const image = new Image()
          image.src = url(path)
          try {
            await image.decode()
          } catch {
            return where + ' could not load poster — ' + path
          }
        }),
      )
      for (const issue of result) if (issue) warnings.push(issue)
    }
    return warnings
  }
}
