import type { Slide } from './schema.ts'

/** A slide and its current build, both zero-based. Page counts never include builds. */
export type Cursor = { index: number; step: number }

export const finalStep = (slide: Slide) => (slide.steps?.length ?? 1) - 1
export function validCursor(slides: Slide[], index: number, step: number) {
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < slides.length &&
    Number.isInteger(step) &&
    step >= 0 &&
    step <= finalStep(slides[index])
  )
}

function clamp(n: number, max: number) {
  return Number.isNaN(n) ? 0 : Math.max(0, Math.min(max, Math.trunc(n)))
}

export function locate(slides: Slide[], index: number, step = 0): Cursor {
  index = clamp(index, slides.length - 1)
  return { index, step: clamp(step, finalStep(slides[index])) }
}

export function advance(slides: Slide[], current: Cursor, delta: number, skip = false): Cursor {
  const { index, step } = current
  if (!skip) {
    if (delta > 0 && step < finalStep(slides[index])) return { index, step: step + 1 }
    if (delta < 0 && step > 0) return { index, step: step - 1 }
  }
  const next = index + Math.sign(delta)
  if (next < 0 || next >= slides.length || next === index) return current
  return { index: next, step: !skip && delta < 0 ? finalStep(slides[next]) : 0 }
}

export function navigate(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  slides: Slide[],
  current: Cursor,
): Cursor | undefined {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'Home') return { index: 0, step: 0 }
  if (e.key === 'End') return { index: slides.length - 1, step: finalStep(slides[slides.length - 1]) }
  if (e.key.toLowerCase() === 'a' && slides[current.index].steps) {
    return { index: current.index, step: finalStep(slides[current.index]) }
  }
  if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key))
    return advance(slides, current, 1, e.shiftKey)
  if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key))
    return advance(slides, current, -1, e.shiftKey)
}

export type View = { x: number; y: number; scale: number }
// Progress also drives optional per-group GLB clips independently of camera time.
export type Pose = { size: number; view: View; progress?: number }
export const normalView: View = { x: 0, y: 0, scale: 1 }
export const fullPose: Pose = { size: 1, view: normalView }

/** Unlisted elements stay fixed. Never substitute the complete pose while content is hidden. */
export function buildAt(slide: Slide, step: number) {
  const layers = new Set<string>(),
    nodes = new Map<string, Pose>(),
    framed = new Set<string>()
  const view = slide.steps?.[step]?.view ?? normalView
  for (const [i, group] of (slide.steps ?? []).entries()) {
    for (const id of group.layers ?? []) (i > step ? layers : framed).add(id)
    for (const id of group.onlyLayers ?? []) (i === step ? framed : layers).add(id)
    for (const id of group.nodes ?? []) nodes.set(id, { size: i > step ? 0 : 1, view })
  }
  const poster = slide.steps?.[step]?.poster
  const partial = [...nodes.values()].some((v) => !v.size || v.view !== normalView)
  let world = slide.world
  if (world?.kind === 'motion' && poster) world = { ...world, poster }
  if (world?.kind === 'camera' && (partial || poster)) world = { ...world, poster }
  return { layers, nodes, world, framed, view }
}

export function changesView(slide: Slide, from: number, to: number) {
  const a = slide.steps?.[from]?.view ?? normalView
  const b = slide.steps?.[to]?.view ?? normalView
  return a.x !== b.x || a.y !== b.y || a.scale !== b.scale
}

export function stepDuration(slide: Slide, step: number, from = step - 1) {
  return slide.steps?.[Math.max(step, from)]?.duration ?? (changesView(slide, from, step) ? 660 : 470)
}
