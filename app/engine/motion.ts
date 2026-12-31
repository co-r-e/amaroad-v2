import type { Layer } from '../../shared/schema.ts'
export const entranceRatio = 0.72
export const exitRatio = 0.42
const curve = 'cubic-bezier(.2,.7,.13,1)'
export const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
export function ease(x: number) {
  return x * x * x * (x * (6 * x - 15) + 10)
}

// A short acceleration ramp and a steady cruise leave time for foreground
// details to pass the lens without a burst of speed at the halfway point.
export function cameraEase(x: number) {
  const ramp = 0.22
  const edge = Math.min(x, 1 - x)
  const distance = (edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2) / (1 - ramp)
  return x < 0.5 ? distance : 1 - distance
}

// Match the background change to the same point on the path in both directions.
// Retain the preceding image until the crossfade starts, even on a long flight.
export function cameraBackdrop(
  el: HTMLElement,
  duration: number,
  cue: number,
  direction: number,
  incoming: boolean,
) {
  const span = Math.min(duration * 0.26, duration - cue)
  const delay = direction > 0 ? cue : duration - cue - span
  const opacity = getComputedStyle(el).opacity
  cancel(el)
  const frames = incoming ? [0, opacity] : [opacity, 0]
  const animation = el.animate(
    { opacity: frames },
    { duration: span, delay, fill: 'both', easing: 'ease-in-out' },
  )
  if (!incoming) {
    el.dataset.outgoing = ''
    animation.onfinish = () => removeLayer(el)
  } else animation.onfinish = () => animation.cancel()
}

export function snapshot(el: HTMLElement) {
  const s = getComputedStyle(el)
  return {
    left: s.left,
    top: s.top,
    width: s.width,
    height: s.height,
    translate: s.translate,
    scale: s.scale,
    transform: s.transform,
    opacity: s.opacity,
    borderRadius: s.borderRadius,
    backgroundColor: s.backgroundColor,
    color: s.color,
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    borderColor: s.borderColor,
    borderWidth: s.borderWidth,
    objectPosition: s.objectPosition,
  }
}
export function cancel(el: HTMLElement) {
  el.getAnimations().forEach((animation) => animation.cancel())
}
export function enter(el: HTMLElement, l: Layer, duration: number, direction: number, build = false) {
  if (!duration || l.enter === 'none') return
  const transform = {
    fade: '',
    rise: 'translateY(' + (build ? 0.94 : 2.5) * direction + 'cqw)',
    left: 'translateX(-5cqw)',
    right: 'translateX(5cqw)',
    zoom: 'scale(.92)',
  }[l.enter ?? (l.type === 'text' ? 'rise' : 'fade')]
  el.animate(
    [
      { opacity: 0, transform: transform + ' ' + el.style.transform },
      { opacity: el.style.opacity, transform: el.style.transform },
    ],
    {
      duration: duration * entranceRatio,
      delay: l.delay ?? duration * 0.28,
      fill: 'backwards',
      easing: curve,
    },
  )
}
export function morph(el: HTMLElement, old: Keyframe, duration: number) {
  if (duration) el.animate([old, snapshot(el)], { duration, easing: 'cubic-bezier(.65,0,.25,1)' })
}
export function removeLayer(el: HTMLElement) {
  cancel(el)
  el.remove()
  if (el instanceof HTMLVideoElement) {
    el.onerror = null
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
}
export function exit(el: HTMLElement, duration: number, underImage = false) {
  if (!duration) {
    removeLayer(el)
    return
  }
  const current = getComputedStyle(el).opacity
  cancel(el)
  el.dataset.outgoing = ''
  const animation = el.animate([{ opacity: current }, { opacity: underImage ? current : 0 }], {
    duration: duration * (underImage ? 1 : exitRatio),
    easing: 'ease-in',
    fill: 'forwards',
  })
  animation.onfinish = () => removeLayer(el)
}
