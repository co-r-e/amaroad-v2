import { strict as assert } from 'node:assert'
import test from 'node:test'
import { assetType, deckSchema, slideAssets, type Slide } from '../shared/schema.ts'
import { advance, buildAt } from '../shared/navigation.ts'
import { verifiedPack } from '../app/engine/motion-pack.ts'

const world = { kind: 'motion', src: 'show.motion', scene: 1, poster: 'complete.webp' } as const
const slide: Slide = {
  world,
  layers: [{ id: 'caption', type: 'text', text: '検証', x: 120, y: 125, w: 600, size: 44 }],
  steps: [
    { poster: 'opening.webp' },
    { poster: 'during.webp', duration: 800 },
    { layers: ['caption'], duration: 450 },
  ],
}
const accepts = (data: unknown) =>
  deckSchema.safeParse({ version: 1, title: '確認用', slides: [data] }).success

test('every motion step maps to a snapshot without exposing later text or the final pose', () => {
  assert.ok(accepts(slide))
  assert.ok(accepts({ world, layers: [] }))
  assert.equal(assetType(world.src), 'application/vnd.amaroad.motion')
  assert.equal(assetType('scene.js'), undefined)
  assert.deepEqual(
    slideAssets(slide),
    new Set(['show.motion', 'opening.webp', 'during.webp', 'complete.webp']),
  )
  const slides = [slide, { world: { ...world, scene: 2 }, layers: [] }]
  const cursor = advance(slides, { index: 1, step: 0 }, -1)
  assert.deepEqual(cursor, { index: 0, step: 2 })
  assert.equal(buildAt(slide, 0).world?.poster, 'opening.webp')
  assert.equal(buildAt(slide, 1).world?.poster, 'during.webp')
  assert.equal(buildAt(slide, 1).layers.has('caption'), true)
  assert.deepEqual(buildAt(slide, cursor.step).world, world)
  assert.equal(buildAt(slide, cursor.step).layers.size, 0)
})

test('motion requires local program and posters, never accepts GLB node controls', () => {
  for (const patch of [
    { scene: 0 },
    { scene: 1.1 },
    { poster: undefined },
    { poster: 'foo.motion' },
    { src: 'index.html' },
    { src: '../pack.motion' },
    { src: 'https://example.com/show.motion' },
    { src: 'show.glb' },
  ])
    assert.equal(accepts({ ...slide, world: { ...world, ...patch } }), false)
  for (const steps of [
    [{}, {}],
    [{ poster: 'ok.webp' }, { poster: 'bad.webp' }],
    [{ poster: 'a.webp' }, { nodes: ['object'] }],
    [{ poster: 'first.webp' }, { layers: ['undeclared'] }],
  ])
    assert.equal(accepts({ ...slide, steps }), false)
})

test('unreviewed bytes never reach the module loader', async () => {
  const buffer = new TextEncoder().encode('export function create() { return {} }')
  await assert.rejects(verifiedPack(buffer.buffer), /Unregistered/)
  buffer[0] = 0
  await assert.rejects(verifiedPack(buffer.buffer), /Unregistered/)
})
