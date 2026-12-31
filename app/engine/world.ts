import { t } from '../i18n.ts'
import type { Pose } from '../../shared/navigation.ts'
import type { World } from '../../shared/schema.ts'
import type { AssetURL } from './surface.ts'
import { cameraEase, ease, reduceMotion } from './motion.ts'
import { blendColor } from './color.ts'
import { Builds, type BuildTiming } from './builds.ts'

type ScenePosition = { step?: number; steps: number }
export type Scene = {
  draw(
    world: World,
    seconds: number,
    width: number,
    scales?: ReadonlyMap<string, Pose>,
    playback?: ScenePosition & { still: boolean },
  ): void
  dispose(): void
}

async function makeScene(canvas: HTMLCanvasElement, world: World, url: AssetURL, signal?: AbortSignal) {
  if (world.kind === 'motion')
    return (await import('./motion-pack.ts')).motionScene(canvas, url(world.src), signal)
  if (world.kind === 'saturn') return (await import('./saturn/index.ts')).saturn(canvas, signal)
  return (await import('./object.ts')).objectScene(canvas, world, url, signal)
}

function key(world?: World) {
  if (world?.kind === 'motion') return 'motion:' + world.src
  if (world?.kind === 'camera') return 'camera:' + world.src
  return world?.kind === 'object' ? (world.src ?? world.model ?? 'knot') : world?.kind
}

export function interpolate(a: World, b: World, fraction: number): World {
  const mix = (x: number, y: number) => x + (y - x) * fraction
  if (a.kind === 'saturn' && b.kind === 'saturn') return { ...b, position: mix(a.position, b.position) }
  if (a.kind === 'camera' && b.kind === 'camera') return { ...b, time: mix(a.time, b.time) }
  if (a.kind !== 'object' || b.kind !== 'object') return b
  return {
    ...b,
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    scale: mix(a.scale, b.scale),
    color: blendColor(a.color, b.color, fraction),
    rx: mix(a.rx ?? 0, b.rx ?? 0),
    ry: mix(a.ry ?? 0, b.ry ?? 0),
    rz: mix(a.rz ?? 0, b.rz ?? 0),
    spin: mix(a.spin ?? 0, b.spin ?? 0),
    metalness: mix(a.metalness ?? 0.98, b.metalness ?? 0.98),
    roughness: mix(a.roughness ?? 0.24, b.roughness ?? 0.24),
  }
}

// One renderer per stage. Interrupted moves restart at the *visible* state.
export class WorldPlayer {
  private frame: HTMLElement
  private url: AssetURL
  private scene?: Scene
  private canvas?: HTMLCanvasElement
  private poster?: HTMLImageElement
  private failedPosters = new Set<string>()
  private from?: World
  private current?: World
  private to?: World
  private start = 0
  private duration = 0
  private birth = 0
  private raf = 0
  private quality = 1
  private lastDraw = 0
  private resize: ResizeObserver
  private report: (reason: string) => void
  private loading = false
  private request?: AbortController
  private frozen = false
  private position: ScenePosition = { step: 0, steps: 1 }
  private stillOnly?: string
  private builds = new Builds()
  constructor(frame: HTMLElement, url: AssetURL, onError: (reason: string) => void) {
    this.frame = frame
    this.url = url
    this.report = onError
    this.resize = new ResizeObserver(this.refresh)
    this.resize.observe(frame)
  }

  private refresh = () => {
    cancelAnimationFrame(this.raf)
    if (this.scene) this.raf = requestAnimationFrame(this.tick)
  }
  private fail(err: unknown) {
    console.warn('3D', err)
    const world = this.to
    // An unavailable renderer should cost one attempt, not a download for every key press.
    if (world?.kind === 'motion' && this.loading) this.stillOnly = key(world)
    this.clear()
    this.frame.dataset.world = 'failed'
    if (world?.poster && !this.failedPosters.has(world.poster)) this.displayStill(world.poster)
    else this.report(t.worldFailed)
  }
  private tick = (now: number) => {
    if (!this.to || !this.from || !this.scene) return
    const still = this.frozen || reduceMotion.matches
    const f = this.duration && !still ? Math.min(1, Math.max(0, (now - this.start) / this.duration)) : 1
    const progress = this.to.kind === 'camera' ? cameraEase(f) : ease(f)
    let state = f === 1 ? this.to : interpolate(this.from, this.to, progress)
    const idleCamera = state.kind === 'camera' && state.idleTo !== undefined && state.idleTo !== state.time
    const loop =
      !still &&
      (state.kind === 'saturn'
        ? state.position !== 1
        : state.kind === 'object'
          ? !!state.spin
          : state.kind === 'motion' || idleCamera)
    const building = !still && this.builds.moving(now)
    // The program owns its entrance, including on first open (no incoming slide).
    const entering = state.kind === 'motion' && now - Math.max(this.birth, this.start) < 3500
    if (f < 1 || loop || building) this.raf = requestAnimationFrame(this.tick)
    if (
      !entering &&
      !building &&
      f === 1 &&
      loop &&
      (this.current === this.to || idleCamera) &&
      now - this.lastDraw < 31
    )
      return
    if (f === 1 && loop && state.kind === 'camera' && state.idleTo !== undefined) {
      const amplitude = (1 - Math.cos(((now - this.start - this.duration) * Math.PI) / 6000)) / 2
      state = { ...state, time: state.time + (state.idleTo - state.time) * amplitude }
    }
    const width = this.frame.clientWidth
    if (!width) return
    const resolution = Math.max(
      320,
      Math.min(2560, Math.round((width * Math.min(2, devicePixelRatio) * this.quality) / 16) * 16),
    )
    try {
      this.scene.draw(
        state,
        still ? 0 : (now - this.birth) / 1000,
        resolution,
        this.builds.poses(still ? Infinity : now),
        { ...this.position, still },
      )
      if (this.frame.dataset.world !== 'ready') this.frame.dataset.world = 'ready'
      this.current = state
      this.lastDraw = now
      if (this.poster) {
        this.poster.remove()
        this.poster = undefined
      }
      if (performance.now() - now > 58) this.quality = Math.max(0.65, this.quality - 0.05)
    } catch (e) {
      this.fail(e)
    }
  }
  private displayStill(path?: string, fallback?: () => void) {
    this.poster?.remove()
    this.poster = undefined
    if (!path || this.failedPosters.has(path)) return
    const img = new Image()
    img.onerror = () => {
      if (this.poster !== img) return
      this.failedPosters.add(path)
      this.poster = undefined
      img.remove()
      // A temporary preview can fail while a working live scene is on its way.
      if (!this.loading) this.report(t.posterFailed + ' — ' + path)
      fallback?.()
    }
    img.src = this.url(path)
    img.className = 'world'
    img.alt = ''
    this.frame.prepend(img)
    this.poster = img
  }
  travelScale(target: World | undefined) {
    if (
      target?.kind !== 'camera' ||
      this.to?.kind !== 'camera' ||
      this.current?.kind !== 'camera' ||
      this.to.src !== target.src
    )
      return 1
    const interval = Math.abs(this.to.time - target.time)
    if (!interval) return 1
    const remaining = Math.abs(this.current.time - target.time) / interval
    // Skip intermediate shots during repeated input. A quick reversal should
    // only take as long as the part of the route we've already travelled.
    if (remaining > 1.25 || remaining < 0.05) return 0
    return remaining >= 0.95 ? 1 : remaining
  }
  set(
    target: World | undefined,
    duration: number,
    frozen: boolean,
    poses: Map<string, Pose>,
    timing?: BuildTiming,
    position: ScenePosition = { step: 0, steps: 1 },
  ) {
    this.position = position
    this.frozen = frozen
    if (!target) {
      this.clear()
      return
    }
    if (frozen && target.poster && !this.failedPosters.has(target.poster)) {
      this.clear()
      // Fall back to a frozen render of this step, never the completed page.
      this.displayStill(target.poster, () => this.set(target, 0, true, poses, undefined, position))
      return
    }
    if (target.kind === 'motion' && this.stillOnly === key(target)) {
      this.clear()
      this.frame.dataset.world = 'failed'
      this.displayStill(target.poster)
      return
    }
    if (key(this.to) !== key(target)) this.clear()
    this.builds.set(poses, performance.now(), duration, timing)
    if (timing && this.to && (this.scene || this.loading)) {
      this.to = target
      if (this.loading) this.displayStill(target.poster)
      this.refresh()
      return
    }
    this.from = this.current ?? (target.kind === 'camera' ? this.to : undefined) ?? target
    this.to = target
    this.start = performance.now()
    this.duration = duration
    this.lastDraw = -Infinity
    if (this.scene) {
      this.refresh()
      return
    }
    this.frame.dataset.world = 'loading'
    // Do not flash the fully revealed poster just before an entrance plays.
    this.displayStill(
      target.kind === 'motion' && !position.step && !reduceMotion.matches ? undefined : target.poster,
    )
    if (this.loading) return
    const canvas = document.createElement('canvas')
    canvas.className = 'world'
    canvas.addEventListener(
      'webglcontextlost',
      () => {
        if (this.canvas === canvas) this.fail(new Error(t.deviceLost))
      },
      { once: true },
    )
    this.canvas = canvas
    this.loading = true
    this.request = new AbortController()
    makeScene(canvas, target, this.url, this.request.signal)
      .then((scene) => {
        if (this.canvas !== canvas) {
          scene.dispose()
          return
        }
        this.scene = scene
        this.loading = false
        this.birth = performance.now()
        this.frame.prepend(canvas)
        this.refresh()
      })
      .catch((e) => {
        if (this.canvas === canvas) this.fail(e)
      })
  }
  private clear() {
    delete this.frame.dataset.world
    cancelAnimationFrame(this.raf)
    this.request?.abort()
    this.request = undefined
    this.canvas?.remove()
    this.canvas = undefined
    this.poster?.remove()
    this.poster = undefined
    this.scene?.dispose()
    this.scene = undefined
    this.from = this.current = this.to = undefined
    this.loading = false
    this.quality = 1
    this.builds = new Builds()
  }
  dispose() {
    this.clear()
    this.resize.disconnect()
  }
}

export class Camera {
  private scene?: Scene
  private previous?: string
  private canvas = document.createElement('canvas')
  async capture(
    world: World,
    url: AssetURL,
    width = 1920,
    signal?: AbortSignal,
    scales?: ReadonlyMap<string, Pose>,
    position?: ScenePosition,
  ) {
    const identity = 'src' in world && world.src ? world.kind + ':' + url(world.src) : key(world)
    if (!this.scene || this.previous !== identity) {
      this.dispose()
      this.canvas = document.createElement('canvas')
      this.scene = await makeScene(this.canvas, world, url, signal)
    }
    signal?.throwIfAborted()
    this.previous = identity
    this.scene.draw(world, 0, width, scales, position ? { ...position, still: true } : undefined)
    return this.canvas.toDataURL('image/png')
  }
  dispose() {
    this.scene?.dispose()
    this.scene = undefined
  }
}
