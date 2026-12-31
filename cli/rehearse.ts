import type { Page } from 'playwright'
import { finalStep, stepDuration } from '../shared/navigation.ts'
import type { Job } from '../server/jobs.ts'

export async function rehearse(page: Page, base: string, job: Job, only?: number) {
  const doc = job.data
  const start = Math.max(0, (only ?? 0) - 1)
  const stop = only ?? doc.deck.slides.length - 1
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(base + '/?stage=' + job.key + '&auto', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.active-slide')
  const steps: {
    page: number
    step: number
    elapsedMs: number
    frames: number
    p95FrameMs: number
    longestFrameMs: number
  }[] = []
  const warnings: string[] = []
  for (let i = start; i <= stop; i++) {
    const slide = doc.deck.slides[i]
    // A single-page rehearsal starts on the preceding page, already complete.
    const initial = i === start && start < stop && only !== undefined ? finalStep(slide) : 0
    for (let ordinal = initial; ordinal <= finalStep(slide); ordinal++) {
      const first = i === start && ordinal === initial
      const duration = first
        ? 0
        : ordinal
          ? stepDuration(slide, ordinal)
          : (slide.duration ?? doc.deck.duration ?? 800)
      const result = await page.evaluate(
        async ({ index, ordinal, first, duration, world, delay }) => {
          const t0 = performance.now()
          if (!first) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
          const errors: string[] = []
          const getFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
          const gaps: number[] = []
          let prev = await getFrame()
          let now = prev
          const sheet = document.querySelector<HTMLElement>('.active-slide')!
          if (Number(sheet.dataset.index) !== index || Number(sheet.dataset.step) !== ordinal)
            throw new Error(`Could not navigate to slide ${index + 1}, step ${ordinal + 1}`)
          while (true) {
            now = await getFrame()
            gaps.push(now - prev)
            prev = now
            const moving = sheet.getAnimations({ subtree: true }).some((a) => a.playState === 'running')
            const loading = world && sheet.dataset.world === 'loading'
            if (!moving && !loading && now - t0 > duration + 90) break
            if (now - t0 > duration + delay + 12000) {
              errors.push('Rendering timed out')
              break
            }
          }
          if (world && sheet.dataset.world !== 'ready') errors.push('3D rendering failed')
          for (const image of sheet.querySelectorAll('img')) {
            try {
              await image.decode()
            } catch {
              errors.push('Image failed to load')
            }
          }
          for (const video of sheet.querySelectorAll('video')) {
            if (video.readyState < 2 && !video.error) {
              await new Promise<void>((resolve) => {
                const done = () => {
                  clearTimeout(timer)
                  resolve()
                }
                const timer = setTimeout(done, 5000)
                video.addEventListener('loadeddata', done, { once: true })
                video.addEventListener('error', done, { once: true })
              })
            }
            if (video.error || video.readyState < 2) errors.push('Video playback failed')
          }
          gaps.sort((a, b) => a - b)
          return {
            errors,
            page: index + 1,
            step: ordinal + 1,
            elapsedMs: Math.round(performance.now() - t0),
            frames: gaps.length,
            p95FrameMs: Math.round(gaps[Math.floor(gaps.length * 0.95)]),
            longestFrameMs: Math.round(gaps.at(-1)!),
          }
        },
        {
          index: i,
          ordinal,
          first,
          duration,
          world: !!slide.world,
          delay: slide.layers.reduce((max, l) => Math.max(max, l.delay ?? 0), 0),
        },
      )
      const { errors, ...step } = result
      warnings.push(...errors.map((error) => `Slide ${step.page}, step ${step.step} — ${error}`))
      steps.push(step)
    }
  }
  return { steps, warnings }
}
