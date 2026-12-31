import { t } from '../i18n.ts'
import type { DocumentData, Layer, Summary } from '../../shared/schema.ts'
import { buildAt, stepDuration, validCursor } from '../../shared/navigation.ts'
import { summarize } from '../../shared/deck.ts'
import { mediaKey, newLayer, styleLayer, surface, type AssetURL } from './surface.ts'
import {
  cameraBackdrop,
  cancel,
  enter,
  entranceRatio,
  exit,
  exitRatio,
  morph,
  reduceMotion,
  removeLayer,
  snapshot,
} from './motion.ts'
import { buildTiming, frameLayer } from './builds.ts'
import { WorldPlayer } from './world.ts'

type Mounted = { element: HTMLElement; content: string; type: string }

function isBackdrop(layer?: Layer) {
  return (
    layer?.type === 'image' &&
    layer.behind &&
    layer.x === 0 &&
    layer.y === 0 &&
    layer.w === 1600 &&
    layer.h === 900 &&
    (!layer.enter || layer.enter === 'fade')
  )
}

export class Stage {
  readonly el = surface('active-slide')
  readonly meta: Summary
  private data: DocumentData
  private url: AssetURL
  private current = -1
  private step = 0
  private frozen = false
  private landing = 0
  private mounted = new Map<string, Mounted>()
  private world: WorldPlayer
  private preload = new Map<string, HTMLImageElement>()
  private timer = 0
  private report: (error: string) => void
  constructor(data: DocumentData, url: AssetURL, onError: (error: string) => void) {
    this.data = data
    this.meta = summarize(data)
    this.url = url
    this.report = onError
    this.world = new WorldPlayer(this.el, url, onError)
    reduceMotion.addEventListener('change', this.refreshMotion)
  }
  private refreshMotion = () => {
    // Reconcile the whole stage: remove outgoing layers, stop running WAAPI
    // effects and switch videos to their posters at the current build.
    if (this.current >= 0 && !this.frozen) this.show(this.current, false, false, this.step)
  }
  show(index: number, animate = true, frozen = false, step = 0) {
    const { slides, duration: defaultDuration } = this.data.deck
    const slide = slides[index]
    if (!validCursor(slides, index, step)) throw new RangeError(t.invalidCursor)
    const build = animate && index === this.current
    const direction = (build ? step >= this.step : index >= this.current) ? 1 : -1
    const view = buildAt(slide, step)
    const previous = slides[this.current]
    const jump = slide.world?.kind === 'camera' && Math.abs(index - this.current) > 1
    const motion = animate && !frozen && !jump && !!previous && !reduceMotion.matches
    const scale = motion ? (build ? 1 : this.world.travelScale(slide.world)) : 0
    const segment = direction > 0 ? slide : previous
    const segmentMs = segment?.duration ?? defaultDuration ?? 800
    const duration = scale * (build ? stepDuration(slide, step, this.step) : segmentMs)
    // Repeated presses during a flight reveal their labels on arrival.
    const now = performance.now()
    if (!build) this.landing = now + duration * (slide.world?.kind === 'camera' ? 0.74 : 0)
    const wait = motion && build ? Math.max(0, this.landing - now) : 0
    const timing = build ? buildTiming(slide, this.step, step, wait) : undefined
    const origin = previous?.world
    const travel =
      !build && slide.world?.kind === 'camera' && origin?.kind === 'camera' && origin.src === slide.world.src
    const authored = slide.duration ?? defaultDuration ?? 800
    const cue = scale * (segment?.layers[0]?.delay ?? segmentMs * 0.28)
    const backdrop =
      travel && duration && cue < duration && isBackdrop(previous.layers[0]) && isBackdrop(slide.layers[0])
        ? this.mounted.values().next().value?.element
        : undefined
    this.current = index
    this.step = step
    this.frozen = frozen
    const steps = slide.steps?.length ?? 1
    this.el.dataset.index = String(index)
    this.el.dataset.step = String(step)
    this.el.dataset.steps = String(steps)
    if (!build) {
      this.el.querySelectorAll<HTMLElement>('[data-outgoing]').forEach(removeLayer)
      const oldBg = getComputedStyle(this.el).backgroundColor
      cancel(this.el)
      this.el.style.backgroundColor = slide.background ?? this.meta.background ?? '#fff'
      if (duration)
        this.el.animate([{ backgroundColor: oldBg }, { backgroundColor: this.el.style.backgroundColor }], {
          duration,
        })
    }
    this.world.set(view.world, duration, frozen, view.nodes, timing, { step, steps })
    const next = new Map<string, Mounted>()
    const starts = new Map<HTMLElement, Keyframe>()
    if (duration && !build)
      for (const { element } of this.mounted.values()) {
        starts.set(element, snapshot(element))
      }
    const moves: (() => void)[] = []
    const backgrounds = new Set<HTMLElement>()
    const still = frozen || reduceMotion.matches
    let appearing = 0
    for (const [i, l] of slide.layers.entries()) {
      if (l.id && view.layers.has(l.id)) continue
      const id = l.id ? 'id:' + l.id : 'pos:' + index + ':' + i
      const old = this.mounted.get(id)
      const content = mediaKey(l, this.meta, index)
      const same =
        old?.type === l.type &&
        old.content === content &&
        (l.type !== 'video' || old.element instanceof HTMLVideoElement === !still)
      const element = same ? old.element : newLayer(l, content, this.url, still ? 'still' : 'live')
      if (same) {
        if (!build) cancel(element)
        this.mounted.delete(id)
        if (duration && !build) moves.push(() => morph(element, starts.get(element)!, duration))
      } else {
        if (build && l.id)
          for (const outgoing of this.el.querySelectorAll<HTMLElement>('[data-outgoing]')) {
            if (outgoing.dataset.id === l.id) removeLayer(outgoing)
          }
        if (
          i === 0 &&
          l.type === 'image' &&
          l.x === 0 &&
          l.y === 0 &&
          l.w === 1600 &&
          l.h === 900 &&
          l.opacity === undefined &&
          !l.delay &&
          l.fit !== 'contain'
        ) {
          const first = this.mounted.values().next().value
          if (first?.type === 'image') backgrounds.add(first.element)
        }
        element.onerror = () => this.report(t.assetFailed + ' — ' + content)
        if (duration)
          moves.push(() => {
            if (timing) {
              const delay = wait + duration * (timing.textAt + Math.min(4, appearing++) * timing.stagger)
              return enter(
                element,
                { ...l, delay },
                (duration * timing.textSpan) / entranceRatio,
                direction,
                true,
              )
            }
            if (!travel) return enter(element, l, duration, direction)
            if (backdrop && i === 0) return cameraBackdrop(element, duration, cue, direction, true)
            // The return flight can have a different duration from the incoming one.
            // Scale the cue so the label still arrives at the same point in the shot.
            const delay = l.delay !== undefined && authored > 0 ? (duration * l.delay) / authored : undefined
            const graphic = l.type === 'image' || l.type === 'video'
            enter(
              element,
              { ...l, delay: delay ?? duration * (graphic ? 0.24 : 0.72) },
              duration * (graphic ? 0.82 : 0.42),
              direction,
            )
          })
        this.el.append(element)
      }
      // Reparenting an existing video resets playback in some browsers.
      styleLayer(element, l, this.meta, i)
      frameLayer(
        element,
        l,
        l.id && view.framed.has(l.id) ? view.view : undefined,
        same && timing ? duration * timing.moveSpan : 0,
        wait + duration * (timing?.moveAt ?? 0),
      )
      if (l.type === 'video' && element instanceof HTMLVideoElement) {
        element.loop = l.loop ?? true
        if (same) element.poster = this.url(l.poster)
      }
      next.set(id, { element, content, type: l.type })
    }
    for (const { element } of this.mounted.values()) {
      if (element === backdrop) cameraBackdrop(element, duration, cue, direction, false)
      else
        exit(
          element,
          timing
            ? (duration * timing.fadeSpan) / exitRatio
            : travel && !element.classList.contains('image')
              ? duration * 0.55
              : duration,
          backgrounds.has(element),
        )
    }
    this.mounted = next
    for (const play of moves) play()
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.prefetch(index, direction, step, frozen), 80)
  }
  private prefetch(index: number, direction: number, step: number, frozen: boolean) {
    const keep = new Map<string, HTMLImageElement>()
    const warm = (path: string) => {
      if (keep.has(path) || keep.size >= 6) return
      const img = this.preload.get(path) ?? new Image()
      if (!img.src) {
        img.fetchPriority = 'low'
        img.src = this.url(path)
        void img.decode().catch(() => {})
      }
      keep.set(path, img)
    }
    if ((frozen || this.el.dataset.world === 'failed') && this.data.deck.slides[index].steps) {
      const slide = this.data.deck.slides[index]
      for (const pos of [step + 1, step - 1]) {
        const file =
          slide.steps?.[pos]?.poster ?? (pos === slide.steps!.length - 1 ? slide.world?.poster : undefined)
        if (file) warm(file)
      }
    }
    for (const i of [index + direction, index - direction]) {
      const target = this.data.deck.slides[i]
      if (!target) continue
      const paths = [
        (i > index ? target.steps?.[0]?.poster : undefined) ?? target.world?.poster,
        ...target.layers.map((l) => (l.type === 'image' ? l.src : l.type === 'video' ? l.poster : null)),
      ]
      for (const path of paths) if (path) warm(path)
    }
    this.preload = keep
  }
  dispose() {
    reduceMotion.removeEventListener('change', this.refreshMotion)
    this.world.dispose()
    clearTimeout(this.timer)
    this.preload.clear()
    this.el.getAnimations({ subtree: true }).forEach((a) => a.cancel())
    this.el.querySelectorAll('video').forEach(removeLayer)
    this.el.remove()
    this.mounted.clear()
  }
}
