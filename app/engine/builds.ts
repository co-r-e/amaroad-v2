import { changesView, fullPose, type Pose, type View } from '../../shared/navigation.ts'
import type { Layer, Slide } from '../../shared/schema.ts'

// Reframe first, then expand the new prop, then fade in its text. On
// return, remove the departing group before moving its neighbours back.
export function buildTiming(slide: Slide, from: number, to: number, wait = 0) {
  const reframing = changesView(slide, from, to)
  return {
    wait,
    moveAt: reframing && from > to ? 0.41 : 0,
    moveSpan: reframing ? 0.59 : 1,
    growAt: reframing ? 0.4 : 0,
    growSpan: reframing ? 0.35 : 0.51,
    textAt: reframing ? 0.69 : 0.416,
    stagger: reframing ? 0.017 : 0.029,
    textSpan: reframing ? 0.24 : 0.46,
    fadeSpan: reframing ? 0.24 : 0.33,
  }
}

export type BuildTiming = ReturnType<typeof buildTiming>
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}
export function mixView(a: View, b: View, t: number, timing: BuildTiming): View {
  const k = smooth((t - timing.moveAt) / timing.moveSpan)
  const mix = (x: number, y: number) => x + (y - x) * k
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), scale: mix(a.scale, b.scale) }
}

export function mixPose(a: Pose, b: Pose, t: number, timing: BuildTiming): Pose {
  if (!a.size && !b.size) return b
  const change = b.size > a.size ? smooth((t - timing.growAt) / timing.growSpan) : smooth((t - 0.165) / 0.34)
  const start = a.progress ?? a.size,
    end = b.progress ?? b.size
  const local = end > start ? (t - timing.growAt) / (1 - timing.growAt) : t / 0.51
  return {
    size: a.size + (b.size - a.size) * change,
    progress: start + (end - start) * Math.min(1, Math.max(0, local)),
    view: !a.size ? b.view : !b.size ? a.view : mixView(a.view, b.view, t, timing),
  }
}

// Independent of the GLB playback clock: a build never rewinds idle animations.
export class Builds {
  private from = new Map<string, Pose>()
  private target = new Map<string, Pose>()
  private start = 0
  private duration = 0
  private timing?: BuildTiming

  moving(now: number) {
    return now < this.start + this.duration
  }
  poses(now: number): ReadonlyMap<string, Pose> {
    if (!this.moving(now)) return this.target
    if (!this.timing || now <= this.start) return this.from
    const t = (now - this.start) / this.duration
    const result = new Map<string, Pose>()
    for (const [id, a] of this.from) {
      const b = this.target.get(id) ?? fullPose
      result.set(id, mixPose(a, b, t, this.timing))
    }
    return result
  }
  set(target: Map<string, Pose>, now: number, duration: number, timing?: BuildTiming) {
    const previous = this.poses(now)
    this.target = target
    this.from = new Map(previous)
    this.timing = timing
    if (!timing) {
      // Retain the outgoing page's build until it is out of view.
      for (const [id, v] of target) this.from.set(id, v)
      this.start = now + duration * 0.55
      this.duration = 0
    } else {
      for (const id of target.keys()) if (!this.from.has(id)) this.from.set(id, fullPose)
      this.start = now + timing.wait
      this.duration = duration
    }
  }
}

// Position around the slide center, leaving each layer's own transform (and
// therefore its entrance animation) independent of the group movement.
export function frameLayer(
  el: HTMLElement,
  layer: Layer,
  view: View | undefined,
  duration: number,
  delay: number,
) {
  const z = view?.scale ?? 1
  const delta = (value: number) => 'calc(' + value / 16 + 'cqw + ' + (z - 1) * 50 + '%)'
  const translate = view
    ? delta((layer.x - 800) * (z - 1) + view.x) + ' ' + delta((layer.y - 450) * (z - 1) + view.y)
    : ''
  const scale = view ? String(z) : ''
  if ((translate === el.dataset.offset && scale === el.style.scale) || (!view && !el.dataset.offset)) return
  let from: Keyframe | undefined
  if (duration) {
    const current = getComputedStyle(el)
    from = { translate: current.translate, scale: current.scale }
  }
  for (const a of el.getAnimations()) if (a.id === 'reframe') a.cancel()
  el.dataset.offset = translate
  el.style.translate = translate
  el.style.scale = scale
  if (from)
    el.animate([from, { translate: translate || 'none', scale: scale || 'none' }], {
      id: 'reframe',
      duration,
      delay,
      fill: 'backwards',
      easing: 'cubic-bezier(.333333,0,.666667,1)',
    })
}
