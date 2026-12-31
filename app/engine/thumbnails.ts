import { t } from '../i18n.ts'
import type { Slide, Summary, World } from '../../shared/schema.ts'
import { staticSlide, type AssetURL } from './surface.ts'
import { Camera } from './world.ts'

type Shot = { world: World; url: AssetURL }

// Covers with a poster remain plain images. Resolve missing or corrupt posters one at a
// time and discard the renderer as soon as the visible thumbnails are done.
export class Thumbnails {
  private shots = new WeakMap<HTMLElement, Shot>()
  private queue = new Set<HTMLElement>()
  private worker?: AbortController
  private observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const frame = entry.target as HTMLElement
      if (entry.isIntersecting && frame.isConnected) this.queue.add(frame)
      else this.queue.delete(frame)
    }
    if (this.queue.size && !this.worker) void this.draw()
  })
  make(meta: Summary, slide: Slide, index: number, url: AssetURL) {
    const frame = staticSlide(meta, slide, index, url)
    const world = slide.world
    if (!world) return frame
    const render = () => {
      this.shots.set(frame, { world, url })
      this.observer.observe(frame)
    }
    const preview = frame.querySelector<HTMLImageElement>('img.world')
    if (!preview) render()
    else
      preview.onerror = () => {
        if (!frame.isConnected) return
        preview.remove()
        render()
      }
    return frame
  }
  private async draw() {
    const camera = new Camera()
    const task = new AbortController()
    this.worker = task
    try {
      for (const frame of this.queue) {
        this.queue.delete(frame)
        this.observer.unobserve(frame)
        const shot = this.shots.get(frame)
        if (!shot || !frame.isConnected) continue
        const img = new Image()
        img.className = 'world'
        img.alt = ''
        try {
          img.src = await camera.capture(shot.world, shot.url, 640, task.signal)
          if (!task.signal.aborted && frame.isConnected) frame.prepend(img)
        } catch {
          if (!task.signal.aborted) frame.dataset.previewError = t.noPreview
        }
        if (task.signal.aborted) break
      }
    } finally {
      camera.dispose()
      if (this.worker === task) this.worker = undefined
    }
  }
  release(frame: HTMLElement) {
    this.observer.unobserve(frame)
    this.queue.delete(frame)
    this.shots.delete(frame)
  }
  clear() {
    this.worker?.abort()
    this.worker = undefined
    this.observer.disconnect()
    this.queue.clear()
  }
}
