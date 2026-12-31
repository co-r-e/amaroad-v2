import test from 'node:test'
import assert from 'node:assert/strict'
import { deckSchema, slideAssets, type Slide } from '../shared/schema.ts'
import {
  advance,
  buildAt,
  finalStep,
  locate,
  navigate,
  normalView,
  stepDuration,
  validCursor,
} from '../shared/navigation.ts'
import { Builds, buildTiming } from '../app/engine/builds.ts'

const view = { x: 100, y: 60, scale: 1.3 }
const slide: Slide = {
  layers: ['heading', 'one', 'two', 'three'].map((id, i) => ({
    type: 'text',
    id,
    text: id,
    x: 140,
    y: 90 + i * 120,
    w: 1100,
    size: 60,
  })),
  steps: [
    { layers: ['one'], nodes: ['A'], view, poster: 'poses/1.webp' },
    { layers: ['two'], nodes: ['B'], poster: 'poses/2.webp', duration: 720 },
    { layers: ['three'], nodes: ['C'] },
  ],
  world: { kind: 'camera', src: 'trip.glb', time: 2, poster: 'full.webp' },
}
const plain: Slide = { layers: [] }
const slides = [plain, slide, plain, slide]

test('navigation is reversible throughout the deck and stays on the boundary', () => {
  const positions = slides.flatMap((s, index) =>
    Array.from({ length: finalStep(s) + 1 }, (_, step) => ({ index, step })),
  )
  positions.forEach((position, i) => {
    assert.deepEqual(advance(slides, position, 1), positions[i + 1] ?? position)
    assert.deepEqual(advance(slides, position, -1), positions[i - 1] ?? position)
  })
  const current = { index: 1, step: 1 }
  const key = (key: string, mods: Partial<KeyboardEvent> = {}) =>
    navigate(
      { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods },
      slides,
      current,
    )
  for (const k of ['ArrowRight', 'ArrowDown', 'Enter', ' ', 'PageDown', 'a'])
    assert.deepEqual(key(k), { index: 1, step: 2 })
  for (const k of ['ArrowLeft', 'ArrowUp', 'Backspace', 'PageUp'])
    assert.deepEqual(key(k), { index: 1, step: 0 })
  assert.deepEqual(key('ArrowRight', { shiftKey: true }), { index: 2, step: 0 })
  assert.deepEqual(key('ArrowLeft', { shiftKey: true }), { index: 0, step: 0 })
  assert.deepEqual(key('End'), positions.at(-1))
  assert.deepEqual(key('Home'), positions[0])
  assert.equal(key('a', { metaKey: true }), undefined)
  assert.equal(key('ArrowLeft', { altKey: true }), undefined)
  assert.deepEqual(locate(slides, 2, 9), { index: 2, step: 0 })
  assert.deepEqual(locate(slides, 999, 80), positions.at(-1))
  assert.deepEqual(locate(slides, Infinity, Infinity), positions.at(-1))
  assert.deepEqual(locate(slides, NaN, NaN), positions[0])
  for (const [i, s] of [
    [-1, 1],
    [0, 1],
    [1, 3],
    [1, 1.1],
    [1, NaN],
    [4, 0],
  ])
    assert.equal(validCursor(slides, i, s), false)
})

test('builds hide only later groups and never leak the full poster', () => {
  const first = buildAt(slide, 0)
  assert.deepEqual(first.layers, new Set(['two', 'three']))
  assert.deepEqual(first.framed, new Set(['one']))
  assert.equal(first.nodes.get('A')?.size, 1)
  assert.equal(first.nodes.get('B')?.size, 0)
  assert.equal(first.view, view)
  assert.equal(first.world?.poster, 'poses/1.webp')
  assert.deepEqual(buildAt(slide, 1).layers, new Set(['three']))
  assert.deepEqual(buildAt(slide, 2).layers, new Set())
  assert.equal(buildAt(slide, 2).world, slide.world)
  assert.equal(buildAt(slide, 2).view, normalView)
  const without = structuredClone(slide)
  delete without.steps![0].poster
  assert.equal(buildAt(without, 0).world?.poster, undefined)
  assert.equal(stepDuration(slide, 1), 720)
  assert.equal(stepDuration(slide, 0, 1), 720)
  assert.deepEqual(slideAssets(slide), new Set(['trip.glb', 'full.webp', 'poses/1.webp', 'poses/2.webp']))
})

test('onlyLayers shows one clip on direct entry, reverse and forward while retaining other layers', () => {
  const demo: Slide = {
    layers: [
      ...slide.layers.slice(0, 2),
      ...['a', 'b', 'c'].map((id) => ({
        type: 'video' as const,
        id,
        src: id + '.mp4',
        poster: id + '.webp',
        loop: false,
        x: 0,
        y: 0,
        w: 1600,
        h: 900,
      })),
    ],
    steps: [{ onlyLayers: ['a'] }, { onlyLayers: ['b'], layers: ['one'], view }, { onlyLayers: ['c'] }],
  }
  const parsed = deckSchema.parse({ version: 1, title: '実演', slides: [demo] }).slides[0]
  assert.deepEqual(buildAt(parsed, 2).layers, new Set(['a', 'b']))
  const middle = buildAt(parsed, 1)
  assert.deepEqual(middle.layers, new Set(['a', 'c']))
  assert.deepEqual(middle.framed, new Set(['one', 'b']))
  assert.deepEqual(buildAt(parsed, 0).layers, new Set(['one', 'b', 'c']))
  assert.deepEqual(buildAt(parsed, 2).framed, new Set(['one', 'c']))
})

test('steps have real, unique targets and no final framing or unsafe poster paths', () => {
  const accepts = (s: Partial<Slide>) =>
    deckSchema.safeParse({ version: 1, title: '確認', slides: [{ ...slide, ...s }] }).success
  assert.ok(accepts({}))
  assert.ok(accepts({ world: undefined, steps: [{}, { layers: ['one'] }] }))
  assert.ok(accepts({ world: undefined, steps: undefined }))
  for (const steps of [
    [],
    [{}],
    [{}, {}],
    [{}, { layers: ['missing'] }],
    [{}, { onlyLayers: ['missing'] }],
    [{ onlyLayers: ['one'] }, { onlyLayers: ['one'] }],
    [{ layers: ['one'] }, { onlyLayers: ['one'] }],
    [{}, { layers: ['one'], onlyLayers: ['one'] }],
    [{ layers: ['one'] }, { layers: ['one'] }],
    [{ nodes: ['A'] }, { nodes: ['A'] }],
    [{}, { layers: ['one'], view }],
    [{}, { nodes: ['B'], poster: 'later.webp' }],
    [{ poster: '../a.webp' }, { layers: ['two'] }],
    [{ view: { ...view, scale: 0 } }, { layers: ['two'] }],
  ])
    assert.equal(accepts({ steps }), false)
  assert.equal(accepts({ world: undefined }), false)
})

test('in-flight reversal and fast jumps keep poses continuous and reset at rest', () => {
  const timeline = new Builds()
  const a = buildAt(slide, 0).nodes,
    b = buildAt(slide, 1).nodes
  timeline.set(a, 0, 0)
  timeline.set(b, 100, 720, buildTiming(slide, 0, 1, 50))
  assert.equal(timeline.poses(135).get('B')?.size, 0)
  assert.equal(timeline.poses(300).get('B')?.size, 0)
  const midway = timeline.poses(545)
  assert.ok(midway.get('B')!.size > 0 && midway.get('B')!.size < 1)
  assert.ok(midway.get('A')!.view.scale < 1.3)
  timeline.set(a, 545, 720, buildTiming(slide, 1, 0))
  assert.deepEqual(timeline.poses(545), midway)
  assert.equal(timeline.poses(920).get('B')?.size, 0)
  assert.equal(timeline.moving(1266), false)
  assert.deepEqual(timeline.poses(1266), a)
  timeline.set(new Map(), 1300, 1000)
  assert.deepEqual(timeline.poses(1500), a)
  assert.deepEqual(timeline.poses(2300), new Map())
})
